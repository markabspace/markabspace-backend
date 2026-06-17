require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

// Serve the frontend files (customer order page + cashier dashboard) as static assets.
app.use(express.static(path.join(__dirname, '..', 'public')));

const PORT = process.env.PORT || 3000;

/* ----------------------------- Helpers ----------------------------- */

function asNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/* ------------------------------- Menu ------------------------------- */

// GET /api/menu -> categories with nested items, for the customer ordering page
app.get('/api/menu', async (req, res) => {
  try {
    const categories = await pool.query(
      'SELECT id, name_en, name_ar, icon, sort_order FROM menu_categories ORDER BY sort_order ASC'
    );
    const items = await pool.query(
      `SELECT id, category_id, name_en, name_ar, description_en, description_ar,
              price, available, sort_order
       FROM menu_items ORDER BY category_id ASC, sort_order ASC`
    );

    const result = categories.rows.map((cat) => ({
      id: cat.id,
      name: cat.name_en,
      nameAr: cat.name_ar,
      icon: cat.icon,
      items: items.rows
        .filter((i) => i.category_id === cat.id)
        .map((i) => ({
          id: i.id,
          name: i.name_en,
          nameAr: i.name_ar,
          description: i.description_en,
          price: Number(i.price),
          available: i.available,
        })),
    }));

    res.json(result);
  } catch (err) {
    console.error('[GET /api/menu]', err);
    res.status(500).json({ error: 'Failed to load menu' });
  }
});

// PATCH /api/menu/items/:id/availability -> { available: boolean }
// Lets the cashier dashboard 86 an item without redeploying anything.
app.patch('/api/menu/items/:id/availability', async (req, res) => {
  const { id } = req.params;
  const { available } = req.body;
  if (typeof available !== 'boolean') {
    return res.status(400).json({ error: 'available must be true or false' });
  }
  try {
    const result = await pool.query(
      'UPDATE menu_items SET available = $1 WHERE id = $2 RETURNING id, available',
      [available, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /api/menu/items/:id/availability]', err);
    res.status(500).json({ error: 'Failed to update availability' });
  }
});

/* ------------------------------ Tables ------------------------------ */

// GET /api/tables -> list of valid table numbers (used to validate QR links)
app.get('/api/tables', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT table_number FROM cafe_tables WHERE active = true ORDER BY table_number ASC'
    );
    res.json(result.rows.map((r) => r.table_number));
  } catch (err) {
    console.error('[GET /api/tables]', err);
    res.status(500).json({ error: 'Failed to load tables' });
  }
});

/* ------------------------------ Orders ------------------------------- */

// POST /api/orders -> create a new order
// body: { table: "7", items: [{menuItemId, quantity}], note }
app.post('/api/orders', async (req, res) => {
  const { table, items, note } = req.body;

  if (!table || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'table and at least one item are required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Look up current price/name for each item server-side so a customer
    // can't tamper with prices from the browser.
    const menuItemIds = items.map((i) => i.menuItemId);
    const menuRows = await client.query(
      'SELECT id, name_en, price, available FROM menu_items WHERE id = ANY($1::int[])',
      [menuItemIds]
    );
    const menuById = new Map(menuRows.rows.map((r) => [r.id, r]));

    let total = 0;
    const resolvedItems = [];
    for (const reqItem of items) {
      const menuItem = menuById.get(reqItem.menuItemId);
      if (!menuItem) {
        throw new Error(`Menu item ${reqItem.menuItemId} not found`);
      }
      if (!menuItem.available) {
        throw new Error(`"${menuItem.name_en}" is sold out`);
      }
      const qty = Math.max(1, Math.floor(asNumber(reqItem.quantity, 1)));
      const price = Number(menuItem.price);
      total += price * qty;
      resolvedItems.push({ menuItemId: menuItem.id, name: menuItem.name_en, price, qty });
    }

    const orderResult = await client.query(
      `INSERT INTO orders (table_number, note, total, status, payment_status)
       VALUES ($1, $2, $3, 'new', 'unpaid') RETURNING id, created_at`,
      [String(table), note || null, total]
    );
    const orderId = orderResult.rows[0].id;

    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, menu_item_id, name_snapshot, price_snapshot, quantity)
         VALUES ($1, $2, $3, $4, $5)`,
        [orderId, item.menuItemId, item.name, item.price, item.qty]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ id: orderId, table, total, status: 'new', items: resolvedItems });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[POST /api/orders]', err.message);
    res.status(400).json({ error: err.message || 'Failed to create order' });
  } finally {
    client.release();
  }
});

// GET /api/orders -> all orders with their items (for the dashboard)
// optional query params: ?status=new&table=7
app.get('/api/orders', async (req, res) => {
  const { status, table } = req.query;
  try {
    let query = `SELECT o.id, o.table_number, o.status, o.payment_status, o.note, o.total,
                        o.created_at, o.updated_at
                 FROM orders o WHERE 1=1`;
    const params = [];
    if (status) {
      params.push(status);
      query += ` AND o.status = $${params.length}`;
    }
    if (table) {
      params.push(String(table));
      query += ` AND o.table_number = $${params.length}`;
    }
    query += ' ORDER BY o.created_at ASC';

    const orders = await pool.query(query, params);
    const orderIds = orders.rows.map((o) => o.id);

    let itemsByOrder = new Map();
    if (orderIds.length > 0) {
      const itemsResult = await pool.query(
        `SELECT order_id, name_snapshot, price_snapshot, quantity
         FROM order_items WHERE order_id = ANY($1::int[])`,
        [orderIds]
      );
      itemsByOrder = itemsResult.rows.reduce((map, row) => {
        const list = map.get(row.order_id) || [];
        list.push({ name: row.name_snapshot, price: Number(row.price_snapshot), quantity: row.quantity });
        map.set(row.order_id, list);
        return map;
      }, new Map());
    }

    const result = orders.rows.map((o) => ({
      id: o.id,
      table: o.table_number,
      status: o.status,
      paymentStatus: o.payment_status,
      note: o.note,
      total: Number(o.total),
      createdAt: o.created_at,
      updatedAt: o.updated_at,
      items: itemsByOrder.get(o.id) || [],
    }));

    res.json(result);
  } catch (err) {
    console.error('[GET /api/orders]', err);
    res.status(500).json({ error: 'Failed to load orders' });
  }
});

const VALID_STATUSES = ['new', 'preparing', 'ready', 'served'];

// PATCH /api/orders/:id/status -> { status: "preparing" }
app.patch('/api/orders/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!VALID_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of ${VALID_STATUSES.join(', ')}` });
  }
  try {
    const result = await pool.query(
      `UPDATE orders SET status = $1, updated_at = now() WHERE id = $2
       RETURNING id, status`,
      [status, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /api/orders/:id/status]', err);
    res.status(500).json({ error: 'Failed to update order status' });
  }
});

// PATCH /api/orders/:id/payment -> { paymentStatus: "paid" | "unpaid" }
// Independent of order status - the employee taps this once they've taken
// payment on the physical POS terminal. Doesn't block or require any
// particular order status.
app.patch('/api/orders/:id/payment', async (req, res) => {
  const { id } = req.params;
  const { paymentStatus } = req.body;
  if (!['paid', 'unpaid'].includes(paymentStatus)) {
    return res.status(400).json({ error: 'paymentStatus must be "paid" or "unpaid"' });
  }
  try {
    const result = await pool.query(
      `UPDATE orders SET payment_status = $1, updated_at = now() WHERE id = $2
       RETURNING id, payment_status`,
      [paymentStatus, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[PATCH /api/orders/:id/payment]', err);
    res.status(500).json({ error: 'Failed to update payment status' });
  }
});

/* ------------------------------ Health ------------------------------ */

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch (err) {
    res.status(500).json({ status: 'error', db: 'disconnected', message: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`[server] Markab backend listening on port ${PORT}`);
});

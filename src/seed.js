// Populates menu_categories, menu_items, and cafe_tables with starter data.
// Safe-ish to re-run: it clears menu data first so edits here always reflect
// in the database, but it does NOT touch existing orders.
// Run with: npm run seed

const pool = require('./db');

const CATEGORIES = [
  {
    name_en: 'Single Origin', name_ar: 'أصل واحد', icon: '☕', sort_order: 1,
    items: [
      { name_en: 'Ethiopia Yirgacheffe Chelchele', name_ar: 'إثيوبيا يرغاتشيفي تشيلشيلي', description_en: 'Espresso · Filter · Coffee of the Day', price: 22 },
      { name_en: 'Rwanda Huye', name_ar: 'رواندا هويي', description_en: 'Filter · Milk Drinks', price: 22 },
      { name_en: 'Yemeni Haraz', name_ar: 'يمني حراز', description_en: 'Filter · Espresso', price: 26 },
      { name_en: 'Ecuador Finca Cruz Loma', name_ar: 'إكوادور فينكا كروز لوما', description_en: 'Filter', price: 24 },
      { name_en: 'Colombia Huila (Decaf)', name_ar: 'كولومبيا هويلا (ديكاف)', description_en: 'Filter · Milk Drinks', price: 22 },
      { name_en: 'Brazil Caramuru', name_ar: 'برازيل كارامورو', description_en: 'Filter · Espresso', price: 22 },
    ],
  },
  {
    name_en: 'Coffee', name_ar: 'قهوة', icon: '✺', sort_order: 2,
    items: [
      { name_en: 'Espresso', name_ar: 'إسبريسو', description_en: 'Double shot', price: 14 },
      { name_en: 'Americano', name_ar: 'أمريكانو', description_en: 'Espresso, hot water', price: 16 },
      { name_en: 'Cappuccino', name_ar: 'كابتشينو', description_en: 'Espresso, steamed milk, foam', price: 19 },
      { name_en: 'Flat White', name_ar: 'فلات وايت', description_en: 'Double ristretto, micro-foam milk', price: 19 },
      { name_en: 'Cold Brew', name_ar: 'كولد برو', description_en: '18-hour steep, over ice', price: 23 },
      { name_en: 'White Foam', name_ar: 'وايت فوم', description_en: 'Espresso shot, oat milk, brown sugar foam', price: 24 },
    ],
  },
  {
    name_en: 'Sandwiches', name_ar: 'ساندويتشات', icon: '✿', sort_order: 3,
    items: [
      { name_en: 'Grilled Cheese Sandwich', name_ar: 'ساندويتش جبنة مشوية', description_en: 'Emmental · Gouda · Cheddar · Sun Dried Tomato', price: 28.75 },
      { name_en: 'Turkey Sandwich', name_ar: 'ساندويتش تركي', description_en: 'Pesto · Caesar · Mustard · Emmental · Smoked Turkey', price: 26.9 },
      { name_en: 'Banana & Dates Sandwich', name_ar: 'ساندويتش الموز والتمر', description_en: 'Sourdough · Date · Peanut Butter · Banana · Honey', price: 18 },
      { name_en: 'Smoked Salmon & Burrata Sandwich', name_ar: 'ساندويتش السلمون المدخن والبوراتا', description_en: 'Sourdough · Stracchella · Salmon · Arugula', price: 36 },
    ],
  },
  {
    name_en: 'Bakery & Sweets', name_ar: 'مخبوزات وحلويات', icon: '✦', sort_order: 4,
    items: [
      { name_en: 'Cheesecake', name_ar: 'تشيز كيك', description_en: 'Creamy baked cheesecake', price: 25 },
      { name_en: 'Peach Pie', name_ar: 'فطيرة الخوخ', description_en: 'Flaky pastry, fresh peach filling', price: 24 },
      { name_en: 'Mixed Berry Crumble', name_ar: 'كرمبل التوت', description_en: 'For two — seasonal berries, oat crumble', price: 38 },
      { name_en: 'Ice Cream', name_ar: 'آيسكريم', description_en: 'Single scoop', price: 7 },
    ],
  },
];

// Markab's real layout: 9 hot desks, 15 private desks in "The Line", and
// 5 standalone rooms. Each gets exactly one QR code / ordering identifier.
// If the physical layout changes (desks added/removed, rooms renamed), edit
// this list and re-run `npm run seed` - it's safe to re-run, existing orders
// are untouched.
const TABLE_IDS = [
  ...Array.from({ length: 9 }, (_, i) => `HD-${i + 1}`),       // Hot desks 1-9
  ...Array.from({ length: 15 }, (_, i) => `LINE-${i + 1}`),    // The Line desks 1-15
  'ALMURABA-1',
  'ALMURABA-2',
  'REDSEA',
  'DIRIYAH',
  'MASAR',
];

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    console.log('[seed] Clearing existing menu_items and menu_categories...');
    await client.query('DELETE FROM menu_items');
    await client.query('DELETE FROM menu_categories');

    for (const cat of CATEGORIES) {
      const catResult = await client.query(
        `INSERT INTO menu_categories (name_en, name_ar, icon, sort_order)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [cat.name_en, cat.name_ar, cat.icon, cat.sort_order]
      );
      const categoryId = catResult.rows[0].id;

      for (let i = 0; i < cat.items.length; i++) {
        const item = cat.items[i];
        await client.query(
          `INSERT INTO menu_items (category_id, name_en, name_ar, description_en, price, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [categoryId, item.name_en, item.name_ar, item.description_en, item.price, i]
        );
      }
      console.log(`[seed] Inserted category "${cat.name_en}" with ${cat.items.length} items`);
    }

    console.log(`[seed] Ensuring ${TABLE_IDS.length} ordering points exist...`);
    for (const tableId of TABLE_IDS) {
      await client.query(
        `INSERT INTO cafe_tables (table_number) VALUES ($1)
         ON CONFLICT (table_number) DO NOTHING`,
        [tableId]
      );
    }

    await client.query('COMMIT');
    console.log('[seed] Done.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[seed] FAILED, rolled back:', err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();

# Markab Ordering System — Deployment Guide

This is the real backend + frontend for Markab's QR ordering system. It replaces the
in-chat prototype (which only worked inside this conversation) with a proper
Node.js + Postgres app you can deploy for real.

## What's in this folder

```
markab-backend/
  src/
    server.js     -> the API + serves the frontend pages
    db.js          -> database connection
    migrate.js      -> creates the database tables (run once)
    seed.js         -> fills in the menu items + table numbers (run once, re-run anytime to reset menu)
  public/
    order.html       -> customer ordering page (this is what the QR code links to)
    dashboard.html    -> cashier's live order screen
    menu-admin.html   -> simple page to mark items sold-out / back in stock
  package.json
```

## Step 1 — Create a Railway account

Go to railway.app and sign up (you can use GitHub or email). Railway has a free
starter tier, then usage-based pricing after — for a single café's traffic this
will likely run somewhere in the $5–10/month range once you're past the free
credits.

## Step 2 — Create a new project with Postgres

1. In Railway, click **New Project**.
2. Choose **Provision PostgreSQL**. This gives you a database with no setup
   needed — Railway handles credentials, backups, and connection details.
3. In the same project, click **New** → **Empty Service** (or **Deploy from
   GitHub** if you push this folder to a GitHub repo first — recommended, since
   it makes future updates a `git push` instead of a manual re-upload).

## Step 3 — Deploy this folder

**If using GitHub (recommended):**
1. Create a new GitHub repo and push this `markab-backend` folder to it.
2. In Railway, connect that repo to your service.
3. Railway will detect it's a Node.js app automatically (via `package.json`).

**If not using GitHub:**
Railway also supports dragging a folder in via their CLI (`railway up`), but
GitHub is much easier to maintain long-term — every time you want to change
the menu or fix something, you'd just push a new commit and Railway redeploys
automatically.

## Step 4 — Connect the database

Railway automatically injects a `DATABASE_URL` environment variable into your
service once the Postgres database and the app service are in the same
project — you don't need to copy/paste connection strings manually. Just
confirm in your service's **Variables** tab that `DATABASE_URL` is present.

## Step 5 — Run the migration and seed scripts

In Railway, open your service, go to the **Settings** tab, and find a way to
run a one-off command (Railway calls this "Run command" or you can use their
CLI: `railway run npm run migrate` then `railway run npm run seed`).

This creates the database tables and fills in the starter menu (the items we
used in the prototype) plus 25 table numbers. If your table count is
different, edit `NUM_TABLES` in `src/seed.js` before running it, or just edit
the `cafe_tables` data directly later.

## Step 6 — Get your live URL

Once deployed, Railway gives you a URL like `markab-backend-production.up.railway.app`.
Test it by visiting:
- `https://your-url/dashboard.html` — should show the cashier dashboard with empty columns
- `https://your-url/order.html?table=1` — should show the customer menu

If both load and the menu shows up, the backend and database are wired correctly.

## Step 7 — Buy a domain (optional but recommended)

Once you're happy it works on the Railway URL, buy a domain (e.g. via
Namecheap, roughly 40–60 SAR/year) and connect it in Railway's **Settings** →
**Domains** tab. Railway will give you a CNAME record to add at your domain
registrar — paste that in, wait a few minutes for DNS to propagate, and your
ordering system is live on `order.markabcafe.com` (or whatever you choose).

## Step 8 — Generate QR codes

Once you have a final URL, each table's QR code just needs to encode:

```
https://your-domain.com/order.html?table=1
https://your-domain.com/order.html?table=2
...
https://your-domain.com/order.html?table=25
```

Any free QR generator (e.g. qr-code-generator.com) can turn each of those
links into a printable QR code for the table.

## Notes on how payment works right now

Per your decision: there's no online payment yet. Each order has an
independent "Mark paid" toggle on the cashier dashboard, separate from the
new → preparing → ready → served pipeline. The employee taps it once they've
charged the customer on the physical POS terminal. It doesn't block any order
from moving through its stages — multiple orders can stack up unpaid until
the table settles the full bill.

When you're ready to add Moyasar (or another Saudi payment gateway) for
self-serve online payment, that would plug in as a new step in `order.html`
right before the order is created — let me know when you want that and we'll
scope it as its own piece of work.

# Pharmacy POS

A simple point-of-sale and inventory system for a small pharmacy, built as an
installable Progressive Web App. Two roles: **Admin** (products, stock,
branches, cashiers, branding, reports) and **Cashier** (sell, scan, print
receipts).

Stack: HTML/CSS/vanilla JS + PWA on the frontend, Node/Express/Socket.IO +
MongoDB/Mongoose on the backend.

## 1. Prerequisites

- Node.js 18 or newer
- A MongoDB database — either local (`mongod`) or a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster

## 2. Setup

```bash
npm install
cp .env.example .env
```

Open `.env` and fill in real values — at minimum:

- `MONGODB_URI` — your MongoDB connection string
- `JWT_SECRET` — any long random string
- `PHARMACY_NAME` and `CURRENCY_SYMBOL` — used once, as the starting values an
  admin can later change from the in-app **Settings** page (see below)
- `DEFAULT_ADMIN_USERNAME` / `DEFAULT_ADMIN_PASSWORD` — used once by the seed script

Create the first admin account and default branch:

```bash
npm run seed
```

This creates one admin account and one branch ("Main Branch"). Start the server:

```bash
npm start          # production
npm run dev        # auto-restart on changes (requires devDependencies installed)
```

Open `http://localhost:5000` (or your configured `PORT`). Sign in with the
admin account you just seeded, then use **Cashiers** in the sidebar to create
cashier accounts — cashiers cannot self-register, and each one is assigned to
a specific branch.

## 3. Branding and multiple branches

From **Settings** (admin sidebar), an admin can:

- **Branding** — change the pharmacy name, currency symbol, brand color,
  accent color, and upload a small logo. Changes apply live everywhere
  (login screen, sidebar, receipts) without restarting the server.
- **Branches** — add, rename, or disable branches. Each product and each
  cashier account belongs to exactly one branch. A cashier only ever sees and
  sells their own branch's stock; an admin can filter the Dashboard, Products,
  Sales, and Cashiers pages by branch, or leave the filter on "All branches"
  to see everything combined.

## 4. Dark / light mode

Every screen (login, admin, cashier) has a theme toggle. The choice is saved
per device (`localStorage`), not per account, and applies instantly with no
page flash.

## 5. Barcodes

- If an admin leaves the barcode field blank when adding a product, the
  system generates one automatically (`AUTO00000001`, incrementing) so the
  product is never unsellable-by-scan. Admins can just as easily type in a
  product's real manufacturer barcode instead — either way, use the
  **Barcode** button in the Products table to preview and print a scannable
  label (rendered with JsBarcode, Code128 format).
- On the cashier side, the search box always accepts typing or scanning a
  barcode via a handheld scanner (scanners just "type" the code + Enter).
  There's also an optional **📷 Scan** button that opens the phone's camera
  and reads the barcode directly (via the `html5-qrcode` library). Camera
  scanning is a convenience, never a requirement — the manual search box
  works the same with or without it. Camera access depends on the browser:
  it works well in Chrome on Android and most desktop browsers, but may not
  be available in every browser/device combination, in which case the app
  tells the cashier so and they can keep typing/searching as normal.

## 6. Installing as an app (PWA)

On an Android phone, open the site in Chrome, then use the browser menu →
**Install app** (or the automatic install banner). The cashier can then
launch it like any other app.

## 7. Bluetooth receipt printer

The **Printer** page (cashier side) connects to ESC/POS Bluetooth LE thermal
printers (58mm/80mm). This uses the Web Bluetooth API, which is currently
only available in **Chrome/Edge on Android and desktop** — not in Safari or
Firefox. When Bluetooth printing isn't available or a specific printer isn't
supported, the app automatically falls back to the browser's normal print
dialog so a receipt can still be produced.

## 8. Project structure

```
pharmacy-pos/
├── frontend/          # static PWA served by the same Express app
│   ├── index.html, login.html, admin.html, cashier.html
│   ├── css/style.css  # includes light/dark theme variables
│   ├── js/            # api.js, socket-client.js, printer.js, login.js, admin.js, cashier.js
│   ├── manifest.json, service-worker.js
│   └── icons/
├── backend/
│   ├── server.js
│   ├── config/db.js
│   ├── models/        # User, Product, Sale, AuditLog, Counter, Branch, Settings
│   ├── controllers/, routes/, middleware/, sockets/, utils/
│   └── seed.js
├── .env.example
└── package.json
```

## 9. Notes

- Stock is decremented atomically and re-validated against the database on
  every sale — the backend never trusts prices or totals sent by the client.
- Product price/cost are snapshotted onto each sale, so historical receipts
  stay accurate even after a product's price changes later.
- Deleting a product is a soft delete (kept for historical sales, hidden
  from new sales and the catalog).
- Cashiers cannot see cost price or profit margins — those are admin-only,
  and are also stripped from the real-time updates cashiers receive.
- Realtime updates are branch-scoped: a stock change at one branch doesn't
  notify cashiers working at a different branch.

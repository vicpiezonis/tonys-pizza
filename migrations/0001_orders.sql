CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT, company TEXT, email TEXT, phone TEXT,
  address TEXT, city TEXT, zip TEXT, event_date TEXT, event_time TEXT, headcount INTEGER, notes TEXT,
  items_json TEXT NOT NULL, subtotal INTEGER, delivery_fee INTEGER, tax INTEGER, total INTEGER,
  stripe_session TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_orders_date ON orders(event_date);

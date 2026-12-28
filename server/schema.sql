/* อิ่มทัน: โครงสร้างฐานข้อมูล SQLite (สร้างให้อัตโนมัติเมื่อเปิดครั้งแรก) */
CREATE TABLE users (
  id        INTEGER PRIMARY KEY,
  role      TEXT NOT NULL CHECK (role IN ('STUDENT','SHOP')),
  name      TEXT NOT NULL,
  email     TEXT NOT NULL UNIQUE,
  pass      TEXT NOT NULL,                       -- salt:hash จาก scrypt ไม่เก็บรหัสผ่านจริง
  is_sample INTEGER NOT NULL DEFAULT 0,
  created   TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (role <> 'STUDENT' OR email LIKE '%@kmitl.ac.th')
) STRICT;
CREATE TABLE sessions (
  token   TEXT PRIMARY KEY,                      -- เก็บเฉพาะค่า SHA-256 ของคุกกี้
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE TABLE shops (
  id       INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL UNIQUE REFERENCES users ON DELETE CASCADE,
  name     TEXT NOT NULL UNIQUE,
  prefix   TEXT NOT NULL UNIQUE,
  kind     TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 10 CHECK (capacity BETWEEN 1 AND 60),
  prep     INTEGER NOT NULL DEFAULT 10 CHECK (prep BETWEEN 0 AND 60),
  is_open  INTEGER NOT NULL DEFAULT 1
) STRICT;
CREATE TABLE menus (
  id        INTEGER PRIMARY KEY,
  shop_id   INTEGER NOT NULL REFERENCES shops ON DELETE CASCADE,
  name      TEXT NOT NULL,
  price     INTEGER NOT NULL CHECK (price > 0),
  kind      TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 1,
  deleted   INTEGER NOT NULL DEFAULT 0           -- ลบแบบซ่อน ออเดอร์เก่ายังอ้างถึงได้
) STRICT;
CREATE INDEX ix_menus_shop ON menus (shop_id);
CREATE TABLE orders (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  slot       TEXT NOT NULL,
  shop_id    INTEGER NOT NULL REFERENCES shops ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  queue_no   INTEGER NOT NULL CHECK (queue_no > 0),
  dishes     INTEGER NOT NULL CHECK (dishes BETWEEN 1 AND 10),
  total      INTEGER NOT NULL CHECK (total > 0),
  status     TEXT NOT NULL CHECK (status IN ('QUEUED','COOKING','READY','DONE','CANCELLED','NO_SHOW')),
  UNIQUE (date, shop_id, queue_no)
) STRICT;
CREATE INDEX ix_orders_slot ON orders (date, shop_id, slot);
CREATE INDEX ix_orders_student ON orders (student_id, date);
/* เก็บชื่อและราคา ณ ตอนสั่ง ถ้าร้านแก้ราคาภายหลัง ออเดอร์เดิมไม่เปลี่ยน */
CREATE TABLE order_items (
  order_id INTEGER NOT NULL REFERENCES orders ON DELETE CASCADE,
  menu_id  INTEGER NOT NULL REFERENCES menus ON DELETE CASCADE,
  name     TEXT NOT NULL,
  price    INTEGER NOT NULL,
  qty      INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 10),
  PRIMARY KEY (order_id, menu_id)
) STRICT;
CREATE TABLE order_events (
  id       INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders ON DELETE CASCADE,
  status   TEXT NOT NULL,
  at       TEXT NOT NULL
) STRICT;
CREATE INDEX ix_events_order ON order_events (order_id);
/* จานที่จองแล้วในแต่ละรอบ ออเดอร์ที่ยกเลิกคืนที่ว่างให้คนอื่น */
CREATE VIEW slot_load AS
SELECT date, shop_id, slot, SUM(dishes) AS booked
FROM orders WHERE status <> 'CANCELLED'
GROUP BY date, shop_id, slot;

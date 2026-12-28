/* ฐานข้อมูลและกฎธุรกิจทั้งหมด
   node:sqlite ทำงานทีละคำสั่งในโปรเซสเดียว และทุกคำสั่งอยู่ใน transaction จึงไม่มีการแย่งที่ว่างซ้อนกัน */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const S = require('../public/shared.js');
const Sample = require('./sample.js');

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 30;
const LAST_CALL = S.minutes(S.SLOTS.at(-1)) - 5;
const ACTIVE = "('QUEUED','COOKING','READY')";
const fail = (code, message) => { throw new S.RuleError(code, message); };
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const thaiNow = () => { const t = new Date(Date.now() + 7 * 3600e3).toISOString(); return { date: t.slice(0, 10), time: t.slice(11, 16) }; };
const nextDay = (date) => new Date(Date.parse(date + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

async function hash(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
const NOBODY = hash('ไม่มีบัญชีนี้');
async function matches(password, saved) {
  const again = await hash(password, saved.split(':')[0]);
  return crypto.timingSafeEqual(Buffer.from(again), Buffer.from(saved));
}
/* A ถึง Z แล้วต่อด้วย AA AB ... */
const letters = (n) => (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + n % 26);

async function open(file, { now = thaiNow, sample = true } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const cache = new Map();
  const q = (sql) => cache.get(sql) || cache.set(sql, db.prepare(sql)).get(sql);
  const get = (sql, ...p) => q(sql).get(...p), all = (sql, ...p) => q(sql).all(...p), run = (sql, ...p) => q(sql).run(...p);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  /* เลยรอบสุดท้ายของวันแล้ว ให้จองของวันถัดไป */
  const clock = () => { const t = now(); return { ...t, day: S.minutes(t.time) < LAST_CALL ? t.date : nextDay(t.date) }; };
  const log = (orderId, status) => { const t = now(); run('INSERT INTO order_events (order_id, status, at) VALUES (?, ?, ?)', orderId, status, `${t.date} ${t.time}`); };
  const freeName = (name, shopId) => { if (get('SELECT 1 FROM shops WHERE name = ? AND id <> ?', name, shopId)) fail(409, 'มีร้านชื่อนี้แล้ว ลองชื่ออื่น'); };

  /* ---------- บัญชี ---------- */
  function insertAccount(a, pass, isSample = 0) {
    if (get('SELECT 1 FROM users WHERE email = ?', a.email)) fail(409, 'อีเมลนี้สมัครไว้แล้ว เข้าสู่ระบบได้เลย');
    const id = Number(run('INSERT INTO users (role, name, email, pass, is_sample) VALUES (?, ?, ?, ?, ?)', a.role, a.name, a.email, pass, isSample).lastInsertRowid);
    if (a.role === 'SHOP') {
      freeName(a.shopName, 0);
      let n = 0;
      while (get('SELECT 1 FROM shops WHERE prefix = ?', letters(n))) n++;
      const shopId = run('INSERT INTO shops (owner_id, name, prefix, kind, capacity, prep) VALUES (?, ?, ?, ?, ?, ?)', id, a.shopName, letters(n), a.kind, a.capacity ?? 10, a.prep ?? 10).lastInsertRowid;
      for (const [name, price, kind] of a.menus || []) run('INSERT INTO menus (shop_id, name, price, kind) VALUES (?, ?, ?, ?)', shopId, name, price, kind);
    }
    return id;
  }
  function startSession(userId) {
    const token = crypto.randomBytes(32).toString('base64url');
    run('DELETE FROM sessions WHERE expires < ?', Date.now());
    run('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)', sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
    return token;
  }
  async function register(input) {
    const a = S.cleanAccount(input), pass = await hash(a.password);
    return tx(() => startSession(insertAccount(a, pass)));
  }
  async function login(input) {
    const email = String(input?.email ?? '').trim().toLowerCase(), password = String(input?.password ?? '').slice(0, 200);
    const u = get('SELECT id, pass FROM users WHERE email = ?', email);
    /* เทียบรหัสเสมอแม้ไม่มีบัญชี เวลาที่ใช้จึงไม่บอกว่าอีเมลไหนมีอยู่ */
    if (!(await matches(password, u ? u.pass : await NOBODY)) || !u) fail(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    return startSession(u.id);
  }
  const logout = (token) => run('DELETE FROM sessions WHERE token = ?', sha(token));
  const user = (token) => (token ? get(`SELECT u.id, u.role, u.name, u.email, s.id AS shopId FROM sessions x JOIN users u ON u.id = x.user_id
    LEFT JOIN shops s ON s.owner_id = u.id WHERE x.token = ? AND x.expires > ?`, sha(token), Date.now()) : undefined);

  /* ---------- คำสั่ง ---------- */
  const mustChange = (r, message) => { if (!r.changes) fail(404, message); };
  const actions = {
    placeOrder(me, { shopId, date, slot, items }) {
      const t = clock(), shop = get('SELECT * FROM shops WHERE id = ?', shopId) || fail(404, 'ไม่พบร้านนี้');
      if (!shop.is_open) fail(409, 'ร้านนี้หยุดรับออเดอร์แล้ว');
      const lines = items.map((i) => ({ ...i, menu: get('SELECT * FROM menus WHERE id = ? AND deleted = 0', i.menuId) }));
      if (lines.some((l) => l.menu?.shop_id !== shopId)) fail(409, 'มีเมนูที่ร้านนี้ไม่ได้ขายแล้ว');
      if (lines.some((l) => !l.menu.available)) fail(409, 'มีเมนูที่เพิ่งหมด เลือกใหม่อีกครั้ง');
      if (date !== t.day || (date === t.date && S.minutes(slot) - S.minutes(t.time) < shop.prep)) fail(409, 'รอบนี้ทำไม่ทันแล้ว เลือกรอบใหม่');
      if (get(`SELECT COUNT(*) AS n FROM orders WHERE student_id = ? AND date >= ? AND status IN ${ACTIVE}`, me.id, t.date).n >= 3) fail(409, 'มีออเดอร์ที่ยังไม่ได้รับ 3 รายการแล้ว');
      const dishes = lines.reduce((n, l) => n + l.qty, 0), booked = get('SELECT booked FROM slot_load WHERE date = ? AND shop_id = ? AND slot = ?', date, shopId, slot)?.booked || 0;
      if (booked + dishes > shop.capacity) fail(409, `รอบ ${slot} เหลือ ${Math.max(0, shop.capacity - booked)} จาน`);
      const no = get('SELECT COALESCE(MAX(queue_no), 0) + 1 AS n FROM orders WHERE date = ? AND shop_id = ?', date, shopId).n;
      const id = run("INSERT INTO orders (date, slot, shop_id, student_id, queue_no, dishes, total, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED')",
        date, slot, shopId, me.id, no, dishes, lines.reduce((n, l) => n + l.qty * l.menu.price, 0)).lastInsertRowid;
      for (const l of lines) run('INSERT INTO order_items (order_id, menu_id, name, price, qty) VALUES (?, ?, ?, ?, ?)', id, l.menuId, l.menu.name, l.menu.price, l.qty);
      log(id, 'QUEUED');
    },
    cancelOrder(me, { orderId }) {
      const o = get('SELECT * FROM orders WHERE id = ? AND student_id = ?', orderId, me.id) || fail(404, 'ไม่พบออเดอร์นี้ในรายการของคุณ');
      if (o.status !== 'QUEUED') fail(409, 'ร้านเริ่มทำแล้ว ยกเลิกไม่ได้');
      run("UPDATE orders SET status = 'CANCELLED' WHERE id = ?", orderId); log(orderId, 'CANCELLED');
    },
    moveOrder(me, { orderId, to }) {
      const o = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', orderId, me.shopId) || fail(404, 'ไม่พบออเดอร์นี้ในร้านของคุณ');
      if (!({ QUEUED: ['COOKING'], COOKING: ['READY'], READY: ['DONE', 'NO_SHOW'] }[o.status] || []).includes(to)) fail(409, 'ออเดอร์นี้เปลี่ยนสถานะไปแล้ว');
      const t = now();
      if (to === 'NO_SHOW' && (o.date > t.date || (o.date === t.date && S.minutes(t.time) - S.minutes(o.slot) < 25))) fail(409, 'ต้องรอให้เลยรอบรับไป 15 นาทีก่อน');
      run('UPDATE orders SET status = ? WHERE id = ?', to, orderId); log(orderId, to);
    },
    addMenu(me, m) {
      if (get('SELECT COUNT(*) AS n FROM menus WHERE shop_id = ? AND deleted = 0', me.shopId).n >= 60) fail(409, 'เพิ่มได้ไม่เกิน 60 เมนู');
      run('INSERT INTO menus (shop_id, name, price, kind) VALUES (?, ?, ?, ?)', me.shopId, m.name, m.price, m.kind);
    },
    editMenu(me, m) { mustChange(run('UPDATE menus SET name = ?, price = ?, kind = ? WHERE id = ? AND shop_id = ? AND deleted = 0', m.name, m.price, m.kind, m.menuId, me.shopId), 'ไม่พบเมนูนี้ในร้านของคุณ'); },
    deleteMenu(me, m) { mustChange(run('UPDATE menus SET deleted = 1 WHERE id = ? AND shop_id = ? AND deleted = 0', m.menuId, me.shopId), 'ไม่พบเมนูนี้ในร้านของคุณ'); },
    setMenu(me, m) { mustChange(run('UPDATE menus SET available = ? WHERE id = ? AND shop_id = ? AND deleted = 0', Number(m.available), m.menuId, me.shopId), 'ไม่พบเมนูนี้ในร้านของคุณ'); },
    setOpen(me, { open: isOpen }) { run('UPDATE shops SET is_open = ? WHERE id = ?', Number(isOpen), me.shopId); },
    editShop(me, s) {
      const t = now(), peak = get('SELECT MAX(booked) AS n FROM slot_load WHERE shop_id = ? AND (date > ? OR (date = ? AND slot >= ?))', me.shopId, t.date, t.date, t.time).n || 0;
      if (s.capacity < peak) fail(409, `มีรอบที่จองไปแล้ว ${peak} จาน ลดต่ำกว่านี้ไม่ได้`);
      freeName(s.name, me.shopId);
      run('UPDATE shops SET name = ?, kind = ?, capacity = ?, prep = ? WHERE id = ?', s.name, s.kind, s.capacity, s.prep, me.shopId);
    },
  };
  function act(me, action, input) {
    const values = S.clean(me.role, action, input);
    tx(() => actions[action](me, values));
  }

  /* ---------- ข้อมูลที่แต่ละบทบาทควรเห็นเท่านั้น ---------- */
  const bool = (rows, key) => rows.map((r) => ({ ...r, [key]: !!r[key] }));
  const ORDER = `SELECT o.id, o.date, o.slot, o.shop_id AS shopId, s.name AS shopName, s.prefix || printf('%03d', o.queue_no) AS queue, o.dishes, o.total, o.status, u.name AS student
    FROM orders o JOIN shops s ON s.id = o.shop_id JOIN users u ON u.id = o.student_id`;
  const withItems = (orders) => orders.map((o) => ({ ...o, items: all('SELECT name, qty FROM order_items WHERE order_id = ?', o.id) }));
  function state(me) {
    if (!me) return { me: null };
    const t = clock(), out = { me: { role: me.role, name: me.name, email: me.email }, clock: t };
    if (me.role === 'SHOP') {
      out.shop = bool(all('SELECT id, name, prefix, kind, capacity, prep, is_open AS isOpen FROM shops WHERE id = ?', me.shopId), 'isOpen')[0];
      out.menus = bool(all('SELECT id, name, price, kind, available FROM menus WHERE shop_id = ? AND deleted = 0 ORDER BY id', me.shopId), 'available');
      out.orders = withItems(all(`${ORDER} WHERE o.shop_id = ? AND o.date >= ? ORDER BY o.date, o.slot, o.id`, me.shopId, t.date));
    } else {
      out.shops = bool(all('SELECT id, name, kind, capacity, prep, is_open AS isOpen FROM shops s WHERE EXISTS (SELECT 1 FROM menus m WHERE m.shop_id = s.id AND m.deleted = 0) ORDER BY id'), 'isOpen');
      out.menus = bool(all('SELECT id, shop_id AS shopId, name, price, kind, available FROM menus WHERE deleted = 0 ORDER BY id'), 'available');
      out.loads = all('SELECT shop_id AS shopId, slot, booked FROM slot_load WHERE date = ?', t.day);
      out.orders = withItems(all(`${ORDER} WHERE o.student_id = ? ORDER BY o.id DESC LIMIT 30`, me.id));
    }
    return out;
  }

  /* ---------- เปิดครั้งแรก ---------- */
  if (get('PRAGMA user_version').user_version === 0) {
    const pass = await hash(Sample.PASSWORD);
    tx(() => {
      db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
      if (sample) for (const [shopName, name, email, kind, capacity, prep, menus] of Sample.SHOPS) insertAccount({ role: 'SHOP', name, email, shopName, kind, capacity, prep, menus }, pass, 1);
      db.exec('PRAGMA user_version = 1');
    });
  }
  const removeSample = () => Number(run('DELETE FROM users WHERE is_sample = 1').changes);
  const hasSample = () => !!get('SELECT 1 FROM users WHERE is_sample = 1');
  return { register, login, logout, user, act, state, removeSample, hasSample, close: () => db.close(), raw: db };
}
module.exports = { open };

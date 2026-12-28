const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { open } = require('../server/store.js');
const { create } = require('../server/index.js');

let time = { date: '2026-12-28', time: '11:00' }, store, server, base;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imtan-')), file = path.join(dir, 'test.db');
function client() {
  let jar = '';
  const send = async (url, data, headers = { 'X-Client': 'imtan' }) => {
    const r = await fetch(base + url, { method: data === undefined ? 'GET' : 'POST', headers: { ...headers, cookie: jar }, body: data === undefined ? undefined : JSON.stringify(data) });
    const set = r.headers.get('set-cookie');
    if (set) jar = set.split(';')[0];
    return { status: r.status, set, ...(await r.json()) };
  };
  return { send, act: (a, d) => send('/api/actions/' + a, d), state: () => send('/api/state') };
}
const student = async (n) => { const c = client(); const r = await c.send('/api/register', { role: 'STUDENT', name: 'นศ ' + n, email: `s${n}@kmitl.ac.th`, password: 'password1' }); assert.equal(r.status, 200, r.message); return c; };
const vendor = async (n) => { const c = client(); const r = await c.send('/api/register', { role: 'SHOP', name: 'แม่ค้า', shopName: 'ร้าน ' + n, kind: 'basil', email: `v${n}@gmail.com`, password: 'password1' }); assert.equal(r.status, 200, r.message); return c; };
const order = (shopId, menuId, qty = 1, slot = '12:00', date = time.date) => ({ shopId, date, slot, items: [{ menuId, qty }] });
const start = async () => {
  store = await open(file, { now: () => time });
  server = create(store).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
};
const stop = async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); store.close(); };
test.before(start);
test.after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('นักศึกษาสมัครได้เฉพาะ @kmitl.ac.th', async () => {
  for (const email of ['a@gmail.com', 'a@kmitl.ac.th.evil.com', 'a@xkmitl.ac.th', 'a@b@kmitl.ac.th', 'a@sub.kmitl.ac.th', '@kmitl.ac.th', '']) {
    const r = await client().send('/api/register', { role: 'STUDENT', name: 'ก', email, password: 'password1' });
    assert.equal(r.status, 400, email);
  }
  const r = await client().send('/api/register', { role: 'STUDENT', name: 'ก', email: ' 67000001@KMITL.ac.th ', password: 'password1' });
  assert.equal(r.status, 200); assert.equal(r.me.email, '67000001@kmitl.ac.th'); assert.match(r.set, /HttpOnly/);
});
test('ร้านค้าใช้อีเมลอะไรก็ได้ อีเมลและชื่อร้านซ้ำไม่ได้ รหัสสั้นไม่ได้', async () => {
  await vendor('ซ้ำ');
  const body = { role: 'SHOP', name: 'x', shopName: 'ร้าน ซ้ำ', kind: 'basil', email: 'new@hotmail.com', password: 'password1' };
  assert.equal((await client().send('/api/register', body)).status, 409);
  assert.equal((await client().send('/api/register', { ...body, shopName: 'อื่น', email: 'vซ้ำ@gmail.com' })).status, 409);
  assert.equal((await client().send('/api/register', { ...body, shopName: 'อื่น', password: '123' })).status, 400);
  assert.equal((await client().send('/api/register', { ...body, shopName: 'อื่น', role: 'ADMIN' })).status, 400);
  /* ชื่อร้านซ้ำต้องไม่ทิ้งบัญชีครึ่งๆ กลางๆ ไว้ */
  assert.equal((await client().send('/api/register', { ...body, shopName: 'อื่น' })).status, 200);
});
test('ไม่เข้าสู่ระบบไม่เห็นข้อมูล และสั่งงานไม่ได้', async () => {
  const c = client(), s = await c.state();
  assert.equal(s.me, null); assert.equal(s.shops, undefined);
  assert.equal((await c.act('placeOrder', order(1, 1))).status, 401);
  assert.equal((await c.send('/api/login', {}, {})).status, 403);
});
test('เข้าและออกจากระบบ เดารหัสเกิน 10 ครั้งถูกพัก', async () => {
  await student('login');
  const c = client();
  assert.equal((await c.send('/api/login', { email: 'slogin@kmitl.ac.th', password: 'password1' })).me.role, 'STUDENT');
  await c.send('/api/logout', {});
  assert.equal((await c.state()).me, null);
  let last;
  for (let i = 0; i < 11; i++) last = await c.send('/api/login', { email: 'slogin@kmitl.ac.th', password: 'wrong' });
  assert.equal(last.status, 429);
});
test('แม่ค้าเพิ่ม แก้ ลบเมนู แล้วนักศึกษาเห็นตาม และข้ามร้านไม่ได้', async () => {
  const v = await vendor('เมนู'), other = await vendor('อื่นๆ'), s = await student('menu');
  const shopId = (await v.state()).shop.id;
  assert.ok(!(await s.state()).shops.some((x) => x.id === shopId), 'ร้านที่ยังไม่มีเมนูยังไม่ขึ้น');
  const m = (await v.act('addMenu', { name: 'ผัดไทย', price: 60, kind: 'padthai' })).menus[0];
  assert.equal((await s.state()).menus.find((x) => x.id === m.id).kind, 'padthai');
  assert.equal((await v.act('addMenu', { name: 'x', price: 60, kind: '<svg>' })).status, 400);
  assert.equal((await v.act('addMenu', { name: 'x', price: 0, kind: 'basil' })).status, 400);
  assert.equal((await s.act('addMenu', { name: 'x', price: 1, kind: 'basil' })).status, 403);
  for (const [a, d] of [['editMenu', { name: 'x', price: 1, kind: 'basil' }], ['deleteMenu', {}], ['setMenu', { available: false }]]) assert.equal((await other.act(a, { menuId: m.id, ...d })).status, 404);
  assert.equal((await v.act('editMenu', { menuId: m.id, name: 'ผัดไทยกุ้ง', price: 70, kind: 'padthai' })).menus[0].price, 70);
  assert.equal((await v.act('deleteMenu', { menuId: m.id })).menus.length, 0);
  assert.equal((await s.act('placeOrder', order(shopId, m.id))).status, 409);
});
test('สั่ง ทำ รับ ครบวงจร และเห็นเฉพาะข้อมูลของตัวเอง', async () => {
  const v = await vendor('ครบ'), other = await vendor('ข้างๆ'), s = await student('flow'), s2 = await student('flow2');
  const st = await v.act('addMenu', { name: 'กะเพรา', price: 50, kind: 'basil' }), shopId = st.shop.id, menuId = st.menus[0].id;
  const o = (await s.act('placeOrder', order(shopId, menuId, 2))).orders[0];
  assert.equal(o.total, 100); assert.match(o.queue, /^[A-Z]+001$/); assert.deepEqual(o.items, [{ name: 'กะเพรา', qty: 2 }]);
  assert.equal((await s2.state()).orders.length, 0); assert.equal((await other.state()).orders.length, 0);
  assert.equal((await s2.act('cancelOrder', { orderId: o.id })).status, 404);
  assert.equal((await other.act('moveOrder', { orderId: o.id, to: 'COOKING' })).status, 404);
  assert.equal((await v.act('moveOrder', { orderId: o.id, to: 'READY' })).status, 409);
  assert.equal((await v.act('moveOrder', { orderId: o.id, to: 'COOKING' })).status, 200);
  assert.equal((await s.act('cancelOrder', { orderId: o.id })).status, 409);
  await v.act('moveOrder', { orderId: o.id, to: 'READY' });
  assert.equal((await v.act('moveOrder', { orderId: o.id, to: 'NO_SHOW' })).status, 409);
  await v.act('moveOrder', { orderId: o.id, to: 'DONE' });
  assert.equal((await s.state()).orders[0].status, 'DONE');
});
test('แย่งที่ว่างพร้อมกัน ไม่เกินกำลังทำ คิวไม่ซ้ำ ยกเลิกแล้วคืนที่', async () => {
  const v = await vendor('แย่ง'), st = await v.act('addMenu', { name: 'ก', price: 10, kind: 'basil' }), shopId = st.shop.id, menuId = st.menus[0].id;
  await v.act('editShop', { name: 'ร้าน แย่ง', kind: 'basil', capacity: 5, prep: 10 });
  const people = await Promise.all(Array.from({ length: 9 }, (_, i) => student('race' + i)));
  const all = await Promise.all(people.map((p) => p.act('placeOrder', order(shopId, menuId))));
  assert.equal(all.filter((r) => r.status === 200).length, 5);
  assert.equal(new Set((await v.state()).orders.map((o) => o.queue)).size, 5);
  assert.equal((await v.act('editShop', { name: 'ร้าน แย่ง', kind: 'basil', capacity: 4, prep: 10 })).status, 409);
  const winner = people[all.findIndex((r) => r.status === 200)], loser = people[all.findIndex((r) => r.status !== 200)];
  await winner.act('cancelOrder', { orderId: (await winner.state()).orders[0].id });
  assert.equal((await loser.act('placeOrder', order(shopId, menuId))).status, 200);
});
test('ถือได้ 3 ออเดอร์ เวลาเตรียมไม่พอสั่งไม่ได้ ร้านปิดหรือเมนูหมดสั่งไม่ได้', async () => {
  const v = await vendor('กฎ'), st = await v.act('addMenu', { name: 'ก', price: 10, kind: 'basil' }), shopId = st.shop.id, menuId = st.menus[0].id, s = await student('rule');
  assert.equal((await s.act('placeOrder', order(shopId, menuId, 1, '11:00'))).status, 409);
  await v.act('setMenu', { menuId, available: false });
  assert.equal((await s.act('placeOrder', order(shopId, menuId))).status, 409);
  await v.act('setMenu', { menuId, available: true }); await v.act('setOpen', { open: false });
  assert.equal((await s.act('placeOrder', order(shopId, menuId))).status, 409);
  await v.act('setOpen', { open: true });
  for (let i = 0; i < 3; i++) assert.equal((await s.act('placeOrder', order(shopId, menuId))).status, 200);
  assert.equal((await s.act('placeOrder', order(shopId, menuId))).status, 409);
});
test('เลยรอบสุดท้ายแล้วจองของพรุ่งนี้ได้ทุกรอบ', async () => {
  const s = await student('night');
  time = { date: '2026-12-31', time: '23:10' };
  const st = await s.state();
  assert.equal(st.clock.day, '2027-01-01');
  assert.equal((await s.act('placeOrder', order(st.shops[0].id, st.menus[0].id, 1, '10:30', '2026-12-31'))).status, 409);
  assert.equal((await s.act('placeOrder', order(st.shops[0].id, st.menus[0].id, 1, '10:30', '2027-01-01'))).status, 200);
});
test('ปิดแล้วเปิดใหม่ข้อมูลยังอยู่ ไม่เก็บรหัสผ่านจริง และลบร้านตัวอย่างได้', async () => {
  await stop(); await start();
  const c = client(), r = await c.send('/api/login', { email: 'snight@kmitl.ac.th', password: 'password1' });
  assert.equal(r.orders.length, 1);
  assert.ok(store.raw.prepare('SELECT pass FROM users').all().every((u) => !u.pass.includes('password1')));
  assert.equal(store.removeSample(), 6);
  assert.equal((await c.state()).orders.length, 0);
});
test('ไม่เสิร์ฟไฟล์นอกโฟลเดอร์ public', async () => {
  for (const p of ['/..%2fserver/store.js', '/server/store.js', '/data/imtan.db']) assert.equal((await fetch(base + p)).status, 404);
  assert.equal((await fetch(base + '/')).status, 200);
});

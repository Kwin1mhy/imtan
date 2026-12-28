/* ต้องมี SQL Server และค่าใน .env
   ใช้ฐานข้อมูลแยกชื่อ ImTanTest จึงไม่แตะข้อมูลที่ใช้งานอยู่ */
process.env.DB_NAME = 'ImTanTest';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../public/engine.js');
const db = require('../server/db.js');
const app = require('../server/index.js');
const { scenarios, load } = require('./scenarios.js');

let engine, server, base;
const plain = (x) => JSON.parse(JSON.stringify(x));
const call = async (role, actor, action, body) => {
  const headers = { 'Content-Type': 'application/json', 'X-Client': 'imtan' };
  if (role) headers['X-Role'] = role;
  if (actor) headers['X-Actor'] = String(actor);
  const r = await fetch(`${base}/api/actions/${action}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const query = async (q) => (await db.connect()).request().query(q);

test.before(async () => {
  await db.setup();
  engine = Engine.create();
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await db.close(); });

test('ข้อมูลตั้งต้นตรงกับเดโม', async () => assert.deepEqual(plain(await db.state()), engine.state()));
for (const [name, role, actor, action, input, code, check] of scenarios) {
  test(`SQL Server ผ่าน API: ${name}`, async () => {
    const data = typeof input === 'function' ? input(engine.state()) : input;
    const r = await call(role, actor, action, data);
    let demoError = null;
    try { engine.run(role, actor, action, data); } catch (e) { demoError = e; }
    if (code) {
      assert.equal(r.status, 422);
      assert.equal(r.body.code, code);
      assert.equal(r.body.message, demoError.message);
    } else {
      assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
      check?.(r.body);
    }
    assert.deepEqual(plain(await db.state()), engine.state(), 'ข้อมูลสองฝั่งต้องเหมือนกัน');
  });
}

test('12 คนแย่งที่ว่าง 5 จานสุดท้ายพร้อมกัน ได้แค่ 5 คน เลขคิวไม่ซ้ำ', async () => {
  await db.loadSample();
  /* ครัวกะเพราทำได้ 10 จานต่อรอบ รอบ 12:40 จองแล้ว 4 เพิ่มอีก 1 จึงเหลือ 5 */
  assert.equal(load(await db.state(), 1, '12:40'), 4);
  await call('STUDENT', 200, 'placeOrder', { shopId: 1, slot: '12:40', items: [{ menuId: 1, qty: 1 }] });
  const all = await Promise.all(Array.from({ length: 12 }, (_, i) => call('STUDENT', i + 1, 'placeOrder', { shopId: 1, slot: '12:40', items: [{ menuId: 1, qty: 1 }] })));
  assert.equal(all.filter((r) => r.status === 200).length, 5, JSON.stringify(all.map((r) => r.body.message)));
  assert.equal(all.filter((r) => r.body.code === 50007).length, 7);
  const st = await db.state();
  assert.equal(load(st, 1, '12:40'), 10);
  const queues = st.orders.map((o) => o.queue);
  assert.equal(new Set(queues).size, queues.length);
});
test('คนเดียวกดสั่ง 6 ร้านพร้อมกัน ได้ไม่เกิน 3 ออเดอร์', async () => {
  await db.loadSample();
  await query("UPDATE dbo.Orders SET Status = 'DONE' WHERE StudentId = 1");
  const first = [1, 5, 9, 12, 16, 20];
  const all = await Promise.all(first.map((menuId, i) => call('STUDENT', 1, 'placeOrder', { shopId: i + 1, slot: '13:20', items: [{ menuId, qty: 1 }] })));
  assert.equal(all.filter((r) => r.status === 200).length, 3);
  assert.equal(all.filter((r) => r.body.code === 50006).length, 3);
});
test('ฐานข้อมูลกันข้อมูลผิดแม้เขียนตรงเข้าตาราง', async () => {
  await assert.rejects(query("UPDATE dbo.Orders SET SlotStart = '12:05' WHERE OrderId = 1"), /CK_Orders_Slot/);
  await assert.rejects(query('UPDATE dbo.Orders SET QueueNo = 2 WHERE ShopId = 1'), /UQ_Orders_Queue/);
  await assert.rejects(query('UPDATE dbo.Menus SET Price = 0'), /CK_Menus_Price/);
});
test('รายงานใน 04_reports.sql รันได้ทุกข้อ', async () => {
  await db.loadSample();
  const r = await query(fs.readFileSync(path.join(__dirname, '../db/04_reports.sql'), 'utf8'));
  assert.equal(r.recordsets.length, 4);
  assert.ok(r.recordsets.slice(0, 3).every((rows) => rows.length > 0));
  assert.equal(r.recordsets[3].length, 0);
});
test('ปิดนาฬิกาจำลองแล้วใช้เวลาไทยจริง', async () => {
  await query('UPDATE dbo.ServiceClock SET SimTime = NULL');
  const { clock } = await db.state(), thai = new Date(Date.now() + 7 * 3600e3).toISOString();
  assert.equal(clock.simulated, false);
  assert.equal(clock.date, thai.slice(0, 10));
  const gap = Math.abs(Number(clock.time.slice(0, 2)) * 60 + Number(clock.time.slice(3)) - Number(thai.slice(11, 13)) * 60 - Number(thai.slice(14, 16)));
  assert.ok(gap <= 1 || gap >= 1439);
  assert.equal((await call('ADMIN', 1, 'setClock', { time: '23:59' })).body.code, 50012);
});
test('คำขอผิดรูปแบบหรือมาจากเว็บอื่นถูกปฏิเสธ', async () => {
  assert.equal((await fetch(`${base}/api/reset`, { method: 'POST' })).status, 403);
  const r = await fetch(`${base}/api/actions/setOpen`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client': 'imtan' }, body: '{' });
  assert.equal(r.status, 400);
});

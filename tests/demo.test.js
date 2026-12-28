const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../public/engine.js');
const S = require('../public/shared.js');
const { scenarios, load } = require('./scenarios.js');

const engine = Engine.create();
test('เดโม: ข้อมูลตัวอย่างไม่มีรอบที่จองเกินกำลังทำ และยอดตรงกับรายการ', () => {
  const st = engine.state();
  for (const s of st.shops) for (const slot of S.SLOTS) assert.ok(load(st, s.id, slot) <= s.capacity);
  for (const u of st.students) assert.ok(st.orders.filter((o) => o.studentId === u.id && ['QUEUED', 'COOKING', 'READY'].includes(o.status)).length <= 3);
  for (const o of st.orders) {
    const items = st.items.filter((i) => i.orderId === o.id);
    assert.equal(o.total, items.reduce((t, i) => t + i.price * i.qty, 0));
    assert.equal(o.dishes, items.reduce((t, i) => t + i.qty, 0));
    assert.equal(st.events.filter((e) => e.orderId === o.id).at(-1).status, o.status);
  }
});
for (const [name, role, actor, action, input, code, check] of scenarios) {
  test(`เดโม: ${name}`, () => {
    const before = engine.state(), data = typeof input === 'function' ? input(before) : input;
    if (code) {
      assert.throws(() => engine.run(role, actor, action, data), (e) => e.code === code);
      assert.deepEqual(engine.state(), before, 'รายการที่ไม่ผ่านต้องไม่เปลี่ยนข้อมูล');
    } else {
      engine.run(role, actor, action, data);
      check?.(engine.state());
    }
  });
}

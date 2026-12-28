/* ขั้นตอนทดสอบชุดเดียว ใช้กับทั้งเดโมและ SQL Server
   [ชื่อ, บทบาท, รหัสผู้ใช้, คำสั่ง, ข้อมูล (หรือฟังก์ชันจาก state), รหัสข้อผิดพลาดที่คาดหรือ null, ฟังก์ชันตรวจผล] */
const assert = require('node:assert/strict');
const mine = (st, sid) => st.orders.filter((o) => o.studentId === sid).at(-1);
const order = (shopId, slot, menuId, qty = 1) => ({ shopId, slot, items: [{ menuId, qty }] });
const load = (st, shopId, slot) => st.orders.filter((o) => o.shopId === shopId && o.slot === slot && o.status !== 'CANCELLED').reduce((t, o) => t + o.dishes, 0);
const last = (sid) => (st) => ({ orderId: mine(st, sid).id });
const move = (sid, to) => (st) => ({ orderId: mine(st, sid).id, to });

module.exports.load = load;
module.exports.scenarios = [
  /* สิทธิ์และข้อมูลนำเข้า */
  ['ร้านสั่งอาหารแทนนักศึกษาไม่ได้', 'SHOP', 1, 'placeOrder', order(1, '12:50', 1), 50099],
  ['นักศึกษาปรับกำลังทำไม่ได้', 'STUDENT', 1, 'setCapacity', { shopId: 1, capacity: 5 }, 50099],
  ['ไม่มีบทบาท', undefined, 1, 'cancelOrder', { orderId: 1 }, 50099],
  ['ไม่ระบุผู้ใช้', 'STUDENT', undefined, 'cancelOrder', { orderId: 1 }, 50000],
  ['คำสั่งที่ไม่มีอยู่', 'ADMIN', 1, 'constructor', {}, 50000],
  ['ไม่เลือกเมนู', 'STUDENT', 1, 'placeOrder', { shopId: 1, slot: '12:50', items: [] }, 50000],
  ['จำนวนเป็นศูนย์', 'STUDENT', 1, 'placeOrder', order(1, '12:50', 1, 0), 50000],
  ['เกิน 10 จาน', 'STUDENT', 1, 'placeOrder', { shopId: 1, slot: '12:50', items: [{ menuId: 1, qty: 6 }, { menuId: 2, qty: 5 }] }, 50000],
  ['เมนูซ้ำ', 'STUDENT', 1, 'placeOrder', { shopId: 1, slot: '12:50', items: [{ menuId: 1, qty: 1 }, { menuId: 1, qty: 1 }] }, 50000],
  ['รอบที่ไม่มีอยู่', 'STUDENT', 1, 'placeOrder', order(1, '12:55', 1), 50000],
  /* กฎการสั่ง */
  ['ร้านไม่มีอยู่', 'STUDENT', 1, 'placeOrder', order(99, '12:50', 1), 50001],
  ['นักศึกษาไม่มีอยู่', 'STUDENT', 999, 'placeOrder', order(1, '12:50', 1), 50001],
  ['เมนูของร้านอื่น', 'STUDENT', 1, 'placeOrder', order(1, '12:50', 5), 50003],
  ['เมนูที่หมด', 'STUDENT', 1, 'placeOrder', order(2, '12:50', 8), 50004],
  ['รอบที่ทำไม่ทัน', 'STUDENT', 1, 'placeOrder', order(4, '11:50', 12), 50005],
  ['รอบที่พอดีเวลาเตรียม แต่เต็มแล้ว', 'STUDENT', 1, 'placeOrder', order(1, '11:50', 1), 50007],
  ['รอบที่เต็ม', 'STUDENT', 1, 'placeOrder', order(1, '12:00', 1), 50007],
  ['สั่งสองเมนู ราคารวมถูก', 'STUDENT', 1, 'placeOrder', { shopId: 1, slot: '12:50', items: [{ menuId: 3, qty: 1 }, { menuId: 1, qty: 2 }] }, null, (st) => { const o = mine(st, 1); assert.equal(o.total, 155); assert.equal(o.dishes, 3); assert.equal(o.status, 'QUEUED'); }],
  ['สั่งรายการที่สาม', 'STUDENT', 1, 'placeOrder', order(5, '12:30', 16), null],
  ['รายการที่สี่ไม่ได้', 'STUDENT', 1, 'placeOrder', order(5, '12:40', 16), 50006],
  /* ยกเลิก */
  ['ยกเลิกของคนอื่นไม่ได้', 'STUDENT', 2, 'cancelOrder', last(1), 50001],
  ['ยกเลิกแล้วคืนที่ว่าง', 'STUDENT', 1, 'cancelOrder', last(1), null, (st) => { assert.equal(mine(st, 1).status, 'CANCELLED'); assert.equal(load(st, 5, '12:30'), 2); }],
  ['ยกเลิกซ้ำไม่ได้', 'STUDENT', 1, 'cancelOrder', last(1), 50008],
  ['สั่งใหม่หลังยกเลิก', 'STUDENT', 1, 'placeOrder', order(6, '11:50', 20), null],
  /* งานของร้าน */
  ['ร้านอื่นรับงานไม่ได้', 'SHOP', 1, 'moveOrder', move(1, 'COOKING'), 50001],
  ['ข้ามขั้นไม่ได้', 'SHOP', 6, 'moveOrder', move(1, 'READY'), 50009],
  ['เริ่มทำ', 'SHOP', 6, 'moveOrder', move(1, 'COOKING'), null],
  ['เริ่มทำแล้วยกเลิกไม่ได้', 'STUDENT', 1, 'cancelOrder', last(1), 50008],
  ['พร้อมรับ', 'SHOP', 6, 'moveOrder', move(1, 'READY'), null],
  ['ยังไม่ถึงเวลา บันทึกว่าไม่มารับไม่ได้', 'SHOP', 6, 'moveOrder', move(1, 'NO_SHOW'), 50010],
  ['นาฬิกาถอยหลังไม่ได้', 'ADMIN', 1, 'setClock', { time: '11:30' }, 50012],
  ['เวลาผิดรูปแบบ', 'ADMIN', 1, 'setClock', { time: '25:00' }, 50000],
  ['เลื่อนเวลา', 'ADMIN', 1, 'setClock', { time: '12:15' }, null, (st) => assert.equal(st.clock.time, '12:15')],
  ['ไม่มารับ', 'SHOP', 6, 'moveOrder', move(1, 'NO_SHOW'), null, (st) => assert.equal(st.events.at(-1).at, '12:15')],
  ['สถานะสุดท้ายเปลี่ยนต่อไม่ได้', 'SHOP', 6, 'moveOrder', move(1, 'DONE'), 50009],
  /* ร้านและผู้ดูแล */
  ['ปิดเมนูของร้านอื่นไม่ได้', 'SHOP', 1, 'setMenu', { menuId: 5, available: false }, 50001],
  ['เปิดเมนูที่หมด', 'SHOP', 2, 'setMenu', { menuId: 8, available: true }, null],
  ['สั่งเมนูที่เปิดใหม่', 'STUDENT', 3, 'placeOrder', order(2, '13:20', 8), null, (st) => assert.equal(mine(st, 3).total, 50)],
  ['ร้านหยุดรับ', 'SHOP', 2, 'setOpen', { open: false }, null],
  ['สั่งร้านที่หยุดรับไม่ได้', 'STUDENT', 4, 'placeOrder', order(2, '13:20', 5), 50002],
  ['ออเดอร์เดิมของร้านที่หยุดรับยังทำต่อได้', 'SHOP', 2, 'moveOrder', move(3, 'COOKING'), null],
  ['ลดกำลังทำต่ำกว่าที่จองแล้วไม่ได้', 'ADMIN', 1, 'setCapacity', { shopId: 3, capacity: 5 }, 50011],
  ['เพิ่มกำลังทำ', 'ADMIN', 1, 'setCapacity', { shopId: 3, capacity: 20 }, null, (st) => assert.equal(st.shops[2].capacity, 20)],
  ['กำลังทำเป็นศูนย์ไม่ได้', 'ADMIN', 1, 'setCapacity', { shopId: 3, capacity: 0 }, 50000],
];

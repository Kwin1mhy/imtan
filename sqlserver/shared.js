/* ใช้ร่วมกันทั้งเบราว์เซอร์และเซิร์ฟเวอร์: สิทธิ์ การตรวจข้อมูลนำเข้า และข้อมูลตัวอย่าง */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Shared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ROLES = { STUDENT: 'นักศึกษา', SHOP: 'ร้านค้า', ADMIN: 'ผู้ดูแลโรงอาหาร' };
  const PERMISSIONS = {
    placeOrder: ['STUDENT'], cancelOrder: ['STUDENT'],
    moveOrder: ['SHOP'], setMenu: ['SHOP'], setOpen: ['SHOP'],
    setCapacity: ['ADMIN'], setClock: ['STUDENT', 'SHOP', 'ADMIN'],
  };
  class RuleError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  /* ---------- เวลาและรอบรับ ---------- */
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const SLOT_MINUTES = 10;
  const SLOTS = Array.from({ length: 21 }, (_, i) => clock(630 + i * SLOT_MINUTES));
  const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

  /* ---------- ตรวจข้อมูลนำเข้า ---------- */
  const bad = (message) => { throw new RuleError(50000, message); };
  const whole = (label, min, max) => (v) => {
    if (v === '' || v === null || typeof v === 'boolean' || !Number.isInteger(Number(v))) bad(`${label}ต้องเป็นจำนวนเต็ม`);
    if (Number(v) < min || Number(v) > max) bad(`${label}ต้องอยู่ระหว่าง ${min} ถึง ${max}`);
    return Number(v);
  };
  const id = (label) => (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) <= 2147483647 ? Number(v) : bad(`เลือก${label}`));
  const yes = (v) => (typeof v === 'boolean' ? v : bad('ข้อมูลที่ส่งมาไม่ถูกต้อง'));
  const FIELDS = {
    placeOrder: {
      shopId: id('ร้าน'),
      slot: (v) => (SLOTS.includes(v) ? v : bad('เลือกรอบรับอาหาร')),
      items: (v) => {
        if (!Array.isArray(v) || !v.length) bad('เลือกเมนูอย่างน้อย 1 จาน');
        const list = v.map((i) => ({ menuId: id('เมนู')(i?.menuId), qty: whole('จำนวน', 1, 10)(i?.qty) }));
        if (new Set(list.map((i) => i.menuId)).size !== list.length) bad('มีเมนูซ้ำในออเดอร์');
        if (list.reduce((t, i) => t + i.qty, 0) > 10) bad('สั่งได้ไม่เกิน 10 จานต่อออเดอร์');
        return list;
      },
    },
    cancelOrder: { orderId: id('ออเดอร์') },
    moveOrder: { orderId: id('ออเดอร์'), to: (v) => (['COOKING', 'READY', 'DONE', 'NO_SHOW'].includes(v) ? v : bad('ไม่รู้จักสถานะนี้')) },
    setMenu: { menuId: id('เมนู'), available: yes },
    setOpen: { open: yes },
    setCapacity: { shopId: id('ร้าน'), capacity: whole('กำลังทำต่อรอบ', 1, 60) },
    setClock: { time: (v) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : bad('เวลาไม่ถูกต้อง')) },
  };
  /* คืนค่าที่สะอาดแล้ว หรือโยน RuleError ที่อ่านรู้เรื่อง */
  function clean(role, actorId, action, input) {
    if (!Object.hasOwn(PERMISSIONS, action)) bad('ไม่รู้จักคำสั่งนี้');
    if (!PERMISSIONS[action].includes(role)) throw new RuleError(50099, `รายการนี้ทำได้เฉพาะ${ROLES[PERMISSIONS[action][0]]}`);
    const out = { actorId: id('ผู้ใช้')(actorId) };
    for (const [key, check] of Object.entries(FIELDS[action])) out[key] = check((input || {})[key]);
    return out;
  }

  /* ---------- ข้อมูลตัวอย่าง (ชื่อทั้งหมดสมมติขึ้น) ---------- */
  /* [ชื่อ, อักษรคิว, ภาพ, จานต่อรอบ, นาทีเตรียม, [[เมนู, ราคา]...], จานที่จองในแต่ละรอบตั้งแต่ 10:30] */
  const SHOPS = [
    ['ครัวกะเพราป้าแดง', 'A', 'basil', 10, 10, [['กะเพราหมูสับไข่ดาว', 50], ['กะเพราไก่', 45], ['คะน้าหมูกรอบ', 55], ['ข้าวผัดหมู', 45]], [1, 2, 3, 4, 5, 6, 7, 9, 10, 10, 10, 9, 7, 4, 2, 1]],
    ['ก๋วยเตี๋ยวเรือลุงหนวด', 'B', 'noodle', 12, 5, [['เรือหมูน้ำตก', 40], ['เรือเนื้อ', 45], ['บะหมี่หมูแดง', 45], ['เกาเหลา', 50]], [0, 1, 2, 2, 4, 5, 7, 8, 12, 11, 12, 8, 6, 3, 2, 0]],
    ['ข้าวมันไก่สามย่าม', 'C', 'chicken', 14, 5, [['ข้าวมันไก่ต้ม', 45], ['ข้าวมันไก่ทอด', 45], ['ข้าวมันไก่ผสม', 55]], [1, 1, 2, 4, 4, 6, 8, 9, 13, 14, 11, 9, 6, 4, 1, 1]],
    ['ส้มตำแซ่บนัว', 'D', 'papaya', 8, 15, [['ตำไทย', 40], ['ตำปูปลาร้า', 45], ['ไก่ย่างข้าวเหนียว', 65], ['ลาบหมู', 55]], [0, 0, 1, 1, 2, 3, 3, 4, 6, 8, 7, 5, 3, 2, 0, 0]],
    ['ข้าวแกงใต้คุณยาย', 'E', 'curry', 16, 5, [['ข้าวแกงเขียวหวานไก่', 45], ['ข้าวคั่วกลิ้งหมู', 50], ['ข้าวแกงส้มปลา', 50], ['ไข่พะโล้', 40]], [1, 1, 1, 2, 2, 3, 3, 4, 5, 6, 5, 3, 2, 1, 0, 0]],
    ['บาร์ผักสวนครัว', 'F', 'salad', 10, 5, [['สลัดอกไก่', 60], ['สลัดทูน่า', 60], ['ข้าวกล้องอกไก่ย่าง', 65]], [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 2, 2, 1, 0, 0, 0]],
  ];
  const NAMES = ['มะลิ', 'ภูผา', 'ข้าวหอม', 'ต้นกล้า', 'ฟ้าใส', 'ใบเตย', 'น้ำปิง', 'ตะวัน', 'เมฆ', 'ลูกหว้า', 'ปุยฝ้าย', 'ทะเล', 'ก้อนดิน', 'พริมา', 'กันต์', 'ณดา'];
  const START = '11:40';

  function sample(date = today()) {
    const db = {
      clock: { date, time: START, simulated: true },
      students: Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `${NAMES[i % NAMES.length]} ${String(i + 1).padStart(3, '0')}` })),
      shops: SHOPS.map(([name, prefix, kind, capacity, prep], i) => ({ id: i + 1, name, prefix, kind, capacity, prep, isOpen: true })),
      menus: [], orders: [], items: [], events: [],
    };
    SHOPS.forEach((s, i) => s[5].forEach(([name, price]) => db.menus.push({ id: db.menus.length + 1, shopId: i + 1, name, price, available: name !== 'เกาเหลา' })));
    const now = minutes(START), queue = {};
    let k = 0;
    const add = (shopId, slot, qty, studentId, status) => {
      const list = db.menus.filter((m) => m.shopId === shopId && m.available), menu = list[(k * 5 + Math.floor(k / 3)) % list.length], at = minutes(slot), oid = db.orders.length + 1;
      queue[shopId] = (queue[shopId] || 0) + 1;
      db.orders.push({ id: oid, shopId, studentId, queue: db.shops[shopId - 1].prefix + String(queue[shopId]).padStart(3, '0'), slot, dishes: qty, total: menu.price * qty, status });
      db.items.push({ orderId: oid, menuId: menu.id, name: menu.name, price: menu.price, qty });
      const late = k % 7 === 0 ? 4 : -(2 + k % 5), log = (st, m) => db.events.push({ orderId: oid, status: st, at: clock(Math.min(m, now)) });
      log('QUEUED', Math.min(at - 25, now - 5 - k % 20));
      if (status !== 'QUEUED') log('COOKING', at - 9);
      if (['READY', 'DONE', 'NO_SHOW'].includes(status)) log('READY', at + late);
      if (status === 'DONE') log('DONE', at + 5);
      if (status === 'NO_SHOW') log('NO_SHOW', at + 26);
      k++;
    };
    /* ฉันคือนักศึกษาคนที่ 1: มีออเดอร์รอรับอยู่หนึ่งรายการ */
    SLOTS.forEach((slot, n) => SHOPS.forEach((s, i) => {
      let left = s[6][n] || 0;
      const at = minutes(slot);
      if (i === 2 && slot === '12:10') { add(3, slot, 1, 1, 'QUEUED'); left -= 1; }
      while (left > 0) {
        const qty = Math.min(left, 1 + (k % 3 === 0 ? 1 : 0) + (k % 5 === 0 ? 1 : 0));
        const status = at < now - 10 ? (k % 23 === 5 && at <= now - 26 ? 'NO_SHOW' : 'DONE') : at <= now ? (k % 2 ? 'READY' : 'DONE') : at === now + 10 ? (k % 3 ? 'COOKING' : 'QUEUED') : 'QUEUED';
        add(i + 1, slot, qty, 2 + k % 199, status);
        left -= qty;
      }
    }));
    db.events.sort((a, b) => minutes(a.at) - minutes(b.at) || a.orderId - b.orderId);
    db.events = db.events.map((e, i) => ({ id: i + 1, ...e }));
    return db;
  }

  return { ROLES, PERMISSIONS, RuleError, SLOTS, SLOT_MINUTES, clean, minutes, clock, sample };
});

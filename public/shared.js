/* ใช้ร่วมกันทั้งเบราว์เซอร์และเซิร์ฟเวอร์: รอบรับ คลังรูปเมนู สิทธิ์ และการตรวจข้อมูลนำเข้า */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Shared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const ROLES = { STUDENT: 'นักศึกษา', SHOP: 'ร้านค้า' };
  const PERMISSIONS = {
    placeOrder: 'STUDENT', cancelOrder: 'STUDENT',
    moveOrder: 'SHOP', addMenu: 'SHOP', editMenu: 'SHOP', deleteMenu: 'SHOP', setMenu: 'SHOP', setOpen: 'SHOP', editShop: 'SHOP',
  };
  class RuleError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  /* ---------- เวลาและรอบรับ ---------- */
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const SLOTS = Array.from({ length: 21 }, (_, i) => clock(630 + i * 10));

  /* ---------- คลังรูปเมนู: [รหัสรูป, ชื่อที่เติมให้, ราคาที่เติมให้, หมวด] ---------- */
  const CATALOG = [
    ['basil', 'กะเพราหมูสับไข่ดาว', 50, 'ข้าว'], ['friedrice', 'ข้าวผัดหมู', 45, 'ข้าว'], ['kana', 'คะน้าหมูกรอบ', 55, 'ข้าว'],
    ['omelet', 'ข้าวไข่เจียว', 35, 'ข้าว'], ['garlic', 'ข้าวหมูทอดกระเทียม', 50, 'ข้าว'], ['chicken', 'ข้าวมันไก่', 45, 'ข้าว'],
    ['friedchicken', 'ข้าวไก่ทอด', 50, 'ข้าว'], ['redpork', 'ข้าวหมูแดง', 50, 'ข้าว'], ['porkleg', 'ข้าวขาหมู', 55, 'ข้าว'],
    ['curry', 'ข้าวแกงเขียวหวานไก่', 45, 'แกงและต้ม'], ['massaman', 'ข้าวมัสมั่นไก่', 55, 'แกงและต้ม'], ['paloo', 'ไข่พะโล้', 40, 'แกงและต้ม'], ['tomyum', 'ต้มยำกุ้ง', 70, 'แกงและต้ม'],
    ['noodle', 'ก๋วยเตี๋ยวเรือ', 45, 'เส้น'], ['clearnoodle', 'ก๋วยเตี๋ยวน้ำใส', 45, 'เส้น'], ['eggnoodle', 'บะหมี่หมูแดง', 45, 'เส้น'], ['padthai', 'ผัดไทยกุ้งสด', 60, 'เส้น'], ['padseew', 'ผัดซีอิ๊วหมู', 50, 'เส้น'],
    ['papaya', 'ส้มตำไทย', 40, 'อีสานและยำ'], ['larb', 'ลาบหมู', 55, 'อีสานและยำ'], ['grilled', 'ไก่ย่างข้าวเหนียว', 65, 'อีสานและยำ'], ['salad', 'สลัดอกไก่', 60, 'อีสานและยำ'],
    ['thaitea', 'ชาไทยเย็น', 30, 'เครื่องดื่ม'], ['greentea', 'ชาเขียวเย็น', 30, 'เครื่องดื่ม'], ['coffee', 'กาแฟเย็น', 35, 'เครื่องดื่ม'], ['lemontea', 'ชามะนาว', 25, 'เครื่องดื่ม'], ['smoothie', 'สตรอว์เบอร์รีปั่น', 40, 'เครื่องดื่ม'],
    ['mango', 'ข้าวเหนียวมะม่วง', 60, 'ของหวาน'], ['bualoy', 'บัวลอย', 30, 'ของหวาน'], ['toast', 'ขนมปังปิ้งเนยนม', 30, 'ของหวาน'],
  ].map(([kind, name, price, group]) => ({ kind, name, price, group }));

  /* ---------- ตรวจข้อมูลนำเข้า ---------- */
  const bad = (message) => { throw new RuleError(400, message); };
  const whole = (label, min, max) => (v) => {
    if (v === '' || v === null || typeof v === 'boolean' || !Number.isInteger(Number(v))) bad(`${label}ต้องเป็นจำนวนเต็ม`);
    if (Number(v) < min || Number(v) > max) bad(`${label}ต้องอยู่ระหว่าง ${min} ถึง ${max}`);
    return Number(v);
  };
  const text = (label, max) => (v) => {
    const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
    if (!t) bad(`กรอก${label}`);
    if (t.length > max) bad(`${label}ยาวเกิน ${max} ตัวอักษร`);
    return t;
  };
  const id = (label) => (v) => (Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) <= 2147483647 ? Number(v) : bad(`เลือก${label}`));
  const yes = (v) => (typeof v === 'boolean' ? v : bad('ข้อมูลที่ส่งมาไม่ถูกต้อง'));
  const kind = (v) => (CATALOG.some((c) => c.kind === v) ? v : bad('เลือกรูปเมนู'));
  const email = (v) => {
    const t = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return t.length <= 120 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(t) ? t : bad('อีเมลไม่ถูกต้อง');
  };
  const kmitl = (v) => { const t = email(v); return /^[a-z0-9._%+-]+@kmitl\.ac\.th$/.test(t) ? t : bad('นักศึกษาต้องใช้อีเมล @kmitl.ac.th เท่านั้น'); };
  const password = (v) => {
    if (typeof v !== 'string' || v.length < 8) bad('รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
    return v.length <= 128 ? v : bad('รหัสผ่านยาวเกิน 128 ตัว');
  };

  const menu = { name: text('ชื่อเมนู', 60), price: whole('ราคา', 1, 1000), kind };
  const FIELDS = {
    placeOrder: {
      shopId: id('ร้าน'),
      date: (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : bad('เลือกวันรับอาหาร')),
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
    addMenu: menu,
    editMenu: { menuId: id('เมนู'), ...menu },
    deleteMenu: { menuId: id('เมนู') },
    setMenu: { menuId: id('เมนู'), available: yes },
    setOpen: { open: yes },
    editShop: { name: text('ชื่อร้าน', 60), kind, capacity: whole('จำนวนจานต่อรอบ', 1, 60), prep: whole('เวลาเตรียม', 0, 60) },
  };
  const ACCOUNT = {
    STUDENT: { name: text('ชื่อ', 60), email: kmitl, password },
    SHOP: { name: text('ชื่อเจ้าของร้าน', 60), shopName: text('ชื่อร้าน', 60), kind, email, password },
  };
  const pick = (fields, input) => Object.fromEntries(Object.entries(fields).map(([key, check]) => [key, check((input || {})[key])]));

  /* คืนค่าที่สะอาดแล้ว หรือโยน RuleError ที่อ่านรู้เรื่อง */
  function clean(role, action, input) {
    if (!Object.hasOwn(PERMISSIONS, action)) bad('ไม่รู้จักคำสั่งนี้');
    if (PERMISSIONS[action] !== role) throw new RuleError(403, `รายการนี้ทำได้เฉพาะ${ROLES[PERMISSIONS[action]]}`);
    return pick(FIELDS[action], input);
  }
  function cleanAccount(input) {
    const role = input?.role;
    if (!Object.hasOwn(ACCOUNT, String(role))) bad('เลือกว่าเป็นนักศึกษาหรือร้านค้า');
    return { role, ...pick(ACCOUNT[role], input) };
  }

  return { RuleError, SLOTS, CATALOG, minutes, clock, clean, cleanAccount };
});

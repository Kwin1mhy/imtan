/* โหมดเดโม: ทำตามกฎเดียวกับ db/03_procedures.sql แต่เก็บข้อมูลในเบราว์เซอร์
   tests/sql.test.js เทียบผลของสองฝั่งทุกขั้นตอนว่าตรงกัน */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shared.js'));
  else root.Engine = factory(root.Shared);
})(typeof self !== 'undefined' ? self : this, function (S) {
  function create(initial) {
    let db = initial || S.sample();
    const fail = (code, message) => { throw new S.RuleError(code, message); };
    const by = (list, id) => db[list].find((x) => x.id === id);
    const now = () => S.minutes(db.clock.time);
    const log = (orderId, status) => db.events.push({ id: db.events.reduce((m, e) => Math.max(m, e.id), 0) + 1, orderId, status, at: db.clock.time });
    const booked = (shopId, slot) => db.orders.filter((o) => o.shopId === shopId && o.slot === slot && o.status !== 'CANCELLED').reduce((t, o) => t + o.dishes, 0);

    const actions = {
      placeOrder({ actorId, shopId, slot, items }) {
        const shop = by('shops', shopId) || fail(50001, 'ไม่พบร้านนี้');
        if (!by('students', actorId)) fail(50001, 'ไม่พบนักศึกษาคนนี้');
        if (!shop.isOpen) fail(50002, 'ร้านนี้หยุดรับออเดอร์แล้ว');
        const lines = items.map((i) => ({ ...i, menu: by('menus', i.menuId) }));
        if (lines.some((l) => l.menu?.shopId !== shopId)) fail(50003, 'ออเดอร์หนึ่งต้องเป็นเมนูของร้านเดียว');
        if (lines.some((l) => !l.menu.available)) fail(50004, 'มีเมนูที่เพิ่งหมด เลือกใหม่อีกครั้ง');
        if (S.minutes(slot) - now() < shop.prep) fail(50005, 'รอบนี้ทำไม่ทันแล้ว เลือกรอบถัดไป');
        if (db.orders.filter((o) => o.studentId === actorId && ['QUEUED', 'COOKING', 'READY'].includes(o.status)).length >= 3) fail(50006, 'มีออเดอร์ที่ยังไม่ได้รับ 3 รายการแล้ว');
        const dishes = lines.reduce((t, l) => t + l.qty, 0), used = booked(shopId, slot);
        if (used + dishes > shop.capacity) fail(50007, `รอบ ${slot} เหลือ ${Math.max(0, shop.capacity - used)} จาน`);
        const id = db.orders.reduce((m, o) => Math.max(m, o.id), 0) + 1;
        const no = db.orders.filter((o) => o.shopId === shopId).reduce((m, o) => Math.max(m, Number(o.queue.slice(1))), 0) + 1;
        db.orders.push({ id, shopId, studentId: actorId, queue: shop.prefix + String(no).padStart(3, '0'), slot, dishes, total: lines.reduce((t, l) => t + l.qty * l.menu.price, 0), status: 'QUEUED' });
        for (const l of lines.sort((a, b) => a.menuId - b.menuId)) db.items.push({ orderId: id, menuId: l.menuId, name: l.menu.name, price: l.menu.price, qty: l.qty });
        log(id, 'QUEUED');
      },
      cancelOrder({ actorId, orderId }) {
        const o = by('orders', orderId);
        if (o?.studentId !== actorId) fail(50001, 'ไม่พบออเดอร์นี้ในรายการของคุณ');
        if (o.status !== 'QUEUED') fail(50008, 'ร้านเริ่มทำแล้ว ยกเลิกไม่ได้');
        o.status = 'CANCELLED'; log(o.id, o.status);
      },
      moveOrder({ actorId, orderId, to }) {
        const o = by('orders', orderId);
        if (o?.shopId !== actorId) fail(50001, 'ไม่พบออเดอร์นี้ในร้านของคุณ');
        if (!({ QUEUED: ['COOKING'], COOKING: ['READY'], READY: ['DONE', 'NO_SHOW'] }[o.status] || []).includes(to)) fail(50009, 'ออเดอร์นี้เปลี่ยนสถานะไปแล้ว');
        if (to === 'NO_SHOW' && now() - S.minutes(o.slot) < 25) fail(50010, 'ต้องรอให้เลยรอบรับไป 15 นาทีก่อน');
        o.status = to; log(o.id, to);
      },
      setMenu({ actorId, menuId, available }) {
        const m = by('menus', menuId);
        if (m?.shopId !== actorId) fail(50001, 'ไม่พบเมนูนี้ในร้านของคุณ');
        m.available = available;
      },
      setOpen({ actorId, open }) { (by('shops', actorId) || fail(50001, 'ไม่พบร้านนี้')).isOpen = open; },
      setCapacity({ shopId, capacity }) {
        const shop = by('shops', shopId) || fail(50001, 'ไม่พบร้านนี้');
        const peak = Math.max(0, ...S.SLOTS.filter((t) => S.minutes(t) >= now()).map((t) => booked(shopId, t)));
        if (capacity < peak) fail(50011, `มีรอบที่จองไปแล้ว ${peak} จาน ลดต่ำกว่านี้ไม่ได้`);
        shop.capacity = capacity;
      },
      setClock({ time }) {
        if (S.minutes(time) <= now()) fail(50012, 'นาฬิกาจำลองเดินหน้าได้อย่างเดียว');
        db.clock.time = time;
      },
    };
    return {
      state: () => structuredClone(db),
      run(role, actorId, action, input) { actions[action](S.clean(role, actorId, action, input)); },
      reset() { db = S.sample(); },
    };
  }
  return { create };
});

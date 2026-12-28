{
const S = window.Shared, $ = (id) => document.getElementById(id), main = $('main'), panel = $('panel');
const STATUS = { QUEUED: 'รอทำ', COOKING: 'กำลังทำ', READY: 'พร้อมรับ', DONE: 'รับแล้ว', CANCELLED: 'ยกเลิก', NO_SHOW: 'ไม่มารับ' };
const VIEW_ROLE = { student: 'STUDENT', shop: 'SHOP', canteen: 'ADMIN' };
const WALK = 10, ME = 1;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const baht = (n) => '฿' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
const by = (list, id) => list.find((x) => x.id === id);
const total = (list, key) => list.reduce((t, x) => t + x[key], 0);
const memory = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

/* ---------- แหล่งข้อมูล: SQL Server ผ่าน API หรือเดโมในเบราว์เซอร์ ---------- */
const STORE = 'imtan-v1';
let source, st;
const view = () => (['student', 'shop', 'canteen', 'about'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'student');
const pref = { cls: memory.get('imtan-class') ?? '13:00', eat: Number(memory.get('imtan-eat')) || 20, shop: Number(memory.get('imtan-shop')) || 1 };
const actor = () => { const role = VIEW_ROLE[view()] || 'ADMIN'; return [role, role === 'SHOP' ? pref.shop : ME]; };

async function connect() {
  let r = null, body = null;
  try { r = await fetch('api/state'); body = await r.json(); } catch { body = null; }
  if (r?.ok && Array.isArray(body?.orders)) {
    const post = async (url, data) => {
      const [role, id] = actor();
      let res, out;
      try {
        res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client': 'imtan', 'X-Role': role, 'X-Actor': String(id) }, body: JSON.stringify(data || {}) });
        out = await res.json();
      } catch { throw new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ ข้อมูลยังไม่ถูกบันทึก'); }
      if (!res.ok) throw new Error(out.message);
      return out;
    };
    st = body;
    source = { name: 'ข้อมูลจาก SQL Server (ชื่อร้านและนักศึกษาเป็นข้อมูลตัวอย่าง)', run: (a, d) => post('api/actions/' + a, d), reset: () => post('api/reset') };
    /* เปิดหลายเครื่องพร้อมกันได้: ดึงข้อมูลใหม่ทุก 10 วินาทีเมื่อไม่ได้กรอกอะไรอยู่ */
    setInterval(async () => {
      if (busy || panel.open || document.hidden || document.activeElement?.matches('input,select')) return;
      try {
        const res = await fetch('api/state'), next = await res.json();
        if (res.ok && !busy && !panel.open && JSON.stringify(next) !== JSON.stringify(st)) { st = next; render(); }
      } catch { /* รอบหน้าลองใหม่ ถ้าผู้ใช้กดทำรายการจะเห็นข้อความเอง */ }
    }, 10000);
    return;
  }
  /* เซิร์ฟเวอร์เปิดอยู่แต่ฐานข้อมูลมีปัญหา: ต้องบอกตรงๆ ห้ามสลับไปเดโมเงียบๆ */
  if (r?.status === 503 && body?.message) throw new Error(body.message);
  let saved = null;
  try { saved = JSON.parse(memory.get(STORE)); } catch { saved = null; }
  const whole = saved?.clock?.time && ['students', 'shops', 'menus', 'orders', 'items', 'events'].every((k) => Array.isArray(saved[k]));
  const engine = window.Engine.create(whole ? saved : undefined);
  const done = () => { source.saved = memory.set(STORE, JSON.stringify(engine.state())); return engine.state(); };
  source = {
    name: 'เดโม: ข้อมูลสมมติ เก็บไว้ในเบราว์เซอร์นี้เท่านั้น', saved: true,
    run: async (a, d) => { engine.run(...actor(), a, d); return done(); },
    reset: async () => { engine.reset(); return done(); },
  };
  st = engine.state();
}

/* ---------- การคำนวณ ---------- */
const now = () => S.minutes(st.clock.time);
const loads = () => { const m = {}; for (const o of st.orders) if (o.status !== 'CANCELLED') m[o.shopId + o.slot] = (m[o.shopId + o.slot] || 0) + o.dishes; return (shop, slot) => m[shop.id + slot] || 0; };
/* ต้องรับอาหารไม่เกินเวลานี้จึงกินและเดินไปเรียนทัน */
const deadline = () => (pref.cls ? S.minutes(pref.cls) - WALK - pref.eat : Infinity);
const canMake = (shop, slot) => S.minutes(slot) - now() >= shop.prep;
const items = (o) => st.items.filter((i) => i.orderId === o.id).map((i) => `${esc(i.name)} x${i.qty}`).join(', ');

/* ---------- หน้า ---------- */
const CUTLERY = '<svg class="cutlery" viewBox="0 0 90 300" aria-hidden="true"><g fill="#2a1512" opacity=".18" transform="translate(6 8)"><ellipse cx="24" cy="44" rx="19" ry="34"/><rect x="20" y="74" width="8" height="206" rx="4"/><path d="M58 10v52c0 14 22 14 22 0V10" /><rect x="65" y="70" width="8" height="210" rx="4"/></g><g fill="#eceff2"><ellipse cx="24" cy="44" rx="19" ry="34"/><rect x="20" y="74" width="8" height="206" rx="4"/><path d="M56 8h5v40h5V8h6v40h5V8h5v54c0 9-5 13-9 14v200a4 4 0 0 1-8 0V76c-4-1-9-5-9-14z"/></g><ellipse cx="22" cy="42" rx="12" ry="25" fill="#cfd5da"/></svg>';
const views = {
  student() {
    const load = loads(), limit = deadline(), mine = st.orders.filter((o) => o.studentId === ME);
    const active = mine.filter((o) => ['QUEUED', 'COOKING', 'READY'].includes(o.status)).sort((a, b) => a.slot.localeCompare(b.slot)), past = mine.filter((o) => !active.includes(o)).reverse();
    const shops = st.shops.map((s) => {
      const first = s.isOpen ? S.SLOTS.find((t) => canMake(s, t) && load(s, t) < s.capacity) : null;
      return { s, first, spare: first ? limit - S.minutes(first) : -Infinity };
    }).sort((a, b) => (a.first ? S.minutes(a.first) : 9999) - (b.first ? S.minutes(b.first) : 9999) || a.s.id - b.s.id);
    const ok = shops.filter((x) => x.first && x.spare >= 0).length, any = shops.some((x) => x.first);
    const upcoming = S.SLOTS.filter((t) => S.minutes(t) > now()).slice(0, 8);
    const title = !any ? 'วันนี้ไม่มีรอบรับเหลือแล้ว' : !pref.cls ? 'เที่ยงนี้กินอะไรดี' : ok ? `กินทันเรียน ${pref.cls} ได้ ${ok} ร้าน` : `ไม่มีร้านที่ทันเรียน ${pref.cls}`;
    const classes = ['', ...['12:30', '13:00', '13:30', '14:00']];
    return `<section class="band egg"><div class="wrap hero"><div><h1>${title}</h1>
      <p class="lead">${any ? 'บอกเวลาเรียน แล้วเลือกรอบรับที่ยังมีที่ว่าง ร้านจะทำให้พร้อมตามรอบ จ่ายเงินตอนรับ' : 'รอบสุดท้ายคือ 13:50 กด "เริ่มข้อมูลตัวอย่างใหม่" ที่ท้ายหน้าเพื่อลองอีกครั้ง'}</p>
      <div class="ask"><fieldset><legend>เข้าเรียนกี่โมง</legend><div class="chips">${classes.map((c) => `<label><input type="radio" name="cls" value="${c}" ${pref.cls === c ? 'checked' : ''}><span>${c || 'ไม่รีบ'}</span></label>`).join('')}</div></fieldset>
      ${pref.cls ? `<fieldset><legend>ใช้เวลากิน</legend><div class="chips">${[10, 20, 30].map((m) => `<label><input type="radio" name="eat" value="${m}" ${pref.eat === m ? 'checked' : ''}><span>${m} นาที</span></label>`).join('')}</div></fieldset>` : ''}</div>
      ${pref.cls && limit > now() ? `<div class="plan"><span style="flex:2">รับไม่เกิน ${S.clock(limit)}<small>ตอนนี้ ${st.clock.time}</small></span><span style="flex:${pref.eat / 10}">กิน<small>${pref.eat} นาที</small></span><span style="flex:1">เดิน<small>${WALK} นาที</small></span><span style="flex:1.2">${pref.cls}<small>เข้าเรียน</small></span></div>` : ''}</div>
      <div class="art">${window.dish('basil', 'ข้าวกะเพราไข่ดาว')}${CUTLERY}</div></div></section>
    ${active.length ? `<section class="band tint"><div class="wrap"><h2>คิวของคุณ</h2><div class="tickets">${active.map((o) => { const s = by(st.shops, o.shopId), at = ['QUEUED', 'COOKING', 'READY'].indexOf(o.status); return `<article class="ticket"><div><span>รับ ${o.slot}</span><span class="big">${esc(o.queue)}</span><span>${baht(o.total)}</span></div><div><h3>${esc(s.name)}</h3><p>${items(o)}</p><ol class="steps">${['QUEUED', 'COOKING', 'READY'].map((k, i) => `<li class="${i <= at ? 'on' : ''}">${STATUS[k]}</li>`).join('')}</ol>${o.status === 'QUEUED' ? `<button class="link" type="button" data-cancel="${o.id}">ยกเลิกออเดอร์</button>` : `<p class="soft">${o.status === 'READY' ? 'ไปรับที่หน้าร้านได้เลย' : 'ร้านเริ่มทำแล้ว ยกเลิกไม่ได้'}</p>`}</div></article>`; }).join('')}</div></div></section>` : ''}
    <section class="band"><div class="wrap"><h2>เรียงตามรอบที่รับได้เร็วสุด</h2><div class="shops">${shops.map(({ s, first, spare }) => {
      const menu = st.menus.filter((m) => m.shopId === s.id && m.available), low = Math.min(...menu.map((m) => m.price));
      const line = !s.isOpen ? '<p class="late">หยุดรับออเดอร์ชั่วคราว</p>' : !menu.length ? '<p class="late">เมนูหมดแล้ว</p>' : !first ? '<p class="late">รอบที่เหลือเต็มแล้ว</p>' : `<p>รับได้เร็วสุด <b>${first}</b></p>${pref.cls ? (spare >= 0 ? `<p class="fit">ทันเรียน${spare ? ` เหลือเวลาเผื่อ ${spare} นาที` : 'พอดี'}</p>` : `<p class="late">ไม่ทันเรียน ช้าไป ${-spare} นาที</p>`) : ''}`;
      return `<article class="shop ${s.isOpen ? '' : 'off'}">${window.dish(s.kind)}<div><h3>${esc(s.name)}</h3>${line}${menu.length ? `<p class="soft">เริ่มต้น ${baht(low)}</p>` : ''}</div>${upcoming.length ? `<div class="spark" role="img" aria-label="ความแน่นของรอบถัดไป ${upcoming.map((t) => `${t} จอง ${load(s, t)} จาก ${s.capacity}`).join(', ')}">${upcoming.map((t, i) => { const p = Math.min(100, load(s, t) / s.capacity * 100); return `<div><i class="${p >= 100 ? 'full' : ''}"><b style="height:${p}%"></b></i><small>${i % 2 ? '&nbsp;' : t}</small></div>`; }).join('')}</div>` : '<span></span>'}<button class="btn go" type="button" data-order="${s.id}" ${first && menu.length ? '' : 'disabled'}>เลือกเมนู</button></article>`; }).join('')}</div>
      ${past.length ? `<div class="section"><h2>ออเดอร์ก่อนหน้า</h2><ul class="list">${past.map((o) => `<li><b>${esc(o.queue)}</b> ${esc(by(st.shops, o.shopId).name)} ${items(o)} <span class="soft">${STATUS[o.status]}</span></li>`).join('')}</ul></div>` : ''}</div></section>`;
  },

  shop() {
    const s = by(st.shops, pref.shop) || st.shops[0], mine = st.orders.filter((o) => o.shopId === s.id).sort((a, b) => a.slot.localeCompare(b.slot) || a.id - b.id);
    const todo = mine.filter((o) => ['QUEUED', 'COOKING'].includes(o.status)), slot = todo[0]?.slot, count = {};
    for (const o of todo.filter((x) => x.slot === slot)) for (const i of st.items.filter((x) => x.orderId === o.id)) count[i.name] = (count[i.name] || 0) + i.qty;
    const next = { QUEUED: ['COOKING', 'เริ่มทำ'], COOKING: ['READY', 'พร้อมรับ'], READY: ['DONE', 'รับแล้ว'] };
    const column = (k) => {
      const list = mine.filter((o) => o.status === k); let round = '';
      return `<div><h2>${STATUS[k]} <span>${list.length} คิว</span></h2>${list.length ? list.map((o) => { const head = o.slot !== round ? `<p class="round"><span>รอบ ${o.slot}</span><span class="soft">${total(list.filter((x) => x.slot === o.slot), 'dishes')} จาน</span></p>` : ''; round = o.slot; const late = k !== 'READY' && S.minutes(o.slot) <= now(); return `${head}<div class="job ${late ? 'hot' : ''}"><span class="big">${esc(o.queue)}</span><span>${items(o)}${late ? '<br><span class="late">ถึงรอบแล้ว</span>' : ''}</span><button class="btn ${k === 'READY' ? '' : 'go'}" type="button" data-move="${o.id}" data-to="${next[k][0]}">${next[k][1]}</button>${k === 'READY' && now() - S.minutes(o.slot) >= 25 ? `<button class="link" style="grid-column:2" type="button" data-move="${o.id}" data-to="NO_SHOW">ลูกค้าไม่มารับ</button>` : ''}</div>`; }).join('') : '<p class="empty">ไม่มีคิว</p>'}</div>`;
    };
    return `<section class="band egg"><div class="wrap"><div class="row between"><label class="row"><span class="soft" style="color:inherit">ร้าน</span><select id="shopPick">${st.shops.map((x) => `<option value="${x.id}" ${x.id === s.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label><button class="btn ${s.isOpen ? '' : 'go'}" style="border-color:var(--onegg);${s.isOpen ? 'color:var(--onegg)' : ''}" type="button" data-openshop="${!s.isOpen}">${s.isOpen ? 'หยุดรับออเดอร์' : 'เปิดรับออเดอร์'}</button></div>
      <h1 style="margin-top:20px">${slot ? `รอบ ${slot} ต้องทำอีก ${Object.values(count).reduce((a, b) => a + b, 0)} จาน` : 'ทำครบทุกคิวแล้ว'}</h1>
      ${slot ? `<div class="next">${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span><b class="big">${q}</b>${esc(n)}</span>`).join('')}</div>` : ''}${s.isOpen ? '' : '<p class="lead">ร้านหยุดรับออเดอร์ใหม่อยู่ คิวเดิมยังต้องทำต่อ</p>'}</div></section>
    <section class="band"><div class="wrap"><div class="board" tabindex="0" role="region" aria-label="กระดานคิว">${['QUEUED', 'COOKING', 'READY'].map(column).join('')}</div>
      <div class="section"><h2>เมนูวันนี้</h2><ul class="avail">${st.menus.filter((m) => m.shopId === s.id).map((m) => `<li><span>${esc(m.name)} <span class="soft">${baht(m.price)}</span>${m.available ? '' : '<br><span class="late">หมด</span>'}</span><button class="btn" type="button" data-menu="${m.id}" data-on="${!m.available}">${m.available ? 'แจ้งว่าหมด' : 'เปิดขาย'}</button></li>`).join('')}</ul></div></div></section>`;
  },

  canteen() {
    const load = loads(), all = total(st.shops, 'capacity');
    const rate = (t) => st.shops.reduce((x, s) => x + load(s, t), 0) / all;
    const peak = S.SLOTS.reduce((a, b) => (rate(b) > rate(a) ? b : a)), pct = Math.round(rate(peak) * 100);
    const full = st.shops.filter((s) => load(s, peak) >= s.capacity), free = [...st.shops].sort((a, b) => (b.capacity - load(b, peak)) - (a.capacity - load(a, peak)))[0];
    const good = st.orders.filter((o) => o.status !== 'CANCELLED');
    const ready = st.events.filter((e) => e.status === 'READY').map((e) => { const o = by(st.orders, e.orderId); return { shopId: o.shopId, ok: e.at <= o.slot }; });
    const share = (l) => (l.length ? Math.round(l.filter((x) => x.ok).length / l.length * 100) : null);
    const shade = (p) => (p >= 1 ? '#e2503f' : p >= .75 ? '#f58a4b' : p >= .5 ? '#ffb84d' : p > 0 ? '#ffe2a3' : '#fffaf0');
    return `<section class="band egg"><div class="wrap"><h1>รอบ ${peak} แน่นที่สุด จองแล้ว ${pct}%</h1>
      <p class="lead">${full.length ? `${full.map((s) => esc(s.name)).join(', ')} เต็มในรอบนี้` : 'ยังไม่มีร้านที่เต็มในรอบนี้'} ส่วน${esc(free.name)}ยังรับได้อีก ${free.capacity - load(free, peak)} จาน</p>
      <div class="scroll" style="margin-top:24px" tabindex="0" role="region" aria-label="ตารางความแน่น เลื่อนด้านข้างได้"><table class="heat"><thead><tr><th></th>${S.SLOTS.map((t) => `<th class="${now() >= S.minutes(t) && now() < S.minutes(t) + 10 ? 'now' : ''}">${t}</th>`).join('')}</tr></thead><tbody>${st.shops.map((s) => `<tr><th>${esc(s.name)}</th>${S.SLOTS.map((t) => { const n = load(s, t); return `<td style="background:${shade(n / s.capacity)}" title="${esc(s.name)} ${t} จอง ${n} จาก ${s.capacity}">${n || ''}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="key"><span>ตัวเลขคือจานที่จอง</span><span><i style="background:#ffe2a3"></i>ไม่ถึงครึ่ง</span><span><i style="background:#ffb84d"></i>ครึ่งหนึ่งขึ้นไป</span><span><i style="background:#f58a4b"></i>75% ขึ้นไป</span><span><i style="background:#e2503f"></i>เต็ม</span></p></div></section>
    <section class="band tint"><div class="wrap kpi"><div><b class="big">${total(good, 'dishes')}</b>จานที่จองวันนี้</div><div><b class="big">${ready.length ? share(ready) + '%' : 'ยังไม่มี'}</b>ทำเสร็จทันรอบรับ</div><div><b class="big">${st.orders.filter((o) => o.status === 'NO_SHOW').length}</b>ออเดอร์ที่ไม่มารับ</div></div></section>
    <section class="band"><div class="wrap two"><div><h2>กำลังทำต่อรอบ</h2><p class="soft">จำนวนจานที่ร้านทำได้ใน 10 นาที มีผลกับการจองใหม่ทันที</p><ul class="cap" style="margin-top:12px">${st.shops.map((s) => `<li><label for="cap${s.id}">${esc(s.name)}</label><input id="cap${s.id}" type="number" inputmode="numeric" min="1" max="60" value="${s.capacity}"><button class="btn" type="button" data-cap="${s.id}">บันทึก</button><p class="err" role="alert"></p></li>`).join('')}</ul></div>
      <div><h2>ทำเสร็จทันรอบ แยกตามร้าน</h2><p class="soft">นับจากเวลาที่ร้านกดพร้อมรับ เทียบกับเวลาเริ่มรอบ</p><ul class="ontime" style="margin-top:12px">${st.shops.map((s) => ({ s, p: share(ready.filter((r) => r.shopId === s.id)) })).sort((a, b) => (a.p ?? 101) - (b.p ?? 101)).map(({ s, p }) => `<li><div class="row between"><span>${esc(s.name)}</span><b>${p === null ? 'ยังไม่มีข้อมูล' : p + '%'}</b></div><div class="meter"><i style="width:${p || 0}%"></i></div></li>`).join('')}</ul></div></div></section>`;
  },
  about: () => $('about').innerHTML,
};

function render() {
  const v = view();
  main.innerHTML = views[v]();
  document.querySelectorAll('nav a').forEach((a) => (a.hash === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const nav = document.querySelector('nav'), here = nav.querySelector('[aria-current]');
  nav.scrollLeft = here.offsetLeft - nav.offsetLeft - 40;
  const heat = main.querySelector('.scroll'), col = heat?.querySelector('.now');
  if (col) heat.scrollLeft = col.offsetLeft - heat.querySelector('tbody th').offsetWidth - 60;
  $('now').textContent = st.clock.time;
  $('simText').textContent = st.clock.simulated ? 'เวลาจำลอง' : 'เวลาไทย';
  $('tick').hidden = !st.clock.simulated;
  $('tick').disabled = now() >= 14 * 60 + 30;
  $('mode').textContent = source.name + (source.saved === false ? ' (บันทึกลงเบราว์เซอร์ไม่ได้ ข้อมูลจะหายเมื่อปิดหน้า)' : '');
}

/* ---------- แผงสั่งอาหาร ---------- */
let cart = null;
function show(title, body) {
  panel.innerHTML = `<div class="ph"><h2 id="panelTitle">${title}</h2><button class="btn" type="button" data-close>ปิด</button></div><div class="pb">${body}</div>`;
  if (!panel.open) { panel.showModal(); panel.scrollTop = 0; }
}
function openOrder(id) { cart = { shopId: id, qty: {}, slot: null }; drawOrder(); }
function drawOrder(error = '') {
  const s = by(st.shops, cart.shopId), load = loads(), limit = deadline(), menu = st.menus.filter((m) => m.shopId === s.id);
  const dishes = Object.values(cart.qty).reduce((a, b) => a + b, 0), sum = menu.reduce((t, m) => t + (cart.qty[m.id] || 0) * m.price, 0), need = Math.max(1, dishes);
  const slots = S.SLOTS.filter((t) => canMake(s, t)), fits = (t) => s.capacity - load(s, t) >= need;
  if (cart.slot && !(slots.includes(cart.slot) && fits(cart.slot))) cart.slot = null;
  if (!cart.slot) cart.slot = slots.find(fits) || null;
  const scroll = panel.scrollTop, focus = document.activeElement?.id;
  show(esc(s.name), `<ul class="menu">${menu.map((m) => { const q = cart.qty[m.id] || 0; return `<li><span><b>${esc(m.name)}</b><br><span class="soft">${baht(m.price)}</span></span>${m.available ? `<span class="qty"><button type="button" id="less${m.id}" data-less="${m.id}" aria-label="ลด ${esc(m.name)}" ${q ? '' : 'disabled'}>-</button><output>${q}</output><button type="button" id="more${m.id}" data-more="${m.id}" aria-label="เพิ่ม ${esc(m.name)}" ${dishes >= 10 ? 'disabled' : ''}>+</button></span>` : '<span class="late">หมด</span>'}</li>`; }).join('')}</ul>
    <fieldset><legend><h3>รอบรับ</h3></legend><p class="soft">${pref.cls ? `รับไม่เกิน ${S.clock(limit)} จึงทันเรียน ${pref.cls}` : 'เลือกเวลาที่สะดวก'}</p><div class="slots">${slots.map((t) => { const left = Math.max(0, s.capacity - load(s, t)), late = S.minutes(t) > limit; return `<label><input type="radio" name="slot" id="slot${t.replace(':', '')}" value="${t}" ${cart.slot === t ? 'checked' : ''} ${fits(t) ? '' : 'disabled'}><span>${t}<small>${!left ? 'เต็ม' : late ? 'ไม่ทันเรียน' : `เหลือ ${left}`}</small></span></label>`; }).join('')}</div></fieldset>
    <div class="pay"><p class="err" role="alert">${esc(error)}</p><div class="row between"><span class="sum">${baht(sum)}</span><button class="btn go" type="button" data-send ${dishes && cart.slot ? '' : 'disabled'}>${dishes ? `สั่ง ${dishes} จาน${cart.slot ? ` รับ ${cart.slot}` : ''}` : 'เลือกเมนูก่อน'}</button></div></div>`);
  panel.scrollTop = scroll;
  if (focus) $(focus)?.focus();
}

/* ---------- เหตุการณ์ ---------- */
let toastTimer, busy = false;
function toast(text) { $('toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 3500); }
async function act(action, data, message, onError = toast) {
  if (busy) return false;
  busy = true;
  try {
    st = action === 'reset' ? await source.reset() : await source.run(action, data);
    render();
    if (message) toast(typeof message === 'function' ? message() : message);
    return true;
  } catch (e) { onError(e.message); return false; } finally { busy = false; }
}
document.addEventListener('click', async (e) => {
  if (e.target === panel) return panel.close();
  const el = e.target.closest('button'), d = el?.dataset;
  if (!el) return;
  if ('close' in d) panel.close();
  else if (d.order) openOrder(Number(d.order));
  else if (d.more) { cart.qty[d.more] = (cart.qty[d.more] || 0) + 1; drawOrder(); }
  else if (d.less) { cart.qty[d.less] -= 1; drawOrder(); }
  else if ('send' in d) {
    const list = Object.entries(cart.qty).filter(([, q]) => q).map(([menuId, qty]) => ({ menuId: Number(menuId), qty }));
    el.disabled = true;
    if (await act('placeOrder', { shopId: cart.shopId, slot: cart.slot, items: list }, () => { const o = st.orders.filter((x) => x.studentId === ME).at(-1); return `ได้คิว ${o.queue} รับ ${o.slot}`; }, drawOrder)) { panel.close(); document.querySelector('.tickets')?.scrollIntoView({ block: 'center' }); }
  }
  else if (d.cancel) show('ยกเลิกออเดอร์', `<p>คิว <b>${esc(by(st.orders, Number(d.cancel)).queue)}</b> จะถูกยกเลิก และที่ว่างในรอบจะกลับไปให้คนอื่น</p><p class="err" role="alert"></p><button class="btn stop" type="button" data-sure="${d.cancel}">ยกเลิกออเดอร์นี้</button>`);
  else if (d.sure) { if (await act('cancelOrder', { orderId: Number(d.sure) }, 'ยกเลิกแล้ว', (m) => { panel.querySelector('.err').textContent = m; })) panel.close(); }
  else if (d.move) act('moveOrder', { orderId: Number(d.move), to: d.to }, `คิว ${by(st.orders, Number(d.move)).queue}: ${STATUS[d.to]}`);
  else if (d.menu) act('setMenu', { menuId: Number(d.menu), available: d.on === 'true' }, d.on === 'true' ? 'เปิดขายแล้ว' : 'แจ้งว่าหมดแล้ว');
  else if (d.openshop) act('setOpen', { open: d.openshop === 'true' }, d.openshop === 'true' ? 'เปิดรับออเดอร์แล้ว' : 'หยุดรับออเดอร์แล้ว');
  else if (d.cap) act('setCapacity', { shopId: Number(d.cap), capacity: $('cap' + d.cap).value }, 'บันทึกกำลังทำแล้ว', (m) => { el.parentElement.querySelector('.err').textContent = m; });
  else if (el.id === 'tick') act('setClock', { time: S.clock(now() + 10) });
  else if (el.id === 'reset') show('เริ่มข้อมูลตัวอย่างใหม่', '<p>รายการที่ทำไว้ทั้งหมดจะหายไป และเวลาจะกลับไปที่ 11:40</p><p class="err" role="alert"></p><button class="btn stop" type="button" data-wipe>ล้างและเริ่มใหม่</button>');
  else if ('wipe' in d) { if (await act('reset', null, 'เริ่มใหม่แล้ว', (m) => { panel.querySelector('.err').textContent = m; })) panel.close(); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'slot') { cart.slot = t.value; drawOrder(); }
  if (t.name === 'cls' || t.name === 'eat') { pref[t.name] = t.name === 'eat' ? Number(t.value) : t.value; memory.set(t.name === 'eat' ? 'imtan-eat' : 'imtan-class', t.value); render(); main.querySelector(`[name=${t.name}]:checked`)?.focus(); }
  if (t.id === 'shopPick') { pref.shop = Number(t.value); memory.set('imtan-shop', t.value); render(); $('shopPick').focus(); }
});
addEventListener('hashchange', () => { if (!st) return; if (panel.open) panel.close(); render(); scrollTo(0, 0); });

connect().then(render).catch((e) => { main.innerHTML = `<section class="band egg"><div class="wrap"><h1>เปิดข้อมูลไม่ได้</h1><p class="lead">${esc(e.message)}</p></div></section>`; });
}

{
const S = window.Shared, Sound = window.Sound, $ = (id) => document.getElementById(id), main = $('main'), panel = $('panel');
const STATUS = { QUEUED: 'รอทำ', COOKING: 'กำลังทำ', READY: 'พร้อมรับ', DONE: 'รับแล้ว', CANCELLED: 'ยกเลิก', NO_SHOW: 'ไม่มารับ' };
const ACTIVE = ['QUEUED', 'COOKING', 'READY'];
const WALK = 10;
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const baht = (n) => '฿' + Number(n).toLocaleString('en-US');
const by = (list, id) => list.find((x) => x.id === id);
const total = (list, key) => list.reduce((t, x) => t + x[key], 0);
const memory = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* จำค่าไม่ได้ก็ยังใช้ได้ */ } } };
const pref = { cls: memory.get('imtan-class') ?? '13:00', eat: Number(memory.get('imtan-eat')) || 20 };

/* ---------- ติดต่อเซิร์ฟเวอร์ ---------- */
let st = { me: null }, turn = 0, offline = false;
async function send(url, data) {
  let res, out;
  const mine = ++turn;
  try {
    res = await fetch(url, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Client': 'imtan' }, body: JSON.stringify(data) });
    out = await res.json();
  } catch { throw new Error('ติดต่อเซิร์ฟเวอร์ไม่ได้ ตรวจว่าหน้าต่างอิ่มทันยังเปิดอยู่'); }
  if (!res.ok) {
    if (res.status === 401 && st.me) { panel.close(); update({ me: null }); }
    throw new Error(out.message);
  }
  /* คำตอบที่มาช้ากว่าคำสั่งใหม่ต้องไม่ทับข้อมูลล่าสุด */
  if (mine === turn) update(out);
}
function update(next) {
  const before = st;
  st = next;
  if (before.me && next.me && before.me.email === next.me.email) {
    const known = new Map(before.orders.map((o) => [o.id, o.status]));
    if (next.me.role === 'SHOP') {
      const fresh = next.orders.filter((o) => !known.has(o.id));
      if (fresh.length) { Sound.play('order'); toast(`ออเดอร์ใหม่ ${fresh.map((o) => o.queue).join(', ')}`); }
    } else {
      const ready = next.orders.filter((o) => o.status === 'READY' && known.has(o.id) && known.get(o.id) !== 'READY');
      if (ready.length) { Sound.play('ready'); toast(`คิว ${ready.map((o) => o.queue).join(', ')} พร้อมรับแล้ว ไปรับได้เลย`); }
    }
  }
  if (JSON.stringify(before) !== JSON.stringify(next)) render();
}
/* ดึงข้อมูลใหม่ทุก 5 วินาที ทั้งสองฝั่งจึงเห็นออเดอร์และสถานะตรงกัน */
setInterval(async () => {
  if (busy || !st.me) return;
  try { await send('api/state'); if (offline) { offline = false; toast('กลับมาเชื่อมต่อแล้ว'); } } catch (e) { if (!offline) toast(e.message); offline = true; }
}, 5000);

/* ---------- การคำนวณ ---------- */
const tomorrow = () => st.clock.day !== st.clock.date;
const now = () => (tomorrow() ? 0 : S.minutes(st.clock.time));
const load = (shop, slot) => st.loads.find((l) => l.shopId === shop.id && l.slot === slot)?.booked || 0;
/* ต้องรับอาหารไม่เกินเวลานี้จึงกินและเดินไปเรียนทัน */
const deadline = () => (pref.cls ? S.minutes(pref.cls) - WALK - pref.eat : Infinity);
const canMake = (shop, slot) => tomorrow() || S.minutes(slot) - now() >= shop.prep;
const items = (o) => o.items.map((i) => `${esc(i.name)} x${i.qty}`).join(', ');
const dayName = (date) => (date === st.clock.date ? '' : date > st.clock.date ? 'พรุ่งนี้ ' : `${Number(date.slice(8))}/${Number(date.slice(5, 7))} `);

/* ---------- หน้าก่อนเข้าสู่ระบบ ---------- */
const CUTLERY = '<svg class="cutlery" viewBox="0 0 90 300" aria-hidden="true"><g fill="#eceff2"><ellipse cx="24" cy="44" rx="19" ry="34"/><rect x="20" y="74" width="8" height="206" rx="4"/><path d="M56 8h5v40h5V8h6v40h5V8h5v54c0 9-5 13-9 14v200a4 4 0 0 1-8 0V76c-4-1-9-5-9-14z"/></g><ellipse cx="22" cy="42" rx="12" ry="25" fill="#cfd5da"/></svg>';
const field = (name, label, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input name="${name}" required ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
const PASSWORD = (label, auto) => field('password', label, `type="password" minlength="8" maxlength="128" autocomplete="${auto}"`, auto === 'new-password' ? 'อย่างน้อย 8 ตัว' : '');
const authPage = (dish, title, lead, form, button, other) => `<section class="band egg fill"><div class="wrap auth"><div class="art">${window.dish(dish)}</div><div><h1>${title}</h1><p class="lead">${lead}</p>${form}<p class="err" role="alert"></p><button class="btn go wide">${button}</button></form><p class="swap">${other}</p></div></div></section>`;
let shopKind = 'basil';
const picker = (selected) => {
  const groups = [...new Set(S.CATALOG.map((c) => c.group))];
  return `<fieldset class="picker"><legend class="sr">เลือกรูป</legend><div class="tabs">${['ทั้งหมด', ...groups].map((g, i) => `<button type="button" data-group="${i ? g : ''}" aria-pressed="${!i}">${g}</button>`).join('')}</div>
    <div class="gallery">${S.CATALOG.map((c) => `<label data-in="${c.group}"><input type="radio" name="kind" value="${c.kind}" ${c.kind === selected ? 'checked' : ''}><span>${window.dish(c.kind)}<small>${c.name}</small></span></label>`).join('')}</div></fieldset>`;
};
const guest = {
  home: () => `<section class="band egg fill"><div class="wrap hero"><div><h1>${['สั่งก่อน', 'รับตามรอบ', 'กินทันเรียน'].map((t) => `<span class="keep">${t}</span>`).join(' ')}</h1>
      <p class="lead">จองอาหารในโรงอาหารล่วงหน้า ไม่ต้องยืนรอคิว รู้ก่อนสั่งว่าจะทันเข้าเรียนหรือไม่</p>
      <div class="doors"><a class="door" href="#join-student">${window.dish('friedrice')}<b>ฉันเป็นนักศึกษา</b><span>สมัครด้วยอีเมล @kmitl.ac.th</span></a>
      <a class="door" href="#join-shop">${window.dish('noodle')}<b>ฉันเป็นแม่ค้า พ่อค้า</b><span>สมัครด้วยอีเมลอะไรก็ได้ เปิดร้านได้เลย</span></a></div>
      <p class="swap">มีบัญชีแล้ว <a href="#login">เข้าสู่ระบบ</a></p></div>
      <div class="art">${window.dish('basil', 'ข้าวกะเพราไข่ดาว')}${CUTLERY}</div></div></section>`,
  'join-student': () => authPage('chicken', 'สมัครสำหรับนักศึกษา', 'สมัครเสร็จแล้วสั่งอาหารได้ทันที', `<form data-form="register" data-role="STUDENT">
      ${field('name', 'ชื่อที่ให้ร้านเรียก', 'maxlength="60" autocomplete="name"')}
      ${field('email', 'อีเมลสถาบัน', 'type="email" maxlength="120" autocomplete="email" placeholder="67010000@kmitl.ac.th" pattern="[^@\\s]+@[Kk][Mm][Ii][Tt][Ll]\\.[Aa][Cc]\\.[Tt][Hh]" title="ใช้อีเมล @kmitl.ac.th เท่านั้น"', 'ใช้ได้เฉพาะ @kmitl.ac.th')}
      ${PASSWORD('ตั้งรหัสผ่าน', 'new-password')}`, 'สมัครและเริ่มสั่งอาหาร', 'มีบัญชีแล้ว <a href="#login">เข้าสู่ระบบ</a> หรือ <a href="#join-shop">สมัครเป็นร้านค้า</a>'),
  'join-shop': () => authPage(shopKind, 'เปิดร้านบนอิ่มทัน', 'สมัครแล้วเพิ่มเมนู นักศึกษาจะเห็นร้านทันที', `<form data-form="register" data-role="SHOP">
      ${field('shopName', 'ชื่อร้าน', 'maxlength="60" autocomplete="organization"')}
      ${field('name', 'ชื่อเจ้าของร้าน', 'maxlength="60" autocomplete="name"')}
      ${field('email', 'อีเมล', 'type="email" maxlength="120" autocomplete="email"', 'ใช้อีเมลอะไรก็ได้')}
      ${PASSWORD('ตั้งรหัสผ่าน', 'new-password')}
      <label class="field"><span>รูปประจำร้าน</span><select name="kind">${S.CATALOG.map((c) => `<option value="${c.kind}" ${c.kind === shopKind ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>`, 'สมัครและเปิดร้าน', 'มีบัญชีแล้ว <a href="#login">เข้าสู่ระบบ</a> หรือ <a href="#join-student">สมัครเป็นนักศึกษา</a>'),
  login: () => authPage('padthai', 'เข้าสู่ระบบ', 'ใช้ได้ทั้งนักศึกษาและร้านค้า', `<form data-form="login">
      ${field('email', 'อีเมล', 'type="email" maxlength="120" autocomplete="username"')}
      ${field('password', 'รหัสผ่าน', 'type="password" autocomplete="current-password"')}`, 'เข้าสู่ระบบ', 'ยังไม่มีบัญชี <a href="#join-student">สมัครเป็นนักศึกษา</a> หรือ <a href="#join-shop">สมัครเป็นร้านค้า</a>'),
};

/* ---------- หน้านักศึกษา ---------- */
const student = {
  home() {
    const limit = deadline(), active = st.orders.filter((o) => ACTIVE.includes(o.status) && o.date >= st.clock.date).sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot)), past = st.orders.filter((o) => !active.includes(o));
    const shops = st.shops.map((s) => {
      const first = s.isOpen ? S.SLOTS.find((t) => canMake(s, t) && load(s, t) < s.capacity) : null;
      return { s, first, spare: first ? limit - S.minutes(first) : -Infinity };
    }).sort((a, b) => (a.first ? S.minutes(a.first) : 9999) - (b.first ? S.minutes(b.first) : 9999) || a.s.id - b.s.id);
    const ok = shops.filter((x) => x.first && x.spare >= 0).length, any = shops.some((x) => x.first), day = tomorrow() ? 'พรุ่งนี้' : 'วันนี้';
    const upcoming = S.SLOTS.filter((t) => S.minutes(t) > now()).slice(0, 8);
    const title = !st.shops.length ? 'ยังไม่มีร้านเปิดขาย' : !any ? 'ตอนนี้ไม่มีรอบรับเหลือ' : !pref.cls ? `${day}กินอะไรดี` : ok ? `${day}กินทันเรียน ${pref.cls} ได้ ${ok} ร้าน` : `ไม่มีร้านที่ทันเรียน ${pref.cls}`;
    const lead = !st.shops.length ? 'เมื่อมีร้านสมัครและเพิ่มเมนู ร้านจะขึ้นที่หน้านี้เอง' : tomorrow() ? 'รอบของวันนี้หมดแล้ว จองของพรุ่งนี้ไว้ก่อนได้เลย จ่ายเงินตอนรับ' : 'บอกเวลาเรียน แล้วเลือกรอบรับที่ยังมีที่ว่าง จ่ายเงินตอนรับ';
    return `<section class="band egg"><div class="wrap hero mine"><div><p class="hello">สวัสดี ${esc(st.me.name)} ตอนนี้ ${st.clock.time}</p><h1>${title}</h1><p class="lead">${lead}</p>
      <div class="ask"><fieldset><legend>เข้าเรียนกี่โมง</legend><div class="chips">${['', '12:30', '13:00', '13:30', '14:00'].map((c) => `<label><input type="radio" name="cls" id="cls${c.replace(':', '')}" value="${c}" ${pref.cls === c ? 'checked' : ''}><span>${c || 'ไม่รีบ'}</span></label>`).join('')}</div></fieldset>
      ${pref.cls ? `<fieldset><legend>ใช้เวลากิน</legend><div class="chips">${[10, 20, 30].map((m) => `<label><input type="radio" name="eat" id="eat${m}" value="${m}" ${pref.eat === m ? 'checked' : ''}><span>${m} นาที</span></label>`).join('')}</div></fieldset>` : ''}</div>
      ${pref.cls && limit > now() ? `<div class="plan"><span style="flex:2">รับไม่เกิน ${S.clock(limit)}<small>${day}</small></span><span style="flex:${pref.eat / 10}">กิน<small>${pref.eat} นาที</small></span><span style="flex:1">เดิน<small>${WALK} นาที</small></span><span style="flex:1.2">${pref.cls}<small>เข้าเรียน</small></span></div>` : ''}</div>
      <div class="art">${window.dish('basil', 'ข้าวกะเพราไข่ดาว')}${CUTLERY}</div></div></section>
    ${active.length ? `<section class="band tint"><div class="wrap"><h2>คิวของคุณ</h2><div class="tickets">${active.map((o) => { const at = ACTIVE.indexOf(o.status); return `<article class="ticket ${o.status === 'READY' ? 'ready' : ''}"><div><span>รับ ${dayName(o.date)}${o.slot}</span><span class="big">${esc(o.queue)}</span><span>${baht(o.total)}</span></div><div><h3>${esc(o.shopName)}</h3><p>${items(o)}</p><ol class="steps">${ACTIVE.map((k, i) => `<li class="${i <= at ? 'on' : ''}">${STATUS[k]}</li>`).join('')}</ol>${o.status === 'QUEUED' ? `<button class="link" type="button" id="cancel${o.id}" data-cancel="${o.id}">ยกเลิกออเดอร์</button>` : `<p class="soft">${o.status === 'READY' ? 'ไปรับที่หน้าร้านได้เลย' : 'ร้านเริ่มทำแล้ว ยกเลิกไม่ได้'}</p>`}</div></article>`; }).join('')}</div></div></section>` : ''}
    <section class="band"><div class="wrap">${shops.length ? `<h2>ร้านที่รับได้เร็วสุดอยู่บน</h2>` : ''}<div class="shops">${shops.map(({ s, first, spare }) => {
      const menu = st.menus.filter((m) => m.shopId === s.id && m.available);
      const line = !s.isOpen ? '<p class="late">หยุดรับออเดอร์ชั่วคราว</p>' : !menu.length ? '<p class="late">เมนูหมดแล้ว</p>' : !first ? '<p class="late">รอบที่เหลือเต็มแล้ว</p>' : `<p>รับได้เร็วสุด <b>${tomorrow() ? 'พรุ่งนี้ ' : ''}${first}</b></p>${pref.cls ? (spare >= 0 ? `<p class="fit">ทันเรียน${spare ? ` เหลือเวลาเผื่อ ${spare} นาที` : 'พอดี'}</p>` : `<p class="late">ไม่ทันเรียน ช้าไป ${-spare} นาที</p>`) : ''}`;
      return `<article class="shop ${s.isOpen ? '' : 'off'}">${window.dish(s.kind)}<div><h3>${esc(s.name)}</h3>${line}${menu.length ? `<p class="soft">${menu.length} เมนู เริ่มต้น ${baht(Math.min(...menu.map((m) => m.price)))}</p>` : ''}</div>${upcoming.length ? `<div class="spark" role="img" aria-label="ความแน่นของรอบถัดไป ${upcoming.map((t) => `${t} จอง ${load(s, t)} จาก ${s.capacity}`).join(', ')}">${upcoming.map((t, i) => { const p = Math.min(100, load(s, t) / s.capacity * 100); return `<div><i class="${p >= 100 ? 'full' : ''}"><b style="height:${p}%"></b></i><small>${i % 2 ? '&nbsp;' : t}</small></div>`; }).join('')}</div>` : '<span></span>'}<button class="btn go" type="button" id="order${s.id}" data-order="${s.id}" ${first && menu.length ? '' : 'disabled'}>เลือกเมนู</button></article>`; }).join('')}</div>
      ${past.length ? `<div class="section"><h2>ออเดอร์ก่อนหน้า</h2><ul class="list">${past.map((o) => `<li><b>${esc(o.queue)}</b> ${dayName(o.date)}${o.slot} ${esc(o.shopName)} ${items(o)} <span class="soft">${ACTIVE.includes(o.status) ? 'เลยวันรับแล้ว' : STATUS[o.status]}</span></li>`).join('')}</ul></div>` : ''}</div></section>`;
  },
};

/* ---------- หน้าร้านค้า ---------- */
const emptyMenu = () => `<section class="band"><div class="wrap start"><div class="trio">${['basil', 'padthai', 'thaitea'].map((k) => window.dish(k)).join('')}</div><h2>เพิ่มเมนูแรกของร้าน</h2><p>เลือกรูปจากคลัง ชื่อและราคาจะเติมให้เอง แก้ได้ตามใจ พอมีเมนูแล้วนักศึกษาจะเห็นร้านทันที</p><button class="btn go" type="button" data-addmenu>เพิ่มเมนู</button></div></section>`;
const shop = {
  home() {
    const s = st.shop, stamp = (o) => o.date + o.slot;
    const todo = st.orders.filter((o) => ['QUEUED', 'COOKING'].includes(o.status)), first = todo[0], count = {};
    for (const o of todo.filter((x) => stamp(x) === stamp(first))) for (const i of o.items) count[i.name] = (count[i.name] || 0) + i.qty;
    const today = st.orders.filter((o) => o.date === st.clock.date), clock = S.minutes(st.clock.time);
    const next = { QUEUED: ['COOKING', 'เริ่มทำ'], COOKING: ['READY', 'พร้อมรับ'], READY: ['DONE', 'รับแล้ว'] };
    const column = (k) => {
      const list = st.orders.filter((o) => o.status === k); let round = '';
      return `<div><h2>${STATUS[k]} <span>${list.length} คิว</span></h2>${list.length ? list.map((o) => {
        const head = stamp(o) !== round ? `<p class="round"><span>${dayName(o.date)}รอบ ${o.slot}</span><span class="soft">${total(list.filter((x) => stamp(x) === stamp(o)), 'dishes')} จาน</span></p>` : ''; round = stamp(o);
        const due = o.date === st.clock.date, late = due && k !== 'READY' && S.minutes(o.slot) <= clock;
        return `${head}<div class="job ${late ? 'hot' : ''}"><span class="big">${esc(o.queue)}</span><span>${items(o)}<br><span class="soft">${esc(o.student)} ${baht(o.total)}</span>${late ? '<br><span class="late">ถึงรอบแล้ว</span>' : ''}</span><button class="btn ${k === 'READY' ? '' : 'go'}" type="button" id="move${o.id}" data-move="${o.id}" data-to="${next[k][0]}">${next[k][1]}</button>${k === 'READY' && due && clock - S.minutes(o.slot) >= 25 ? `<button class="link" style="grid-column:2" type="button" data-move="${o.id}" data-to="NO_SHOW">ลูกค้าไม่มารับ</button>` : ''}</div>`;
      }).join('') : '<p class="empty">ไม่มีคิว</p>'}</div>`;
    };
    return `<section class="band egg"><div class="wrap"><div class="row between"><p class="hello">${esc(s.name)} ตอนนี้ ${st.clock.time}</p><span class="row"><button class="btn onegg" type="button" data-editshop>ตั้งค่าร้าน</button><button class="btn ${s.isOpen ? 'onegg' : 'go'}" type="button" data-openshop="${!s.isOpen}">${s.isOpen ? 'หยุดรับออเดอร์' : 'เปิดรับออเดอร์'}</button></span></div>
      <h1 style="margin-top:14px">${first ? `${dayName(first.date)}รอบ ${first.slot} ต้องทำอีก ${Object.values(count).reduce((a, b) => a + b, 0)} จาน` : 'ยังไม่มีจานที่ต้องทำ'}</h1>
      ${first ? `<div class="next">${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<span><b class="big">${q}</b>${esc(n)}</span>`).join('')}</div>` : '<p class="lead">เปิดหน้านี้ทิ้งไว้ พอมีออเดอร์ใหม่จะมีเสียงกระดิ่งเตือน</p>'}${s.isOpen ? '' : '<p class="lead">ร้านหยุดรับออเดอร์ใหม่อยู่ คิวเดิมยังต้องทำต่อ</p>'}</div></section>
    ${st.menus.length ? `<section class="band"><div class="wrap"><div class="board" tabindex="0" role="region" aria-label="กระดานคิว">${ACTIVE.map(column).join('')}</div></div></section>
    <section class="band tint"><div class="wrap kpi"><div><b class="big">${total(today.filter((o) => o.status !== 'CANCELLED'), 'dishes')}</b>จานที่จองวันนี้</div><div><b class="big">${baht(total(today.filter((o) => o.status === 'DONE'), 'total'))}</b>รับเงินแล้ววันนี้</div><div><b class="big">${today.filter((o) => o.status === 'NO_SHOW').length}</b>ออเดอร์ที่ไม่มารับ</div></div></section>` : emptyMenu()}`;
  },
  menu: () => (st.menus.length ? `<section class="band"><div class="wrap"><div class="row between"><h1>เมนูของร้าน</h1><button class="btn go" type="button" data-addmenu>เพิ่มเมนู</button></div>
      <ul class="cards">${st.menus.map((m) => `<li class="${m.available ? '' : 'off'}">${window.dish(m.kind)}<h3>${esc(m.name)}</h3><p>${baht(m.price)}${m.available ? '' : ' <span class="late">หมด</span>'}</p><div class="row"><button class="btn" type="button" id="menu${m.id}" data-menu="${m.id}" data-on="${!m.available}">${m.available ? 'แจ้งว่าหมด' : 'เปิดขาย'}</button><button class="link" type="button" id="edit${m.id}" data-editmenu="${m.id}">แก้ไข</button></div></li>`).join('')}</ul></div></section>` : emptyMenu()),
};

/* ---------- วาดหน้า ---------- */
const hash = () => location.hash.slice(1) || 'home';
function render() {
  const role = st.me?.role, pages = { ...(role === 'SHOP' ? shop : role ? student : guest), about: () => $('about').innerHTML }, page = Object.hasOwn(pages, hash()) ? hash() : 'home';
  const focus = main.contains(document.activeElement) && document.activeElement.id, board = main.querySelector('.board')?.scrollLeft;
  main.innerHTML = pages[page]();
  if (board) main.querySelector('.board')?.scrollTo(board, 0);
  if (focus) $(focus)?.focus({ preventScroll: true });
  const links = role === 'SHOP' ? [['home', 'คิววันนี้'], ['menu', 'เมนูของร้าน'], ['about', 'วิธีใช้']] : role ? [['home', 'สั่งอาหาร'], ['about', 'วิธีใช้']] : [['home', 'หน้าหลัก'], ['login', 'เข้าสู่ระบบ'], ['about', 'วิธีใช้']];
  $('nav').innerHTML = links.map(([h, t]) => `<a href="#${h}" ${h === page ? 'aria-current="page"' : ''}>${t}</a>`).join('');
  document.querySelector('[data-logout]').hidden = !role;
  const waiting = role === 'SHOP' ? st.orders.filter((o) => o.status === 'QUEUED').length : 0;
  document.title = (waiting ? `(${waiting}) ` : '') + 'อิ่มทัน';
}
function drawSound() { document.querySelectorAll('[data-sound]').forEach((b) => b.setAttribute('aria-pressed', Sound.on[b.dataset.sound])); }

/* ---------- แผงด้านข้าง ---------- */
let cart = null;
function show(title, body) {
  panel.innerHTML = `<div class="ph"><h2 id="panelTitle">${title}</h2><button class="btn" type="button" data-close>ปิด</button></div><div class="pb">${body}</div>`;
  if (!panel.open) { panel.showModal(); panel.scrollTop = 0; }
}
function drawOrder(error = '') {
  const s = by(st.shops, cart.shopId);
  if (!s) return panel.close();
  const limit = deadline(), menu = st.menus.filter((m) => m.shopId === s.id);
  for (const id of Object.keys(cart.qty)) if (!menu.some((m) => m.id === Number(id) && m.available)) delete cart.qty[id];
  const dishes = Object.values(cart.qty).reduce((a, b) => a + b, 0), sum = menu.reduce((t, m) => t + (cart.qty[m.id] || 0) * m.price, 0), need = Math.max(1, dishes);
  const slots = S.SLOTS.filter((t) => canMake(s, t)), fits = (t) => s.capacity - load(s, t) >= need;
  if (cart.slot && !(slots.includes(cart.slot) && fits(cart.slot))) cart.slot = null;
  if (!cart.slot) cart.slot = slots.find(fits) || null;
  const scroll = panel.scrollTop, focus = document.activeElement?.id;
  show(esc(s.name), `<ul class="menu">${menu.map((m) => { const q = cart.qty[m.id] || 0; return `<li>${window.dish(m.kind)}<span><b>${esc(m.name)}</b><br><span class="soft">${baht(m.price)}</span></span>${m.available ? `<span class="qty"><button type="button" id="less${m.id}" data-less="${m.id}" aria-label="ลด ${esc(m.name)}" ${q ? '' : 'disabled'}>-</button><output>${q}</output><button type="button" id="more${m.id}" data-more="${m.id}" aria-label="เพิ่ม ${esc(m.name)}" ${dishes >= 10 ? 'disabled' : ''}>+</button></span>` : '<span class="late">หมด</span>'}</li>`; }).join('')}</ul>
    <fieldset><legend><h3>รอบรับ${tomorrow() ? 'ของพรุ่งนี้' : ''}</h3></legend><p class="soft">${pref.cls ? `รับไม่เกิน ${S.clock(limit)} จึงทันเรียน ${pref.cls}` : 'เลือกเวลาที่สะดวก'}</p><div class="slots">${slots.map((t) => { const left = Math.max(0, s.capacity - load(s, t)), late = S.minutes(t) > limit; return `<label><input type="radio" name="slot" id="slot${t.replace(':', '')}" value="${t}" ${cart.slot === t ? 'checked' : ''} ${fits(t) ? '' : 'disabled'}><span>${t}<small>${!left ? 'เต็ม' : late ? 'ไม่ทันเรียน' : `เหลือ ${left}`}</small></span></label>`; }).join('')}</div></fieldset>
    <div class="pay"><p class="err" role="alert">${esc(error)}</p><div class="row between"><span class="sum">${baht(sum)}</span><button class="btn go" type="button" id="send" data-send ${dishes && cart.slot ? '' : 'disabled'}>${dishes ? `สั่ง ${dishes} จาน${cart.slot ? ` รับ ${cart.slot}` : ''}` : 'เลือกเมนูก่อน'}</button></div></div>`);
  panel.scrollTop = scroll;
  if (focus) $(focus)?.focus({ preventScroll: true });
}
const fieldsEnd = (button, extra = '') => `<div class="pay"><p class="err" role="alert"></p><div class="row between"><button class="btn go">${button}</button>${extra}</div></div></form>`;
function openMenu(m) {
  show(m ? 'แก้ไขเมนู' : 'เพิ่มเมนู', `<form class="stack" data-form="${m ? 'editMenu' : 'addMenu'}" ${m ? `data-id="${m.id}"` : ''}><h3>เลือกรูปที่ใกล้เคียง</h3>${picker(m?.kind)}
    ${field('name', 'ชื่อเมนู', `maxlength="60" autocomplete="off" value="${esc(m?.name)}"`)}
    ${field('price', 'ราคา (บาท)', `type="number" inputmode="numeric" min="1" max="1000" step="1" value="${m?.price ?? ''}"`)}
    ${fieldsEnd(m ? 'บันทึก' : 'เพิ่มเมนูนี้', m ? `<button class="btn stop" type="button" data-askdelete="${m.id}">ลบเมนู</button>` : '')}`);
}
function openShop() {
  const s = st.shop;
  show('ตั้งค่าร้าน', `<form class="stack" data-form="editShop">
    ${field('name', 'ชื่อร้าน', `maxlength="60" value="${esc(s.name)}"`)}
    ${field('capacity', 'ทำได้กี่จานใน 10 นาที', `type="number" inputmode="numeric" min="1" max="60" value="${s.capacity}"`, 'ระบบจะรับจองแต่ละรอบไม่เกินจำนวนนี้')}
    ${field('prep', 'ต้องรู้ล่วงหน้ากี่นาที', `type="number" inputmode="numeric" min="0" max="60" value="${s.prep}"`, 'รอบที่ใกล้กว่านี้จะสั่งไม่ได้')}
    <h3>รูปประจำร้าน</h3>${picker(s.kind)}${fieldsEnd('บันทึก')}`);
}

/* ---------- เหตุการณ์ ---------- */
let toastTimer, busy = false;
function toast(text) { $('toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4000); }
async function call(url, data, message, onError = toast, sound = 'add') {
  if (busy) return false;
  busy = true;
  try { await send(url, data); if (message) toast(typeof message === 'function' ? message() : message); Sound.play(sound); return true; } catch (e) { Sound.play('error'); onError(e.message); return false; } finally { busy = false; }
}
const act = (action, ...rest) => call('api/actions/' + action, ...rest);
const panelError = (m) => { const p = panel.querySelector('.err'); if (p) p.textContent = m; else toast(m); };
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target, { form: kind, role, id } = form.dataset, data = Object.fromEntries(new FormData(form)), error = (m) => { form.querySelector('.err').textContent = m; }, button = form.querySelector('.btn.go');
  if (button.disabled) return;
  error(''); button.disabled = true;
  /* คำสั่งก่อนหน้ายังไม่เสร็จให้รอ ไม่ทิ้งสิ่งที่กรอกไว้ */
  while (busy) await new Promise((r) => setTimeout(r, 50));
  if (kind === 'register' || kind === 'login') {
    if (await call('api/' + kind, { ...data, role }, () => (kind === 'login' ? `สวัสดี ${st.me.name}` : 'สมัครเรียบร้อย'), error, 'done')) {
      location.hash = st.me.role === 'SHOP' && !st.menus.length ? 'menu' : 'home'; render(); scrollTo(0, 0);
    }
  } else if (await act(kind, { ...data, menuId: id }, { addMenu: `เพิ่ม ${data.name} แล้ว`, editMenu: 'บันทึกเมนูแล้ว', editShop: 'บันทึกร้านแล้ว' }[kind], error, 'done')) panel.close();
  button.disabled = false;
});
document.addEventListener('click', async (e) => {
  if (e.target === panel) return panel.close();
  const el = e.target.closest('button'), d = el?.dataset;
  if (!el) return;
  if (d.sound) { Sound.toggle(d.sound); drawSound(); return Sound.play('tap'); }
  if ('close' in d) panel.close();
  else if ('logout' in d) { if (await call('api/logout', {}, 'ออกจากระบบแล้ว')) { location.hash = 'home'; render(); } }
  else if (d.order) { cart = { shopId: Number(d.order), qty: {}, slot: null }; Sound.play('tap'); drawOrder(); }
  else if (d.more) { cart.qty[d.more] = (cart.qty[d.more] || 0) + 1; Sound.play('add'); drawOrder(); }
  else if (d.less) { cart.qty[d.less] -= 1; Sound.play('tap'); drawOrder(); }
  else if ('send' in d) {
    const list = Object.entries(cart.qty).filter(([, q]) => q).map(([menuId, qty]) => ({ menuId: Number(menuId), qty }));
    el.disabled = true;
    if (await act('placeOrder', { shopId: cart.shopId, date: st.clock.day, slot: cart.slot, items: list }, () => `ได้คิว ${st.orders[0].queue} รับ ${dayName(st.orders[0].date)}${st.orders[0].slot}`, (m) => st.me && drawOrder(m), 'done')) { panel.close(); document.querySelector('.tickets')?.scrollIntoView({ block: 'center' }); }
  }
  else if (d.cancel) show('ยกเลิกออเดอร์', `<p>คิว <b>${esc(by(st.orders, Number(d.cancel)).queue)}</b> จะถูกยกเลิก และที่ว่างในรอบจะกลับไปให้คนอื่น</p><p class="err" role="alert"></p><button class="btn stop" type="button" data-sure="${d.cancel}">ยกเลิกออเดอร์นี้</button>`);
  else if (d.sure) { if (await act('cancelOrder', { orderId: Number(d.sure) }, 'ยกเลิกแล้ว', panelError)) panel.close(); }
  else if (d.move) act('moveOrder', { orderId: Number(d.move), to: d.to }, `คิว ${by(st.orders, Number(d.move)).queue}: ${STATUS[d.to]}`);
  else if (d.menu) act('setMenu', { menuId: Number(d.menu), available: d.on === 'true' }, d.on === 'true' ? 'เปิดขายแล้ว' : 'แจ้งว่าหมดแล้ว');
  else if (d.openshop) act('setOpen', { open: d.openshop === 'true' }, d.openshop === 'true' ? 'เปิดรับออเดอร์แล้ว' : 'หยุดรับออเดอร์แล้ว');
  else if ('addmenu' in d) { Sound.play('tap'); openMenu(); }
  else if (d.editmenu) { Sound.play('tap'); openMenu(by(st.menus, Number(d.editmenu))); }
  else if (d.askdelete) show('ลบเมนู', `<p>ลบ <b>${esc(by(st.menus, Number(d.askdelete))?.name)}</b> ออกจากร้าน ออเดอร์ที่สั่งไว้แล้วยังต้องทำต่อ</p><p class="err" role="alert"></p><button class="btn stop" type="button" data-delete="${d.askdelete}">ลบเมนูนี้</button>`);
  else if (d.delete) { if (await act('deleteMenu', { menuId: Number(d.delete) }, 'ลบแล้ว', panelError)) panel.close(); }
  else if ('editshop' in d) { Sound.play('tap'); openShop(); }
  else if ('group' in d) {
    const box = el.closest('.picker');
    box.querySelectorAll('[data-group]').forEach((b) => b.setAttribute('aria-pressed', b === el));
    box.querySelectorAll('[data-in]').forEach((l) => { l.hidden = !!d.group && l.dataset.in !== d.group; });
  }
});
document.addEventListener('change', (e) => {
  const t = e.target, form = t.closest('form')?.dataset.form;
  if (t.name === 'slot') { cart.slot = t.value; Sound.play('tap'); drawOrder(); }
  if (t.name === 'cls' || t.name === 'eat') { pref[t.name] = t.name === 'eat' ? Number(t.value) : t.value; memory.set(t.name === 'eat' ? 'imtan-eat' : 'imtan-class', t.value); Sound.play('tap'); render(); }
  if (t.name === 'kind' && t.tagName === 'SELECT') { shopKind = t.value; main.querySelector('.auth .art').innerHTML = window.dish(t.value); }
  /* เลือกรูปแล้วเติมชื่อกับราคาให้ เว้นแต่แม่ค้าพิมพ์เองไว้แล้ว */
  if (t.name === 'kind' && form === 'addMenu') {
    const c = S.CATALOG.find((x) => x.kind === t.value), f = t.form.elements;
    for (const key of ['name', 'price']) if (!f[key].value || f[key].dataset.auto === f[key].value) f[key].value = f[key].dataset.auto = String(c[key]);
    Sound.play('tap');
  }
});
addEventListener('hashchange', () => { if (panel.open) panel.close(); render(); scrollTo(0, 0); });

drawSound();
const sorry = (title, text) => { main.innerHTML = `<section class="band egg fill"><div class="wrap"><h1>${title}</h1><p class="lead">${text}</p></div></section>`; };
if (location.protocol === 'file:') sorry('เปิดด้วยไฟล์ start.bat', 'ดับเบิลคลิก start.bat ในโฟลเดอร์โปรเจ็ค แล้วหน้าเว็บจะเปิดขึ้นเอง ไฟล์นี้เปิดตรงๆ ไม่ได้เพราะต้องต่อกับฐานข้อมูล');
else send('api/state').then(render).catch((e) => sorry('เปิดข้อมูลไม่ได้', esc(e.message)));
}

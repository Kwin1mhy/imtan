/* เซิร์ฟเวอร์: ใช้เฉพาะของที่มากับ Node.js จึงไม่ต้อง npm install */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { RuleError } = require('../public/shared.js');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', (c) => { size += c.length; if (size <= 50000) parts.push(c); });
    req.on('error', reject);
    req.on('end', () => {
      if (size > 50000) return reject(new RuleError(413, 'ข้อมูลที่ส่งมาใหญ่เกินไป'));
      try { resolve(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch { reject(new RuleError(400, 'ข้อมูลที่ส่งมาไม่ถูกต้อง')); }
    });
  });
}
const cookie = (req) => /(?:^|;\s*)imtan=([\w-]+)/.exec(req.headers.cookie || '')?.[1];

/* ใส่รหัสผิดได้ 10 ครั้งต่ออีเมลใน 15 นาที กันการเดารหัส */
function limiter(max = 10, span = 15 * 60e3) {
  const seen = new Map();
  return {
    check(key) { const s = seen.get(key); if (s && s.until > Date.now() && s.n >= max) throw new RuleError(429, 'ใส่รหัสผิดหลายครั้งเกินไป รอ 15 นาทีแล้วลองใหม่'); },
    miss(key) {
      for (const [k, s] of seen) if (s.until <= Date.now()) seen.delete(k);
      const s = seen.get(key) || { n: 0, until: Date.now() + span }; s.n++; seen.set(key, s);
    },
    clear: (key) => seen.delete(key),
  };
}

function create(store) {
  const tries = limiter();
  async function api(req, res, url) {
    const send = (status, data, headers = {}) => { res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(data)); };
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    const signIn = (token) => send(200, store.state(store.user(token)), { 'Set-Cookie': `imtan=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${secure}` });
    try {
      const token = cookie(req);
      if (req.method === 'GET' && url === '/api/state') return send(200, store.state(store.user(token)));
      if (req.method !== 'POST') return send(404, { message: 'ไม่พบ API นี้' });
      /* บังคับให้มี header เฉพาะ เว็บอื่นจึงสั่งแก้ข้อมูลผ่านเบราว์เซอร์ของผู้ใช้ไม่ได้ */
      if (req.headers['x-client'] !== 'imtan') return send(403, { message: 'คำขอไม่ถูกต้อง' });
      const input = await body(req);
      if (url === '/api/register') return signIn(await store.register(input));
      if (url === '/api/login') {
        const key = String(input?.email ?? '').trim().toLowerCase().slice(0, 120);
        tries.check(key);
        /* นับก่อนตรวจ คำขอที่ยิงมาพร้อมกันจึงเลี่ยงไม่ได้ */
        tries.miss(key);
        const fresh = await store.login(input);
        tries.clear(key);
        return signIn(fresh);
      }
      if (url === '/api/logout') { if (token) store.logout(token); return send(200, { me: null }, { 'Set-Cookie': 'imtan=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' }); }
      const name = /^\/api\/actions\/(\w+)$/.exec(url)?.[1];
      if (!name) return send(404, { message: 'ไม่พบ API นี้' });
      const me = store.user(token);
      if (!me) return send(401, { message: 'เข้าสู่ระบบก่อน' });
      store.act(me, name, input);
      send(200, store.state(me));
    } catch (e) {
      if (e instanceof RuleError) return send(e.code, { message: e.message });
      console.error(e);
      send(500, { message: 'ระบบขัดข้อง ข้อมูลยังไม่ถูกบันทึก ลองใหม่อีกครั้ง' });
    }
  }
  return http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url.startsWith('/api/')) return api(req, res, url);
    /* มีไฟล์ชั้นเดียว รับเฉพาะชื่อไฟล์ธรรมดา */
    const file = url === '/' ? 'index.html' : url.slice(1), type = /^[\w-]+\.\w+$/.test(file) && TYPES[path.extname(file)];
    fs.readFile(path.join(PUBLIC, type ? file : 'index.html'), (err, data) => {
      if (err || !type) { res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('ไม่พบหน้านี้'); }
      res.writeHead(200, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` }); res.end(req.method === 'HEAD' ? undefined : data);
    });
  });
}

async function main() {
  const env = path.join(__dirname, '..', '.env');
  if (fs.existsSync(env)) process.loadEnvFile(env);
  const store = await require('./store.js').open(process.env.DB_FILE || path.join(__dirname, '..', 'data', 'imtan.db'), { sample: process.env.SAMPLE !== '0' });
  if (process.argv.includes('--remove-sample')) { console.log(`ลบร้านตัวอย่างแล้ว ${store.removeSample()} ร้าน`); return store.close(); }
  const show = (port) => {
    const url = `http://localhost:${port}`;
    console.log(`\n  อิ่มทันเปิดแล้วที่ ${url}\n  ปิดหน้าต่างนี้เมื่อต้องการหยุดระบบ ข้อมูลถูกบันทึกไว้แล้ว\n`);
    if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' });
  };
  const server = create(store), first = Number(process.env.PORT || 3000);
  let port = first;
  server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    /* ถ้าอิ่มทันเปิดค้างอยู่แล้วให้เปิดหน้าเดิม ถ้าเป็นโปรแกรมอื่นให้ขยับไปพอร์ตถัดไป */
    const same = await fetch(`http://localhost:${port}/api/state`, { signal: AbortSignal.timeout(2000) }).then((r) => r.json()).then((d) => 'me' in d).catch(() => false);
    if (same) { show(port); return store.close(); }
    if (++port > first + 20) throw e;
    server.listen(port, process.env.HOST || '127.0.0.1');
  });
  server.on('listening', () => show(port));
  server.listen(port, process.env.HOST || '127.0.0.1');
}
if (require.main === module) main().catch((e) => { console.error('เปิดระบบไม่สำเร็จ:', e.message); process.exitCode = 1; });
module.exports = { create };

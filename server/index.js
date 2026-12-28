const path = require('node:path');
const express = require('express');
const db = require('./db.js');
const { RuleError } = require('../public/shared.js');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'",
  });
  next();
});
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(express.json({ limit: '50kb' }));

const handle = (fn) => async (req, res) => {
  try { await fn(req); res.json(await db.state()); } catch (e) {
    if (e instanceof RuleError) return res.status(422).json({ code: e.code, message: e.message });
    console.error(e);
    res.status(503).json({ message: 'ติดต่อฐานข้อมูลไม่ได้ ตรวจว่า SQL Server เปิดอยู่และค่าใน .env ถูกต้อง' });
  }
};
/* บังคับให้มี header เฉพาะ เว็บอื่นจึงสั่งแก้ข้อมูลผ่านเบราว์เซอร์ของผู้ใช้ไม่ได้ */
app.use('/api', (req, res, next) => (req.method === 'GET' || req.get('X-Client') === 'imtan' ? next() : res.status(403).json({ message: 'คำขอไม่ถูกต้อง' })));
app.get('/api/state', handle(async () => {}));
/* X-Role และ X-Actor เป็นการเลือกมุมมองสำหรับสาธิต ไม่ใช่การยืนยันตัวตน */
app.post('/api/actions/:name', handle((req) => db.run(req.get('X-Role'), req.get('X-Actor'), req.params.name, req.body)));
app.post('/api/reset', handle(() => db.loadSample()));
app.use('/api', (req, res) => res.status(404).json({ message: 'ไม่พบ API นี้' }));
app.use((err, req, res, next) => res.status(err.status || 500).json({ message: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' }));

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  // เปิดรับเฉพาะเครื่องตัวเอง เพราะยังไม่มีระบบเข้าสู่ระบบ
  app.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`เปิดที่ http://localhost:${port}`));
}
module.exports = app;

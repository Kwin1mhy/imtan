const db = require('./db.js');

/* --if-missing: ข้ามเมื่อมีฐานข้อมูลอยู่แล้ว (ใช้ใน Docker เพื่อไม่ให้ล้างข้อมูลทุกครั้งที่เปิด) */
async function main() {
  const wait = process.argv.includes('--if-missing') ? 30 : 1;
  for (let i = 1; ; i++) {
    try {
      if (process.argv.includes('--if-missing') && await db.isReady().catch(() => false)) return console.log('มีฐานข้อมูลอยู่แล้ว ข้ามการสร้าง');
      await db.setup();
      return console.log(`สร้างฐานข้อมูล ${db.DB_NAME} พร้อมข้อมูลตัวอย่างเรียบร้อย`);
    } catch (e) {
      if (i >= wait) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
main().catch((e) => { console.error('สร้างฐานข้อมูลไม่สำเร็จ:', e.message); process.exitCode = 1; }).finally(() => db.close());

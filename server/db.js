const fs = require('node:fs');
const path = require('node:path');
const sql = require('mssql');
const Shared = require('../public/shared.js');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const DB_NAME = process.env.DB_NAME || 'ImTan';
if (!/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(DB_NAME)) throw new Error('DB_NAME ใช้ได้เฉพาะ A-Z, 0-9 และ _');

const config = (database) => ({
  server: process.env.DB_SERVER || 'localhost',
  port: Number(process.env.DB_PORT || 1433),
  user: process.env.DB_USER || 'sa',
  password: process.env.DB_PASSWORD || '',
  database,
  // เครื่องพัฒนาใช้ใบรับรองที่เซ็นเอง ถ้าขึ้นระบบจริงให้ตั้ง DB_TRUST_CERT=false
  options: { encrypt: true, trustServerCertificate: process.env.DB_TRUST_CERT !== 'false' },
  connectionTimeout: 8000,
});

let pool;
async function connect() {
  if (!pool) {
    const p = new sql.ConnectionPool(config(DB_NAME));
    pool = p.connect().catch((e) => { pool = null; throw e; });
  }
  return pool;
}
async function close() { if (pool) (await pool).close(); pool = null; }

const big = sql.NVarChar(sql.MAX);
const PROCS = {
  placeOrder: ['usp_PlaceOrder', { shopId: sql.Int, slot: sql.VarChar(5), items: big }],
  cancelOrder: ['usp_CancelOrder', { orderId: sql.Int }],
  moveOrder: ['usp_MoveOrder', { orderId: sql.Int, to: sql.VarChar(10) }],
  setMenu: ['usp_SetMenu', { menuId: sql.Int, available: sql.Bit }],
  setOpen: ['usp_SetOpen', { open: sql.Bit }],
  setCapacity: ['usp_SetCapacity', { shopId: sql.Int, capacity: sql.Int }],
  setClock: ['usp_SetClock', { time: sql.VarChar(5) }],
};

async function run(role, actorId, action, input) {
  const values = Shared.clean(role, actorId, action, input);
  const [proc, params] = PROCS[action];
  const request = (await connect()).request().input('ActorId', sql.Int, values.actorId);
  for (const [key, type] of Object.entries(params)) {
    request.input(key[0].toUpperCase() + key.slice(1), type, Array.isArray(values[key]) ? JSON.stringify(values[key]) : values[key]);
  }
  try {
    await request.execute('dbo.' + proc);
  } catch (e) {
    if (e.number >= 50000 && e.number < 50100) throw new Shared.RuleError(e.number, e.message);
    throw e;
  }
}

async function state() {
  const { recordsets } = await (await connect()).request().execute('dbo.usp_GetState');
  const [clock, students, shops, menus, orders, items, events] = recordsets;
  return { clock: clock[0], students, shops, menus, orders, items, events };
}

async function loadSample() {
  await (await connect()).request().input('Json', big, JSON.stringify(Shared.sample())).execute('dbo.usp_LoadSample');
}

/* สร้างฐานข้อมูลและรันสคริปต์ใน db/ ทีละชุดคำสั่ง (คั่นด้วย GO) */
async function setup() {
  const master = await new sql.ConnectionPool(config('master')).connect();
  try { await master.request().batch(`IF DB_ID('${DB_NAME}') IS NULL CREATE DATABASE [${DB_NAME}] COLLATE Thai_100_CI_AS;`); } finally { await master.close(); }
  const p = await connect();
  for (const file of ['01_schema.sql', '02_views.sql', '03_procedures.sql']) {
    const script = fs.readFileSync(path.join(__dirname, '..', 'db', file), 'utf8');
    for (const batch of script.split(/^\s*GO\s*$/mi)) if (batch.trim()) await p.request().batch(batch);
  }
  await loadSample();
}

async function isReady() {
  const r = await (await connect()).request().query("SELECT OBJECT_ID('dbo.usp_LoadSample') AS ok");
  return r.recordset[0].ok !== null;
}

module.exports = { run, state, loadSample, setup, isReady, connect, close, DB_NAME, sql };

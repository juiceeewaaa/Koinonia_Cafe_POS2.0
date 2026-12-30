require('dotenv').config();
const path = require('path');
const express = require('express');
const { MongoClient } = require('mongodb');
const { migrateCost, MIG } = require('./migrate');
const { moveSnackRecipes, recipeFor } = require('./snacks');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let col;
async function initDb() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME);
  col = db.collection('state');
  await col.createIndex({ key: 1 }, { unique: true });
  console.log('Mongo connected to', process.env.DB_NAME);
  const c0 = await col.findOne({ key: 'cost' });   // one-time ingredient price/pack-size update
  if (c0 && c0.data && c0.data.ing && c0.data.mig !== MIG) {
    await col.updateOne({ key: 'cost' }, { $set: { data: migrateCost(c0.data), updatedAt: new Date() } });
    console.log('Applied ingredient update', MIG);
  }
  require('./orders')(app, db, queueApply);
  genericRoutes();   // after orders.js, so its PUT /api/pos wins
  queueApply();
}

const KEYS = new Set(['pos', 'cost', 'rg']);   // rg = custom recipes added on the Recipes tab
const keyGuard = (req, res, next) =>
  KEYS.has(req.params.key) ? next() : res.status(404).json({ error: 'unknown key' });


/* ================= INVENTORY (server-side deduction) =================
   Stored in the same "state" collection as { key:'inv', data:{ on:{ingId:qty}, applied:{orderTs:'s'|'v'}, log:[] } }
   Reads recipes from the 'cost' doc (C.rec["m1|16oz"].lines = [{i,q}]) and sales from the 'pos' doc. */
const SHOT_G = +(process.env.SHOT_G || 18);   // grams of espresso beans per extra shot
const dayKey = () => new Date(Date.now() + 288e5).toISOString().slice(0, 10);
const incFor = (i, d, reason) => { const o = { ['data.on.' + i]: +d }; if (/^waste/.test(reason || '') && d < 0) o['data.wasteDay.' + dayKey() + '.' + i] = -d; return o; };
let applyChain = Promise.resolve();
const queueApply = () => (applyChain = applyChain.then(applySales).catch(e => console.error('applySales', e)));

async function applySales() {
  const [posD, costD, invD] = await Promise.all(['pos', 'cost', 'inv'].map(k => col.findOne({ key: k })));
  const pos = posD && posD.data, cost = costD && costD.data;
  if (!pos || !cost) return;
  const applied = (invD && invD.data && invD.data.applied) || {};
  const espresso = (cost.ing || []).find(x => /espresso/i.test(x.n));
  const inc = {}, set = {}, log = [];
  moveSnackRecipes(pos.menu, cost.rec);
  for (const o of pos.orders || []) {
    const id = String(o.ts), was = applied[id], want = o.v ? 'v' : 's';
    if (was === want) continue;
    if (!was && want === 'v') { set['data.applied.' + id] = 'v'; continue; }   // voided before it was ever deducted
    const sg = want === 's' ? 1 : -1, day = new Date(o.ts + 288e5).toISOString().slice(0, 10);   // +8h = Philippine date
    const use = (i, q) => { inc['data.on.' + i] = (inc['data.on.' + i] || 0) - sg * q; inc['data.useDay.' + day + '.' + i] = (inc['data.useDay.' + day + '.' + i] || 0) + sg * q; };
    for (const it of o.items || []) {
      for (const a of it.ao || []) if (a && a.i && +a.q > 0) use(a.i, +a.q * it.q);   // add-ons use stock even when the drink has no recipe
      const r = it.id && recipeFor(pos.menu, cost.rec, it);
      if (!r) continue;                                                        // no recipe yet: skip
      for (const l of r.lines) use(l.i, (+l.q || 0) * it.q);
      if (it.x && espresso) use(espresso.id, SHOT_G * it.q);
    }
    set['data.applied.' + id] = want;
    log.push({ t: Date.now(), type: want === 's' ? 'sale' : 'void', ref: '#' + o.no });
  }
  if (!Object.keys(set).length) return;
  const upd = { $set: { ...set, updatedAt: new Date() } };
  if (Object.keys(inc).length) upd.$inc = inc;
  if (log.length) upd.$push = { 'data.log': { $each: log, $slice: -500 } };
  await col.updateOne({ key: 'inv' }, upd, { upsert: true });
}

app.get('/api/health', (req, res) => res.json({ ok: true, at: new Date() }));

app.get('/api/inv', async (req, res) => {
  try {
    const d = await col.findOne({ key: 'inv' });
    const x = (d && d.data) || {};
    const { applied, log, ...rest } = x;   // 'applied' stays private
    res.json({ on: {}, ...rest, log: (log || []).slice(-100).reverse() });
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

// body: { i:ingredientId, delta:+/-number, reason:'received'|'waste:spill'|..., by:'name' }
app.post('/api/inv/adjust', async (req, res) => {
  try {
    const { i, delta, reason, by } = req.body || {};
    if (!i || !/^[\w-]+$/.test(i) || !Number.isFinite(+delta)) return res.status(400).json({ error: 'bad input' });
    await col.updateOne({ key: 'inv' }, {
      $inc: incFor(i, +delta, reason),
      $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i, delta: +delta, reason: String(reason || ''), by: String(by || '') }], $slice: -500 } }
    }, { upsert: true });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

// body: { i, qty, by }  -> physical count: sets on-hand and logs the variance
app.post('/api/inv/count', async (req, res) => {
  try {
    const { i, qty, by } = req.body || {};
    if (!i || !/^[\w-]+$/.test(i) || !Number.isFinite(+qty)) return res.status(400).json({ error: 'bad input' });
    const d = await col.findOne({ key: 'inv' });
    const before = +(((d && d.data && d.data.on) || {})[i] || 0);
    await col.updateOne({ key: 'inv' }, {
      $set: { ['data.on.' + i]: +qty },
      $inc: { ['data.varDay.' + dayKey() + '.' + i]: +qty - before },
      $push: { 'data.log': { $each: [{ t: Date.now(), type: 'count', i, delta: +qty - before, reason: 'count', by: String(by || '') }], $slice: -500 } }
    }, { upsert: true });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

// Receive stock: { i, qty, price(total paid, optional), exp('YYYY-MM-DD', optional), by }
app.post('/api/inv/receive', async (req, res) => {
  try {
    const { i, qty, price, exp, by } = req.body || {};
    if (!i || !/^[\w-]+$/.test(i) || !(+qty > 0)) return res.status(400).json({ error: 'bad input' });
    const set = {};
    if (+price > 0) set['data.prices.' + i] = { unit: +price / +qty, t: Date.now() };
    if (exp && /^\d{4}-\d\d-\d\d$/.test(exp)) set['data.exp.' + i] = exp;
    const u = { $inc: { ['data.on.' + i]: +qty }, $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i, delta: +qty, reason: 'received' + (+price > 0 ? ' P' + price : ''), by: String(by || '') }], $slice: -500 } } };
    if (Object.keys(set).length) u.$set = set;
    await col.updateOne({ key: 'inv' }, u, { upsert: true });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

// Order-up-to levels: { i, target, reorder }
app.post('/api/inv/meta', async (req, res) => {
  try {
    const { i, target, reorder } = req.body || {};
    if (!i || !/^[\w-]+$/.test(i) || !(+target >= 0) || !(+reorder >= 0)) return res.status(400).json({ error: 'bad input' });
    await col.updateOne({ key: 'inv' }, { $set: { ['data.meta.' + i]: { target: +target, reorder: +reorder } } }, { upsert: true });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

// Manual "Sold out": { id:'m12', on:true|false }
app.post('/api/inv/soldout', async (req, res) => {
  try {
    const { id, on } = req.body || {};
    if (!id || !/^[\w-]+$/.test(id)) return res.status(400).json({ error: 'bad input' });
    await col.updateOne({ key: 'inv' }, on ? { $set: { ['data.soldOut.' + id]: true } } : { $unset: { ['data.soldOut.' + id]: '' } }, { upsert: true });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});


/* ================= INGREDIENT CRUD (Stock tab) =================
   Ingredients live in the 'cost' doc as data.ing = [{id,n,u,pr(pack price),pk(pack size)}] */
const ingOk = b => {
  const n = String(b.n || '').trim().slice(0, 60), u = String(b.u || '');
  return n && ['g', 'ml', 'pc'].includes(u) && +b.pk > 0 && +b.pr >= 0 ? { n, u, pk: +b.pk, pr: +b.pr } : null;
};
// Create: { n, u:'g'|'ml'|'pc', pk, pr, qty(optional starting stock), by }
app.post('/api/ing', async (req, res) => {
  try {
    const v = ingOk(req.body || {});
    if (!v) return res.status(400).json({ error: 'bad input' });
    const d = await col.findOne({ key: 'cost' });
    const list = (d && d.data && d.data.ing) || [];
    if (list.some(x => String(x.n).trim().toLowerCase() === v.n.toLowerCase())) return res.status(409).json({ error: 'exists' });
    const id = 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    await col.updateOne({ key: 'cost' }, { $push: { 'data.ing': { id, ...v } }, $set: { updatedAt: new Date() } });
    const qty = +req.body.qty;
    if (qty > 0) await col.updateOne({ key: 'inv' }, {
      $inc: { ['data.on.' + id]: qty },
      $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i: id, delta: qty, reason: 'new ingredient', by: String(req.body.by || '') }], $slice: -500 } }
    }, { upsert: true });
    res.status(201).json({ id });
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});
// Update: { i, n, u, pk, pr }
app.post('/api/ing/update', async (req, res) => {
  try {
    const i = (req.body || {}).i, v = ingOk(req.body || {});
    if (!i || !/^[\w-]+$/.test(i) || !v) return res.status(400).json({ error: 'bad input' });
    const d = await col.findOne({ key: 'cost' });
    const list = (d && d.data && d.data.ing) || [];
    if (list.some(x => x.id !== i && String(x.n).trim().toLowerCase() === v.n.toLowerCase())) return res.status(409).json({ error: 'exists' });
    const r = await col.updateOne({ key: 'cost', 'data.ing.id': i }, { $set: { 'data.ing.$.n': v.n, 'data.ing.$.u': v.u, 'data.ing.$.pk': v.pk, 'data.ing.$.pr': v.pr, updatedAt: new Date() } });
    res.sendStatus(r.matchedCount ? 204 : 404);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});
// Import (from xlsx, parsed in the browser): { items:[{ n, u, pk, pr, qty? }] }  -> adds new, updates existing by name
app.post('/api/ing/import', async (req, res) => {
  try {
    const items = Array.isArray((req.body || {}).items) ? req.body.items.slice(0, 500) : [];
    const d = await col.findOne({ key: 'cost' });
    if (!d || !d.data || !Array.isArray(d.data.ing)) return res.status(409).json({ error: 'no cost data' });
    const ing = d.data.ing, nm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    let added = 0, updated = 0; const on = {};
    for (const it of items) {
      const v = ingOk(it); if (!v) continue;
      let x = ing.find(y => nm(y.n) === nm(v.n));
      if (x) { x.u = v.u; x.pk = v.pk; if (v.pr > 0) x.pr = v.pr; updated++; }
      else { x = { id: 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) + added, ...v }; ing.push(x); added++; }
      if (it.qty !== null && it.qty !== undefined && it.qty !== '' && +it.qty >= 0) on[x.id] = +it.qty;
    }
    await col.updateOne({ key: 'cost' }, { $set: { 'data.ing': ing, updatedAt: new Date() } });
    const ids = Object.keys(on);
    if (ids.length) {
      const set = {}; ids.forEach(k => set['data.on.' + k] = on[k]);
      await col.updateOne({ key: 'inv' }, { $set: set, $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i: '', delta: 0, reason: 'import: set on-hand for ' + ids.length + ' items', by: '' }], $slice: -500 } } }, { upsert: true });
    }
    res.json({ added, updated });
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});
// Delete all ingredients and their stock levels, reorder levels, expiry dates and last prices (usage history is kept)
app.post('/api/ing/delete-all', async (req, res) => {
  try {
    await col.updateOne({ key: 'cost' }, { $set: { 'data.ing': [], updatedAt: new Date() } });
    await col.updateOne({ key: 'inv' }, {
      $unset: { 'data.on': '', 'data.meta': '', 'data.exp': '', 'data.prices': '' },
      $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i: '', delta: 0, reason: 'all ingredients deleted', by: String((req.body || {}).by || '') }], $slice: -500 } }
    });
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});
// Delete: { i }  (also clears its stock level, reorder levels, expiry and last price)
app.post('/api/ing/delete', async (req, res) => {
  try {
    const i = (req.body || {}).i;
    if (!i || !/^[\w-]+$/.test(i)) return res.status(400).json({ error: 'bad input' });
    const r = await col.updateOne({ key: 'cost' }, { $pull: { 'data.ing': { id: i } }, $set: { updatedAt: new Date() } });
    await col.updateOne({ key: 'inv' }, {
      $unset: { ['data.on.' + i]: '', ['data.meta.' + i]: '', ['data.exp.' + i]: '', ['data.prices.' + i]: '' },
      $push: { 'data.log': { $each: [{ t: Date.now(), type: 'adjust', i, delta: 0, reason: 'ingredient deleted', by: String((req.body || {}).by || '') }], $slice: -500 } }
    });
    res.sendStatus(r.matchedCount ? 204 : 404);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

function genericRoutes() {
app.get('/api/:key', keyGuard, async (req, res) => {
  try {
    const doc = await col.findOne({ key: req.params.key });
    if (doc && req.params.key === 'cost' && doc.data) {   // snack recipes follow the snack to its single price
      const p = await col.findOne({ key: 'pos' });
      moveSnackRecipes(p && p.data && p.data.menu, doc.data.rec);
    }
    res.type('application/json').send(doc ? JSON.stringify(doc.data) : 'null');
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db error' });
  }
});

app.put('/api/:key', keyGuard, async (req, res) => {
  try {
    if (req.body === undefined) return res.status(400).json({ error: 'no body' });
    let body = req.body;
    if (req.params.key === 'cost' && body && Array.isArray(body.ing) && body.mig !== MIG) body = migrateCost(body);   // stale browsers can't undo the update
    await col.updateOne(
      { key: req.params.key },
      { $set: { key: req.params.key, data: body, updatedAt: new Date() } },
      { upsert: true }
    );
    res.sendStatus(204);
    if (req.params.key === 'pos') queueApply();   // deduct stock for new/voided sales
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db error' });
  }
});
}

initDb()
  .then(() => app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`)))
  .catch(err => { console.error('DB init failed:', err); process.exit(1); });

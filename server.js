require('dotenv').config();
const path = require('path');
const express = require('express');
const { MongoClient } = require('mongodb');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let col, orders;
async function initDb() {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.DB_NAME);
  col = db.collection('state');
  orders = db.collection('orders');
  await col.createIndex({ key: 1 }, { unique: true });
  await orders.createIndex({ orderId: 1 }, { unique: true });
  await orders.createIndex({ at: 1 });
  console.log('Mongo connected to', process.env.DB_NAME);
}

app.get('/api/health', (req, res) => res.json({ ok: true, at: new Date() }));

app.get('/api/stock', async (req, res) => {
  try {
    const costDoc = await col.findOne({ key: 'cost' });
    const data = costDoc && costDoc.data;
    if (!data || !Array.isArray(data.ing)) {
      return res.json({ on: {}, usage14: {}, drinks14: {}, unmapped: [], startedAt: null, noCostDoc: true });
    }
    const recipes = data.rec || {};
    const stk = data.stk || {};
    const startedAt = stk.startedAt ? new Date(stk.startedAt) : null;
    const cutoff = new Date(Date.now() - 14 * 86400000);

    const on = {}, usage14 = {}, drinks14 = {}, unmapped = [];
    const all = [];

    for (const ev of stk.events || []) all.push({ ...ev, at: new Date(ev.at || 0) });

    const q = { voided: { $ne: true } };
    if (startedAt) q.at = { $gte: startedAt };
    for await (const o of orders.find(q)) {
      for (const line of o.lines || []) {
        all.push({ t: 'sale', at: o.at, orderId: o.orderId, line });
      }
    }
    all.sort((a, b) => a.at - b.at);

    for (const ev of all) {
      if (ev.t === 'count') {
        on[ev.ing] = +ev.qty || 0;
      } else if (ev.t === 'restock' || ev.t === 'adjust') {
        on[ev.ing] = (on[ev.ing] || 0) + (+ev.qty || 0);
      } else if (ev.t === 'sale') {
        const line = ev.line;
        const r = recipes[line.id + '|' + line.size];
        const qty = +line.qty || 0;
        if (!r || !Array.isArray(r.lines) || !r.lines.length) {
          unmapped.push({ id: line.id, size: line.size, qty, at: ev.at, orderId: ev.orderId, n: line.n });
          continue;
        }
        for (const l of r.lines) {
          const used = qty * (+l.q || 0);
          on[l.i] = (on[l.i] || 0) - used;
          if (ev.at >= cutoff) usage14[l.i] = (usage14[l.i] || 0) + used;
        }
        if (ev.at >= cutoff) {
          const k = line.id + '|' + line.size;
          drinks14[k] = (drinks14[k] || 0) + qty;
        }
      }
    }

    res.json({ on, usage14, drinks14, unmapped: unmapped.slice(-50), startedAt });
  } catch (e) {
    console.error('stock', e);
    res.status(500).json({ error: 'db error' });
  }
});

app.post('/api/sales', async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.orderId || !Array.isArray(b.lines) || !b.lines.length) {
      return res.status(400).json({ error: 'orderId and lines required' });
    }
    const at = b.at ? new Date(b.at) : new Date();
    const lines = b.lines
      .map(l => ({ id: String(l.id || ''), size: String(l.size || ''), qty: +l.qty || 0, n: l.n ? String(l.n) : '' }))
      .filter(l => l.id && l.size && l.qty > 0);
    if (!lines.length) return res.status(400).json({ error: 'no valid lines' });

    try {
      await orders.insertOne({ orderId: String(b.orderId), at, lines, voided: false, receivedAt: new Date() });
    } catch (e) {
      if (e.code === 11000) return res.json({ ok: true, duplicate: true });
      throw e;
    }
    res.status(204).end();
  } catch (e) {
    console.error('sales', e);
    res.status(500).json({ error: 'db error' });
  }
});

app.patch('/api/sales/void', async (req, res) => {
  try {
    const { orderId } = req.body || {};
    if (!orderId) return res.status(400).json({ error: 'orderId required' });
    const r = await orders.updateOne({ orderId: String(orderId) }, { $set: { voided: true, voidedAt: new Date() } });
    if (!r.matchedCount) return res.status(404).json({ error: 'not found' });
    res.status(204).end();
  } catch (e) {
    console.error('void', e);
    res.status(500).json({ error: 'db error' });
  }
});

// ---- generic KV (unchanged) ----
const KEYS = new Set(['pos', 'cost']);
const keyGuard = (req, res, next) =>
  KEYS.has(req.params.key) ? next() : res.status(404).json({ error: 'unknown key' });

app.get('/api/:key', keyGuard, async (req, res) => {
  try {
    const doc = await col.findOne({ key: req.params.key });
    res.type('application/json').send(doc ? JSON.stringify(doc.data) : 'null');
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

app.put('/api/:key', keyGuard, async (req, res) => {
  try {
    if (req.body === undefined) return res.status(400).json({ error: 'no body' });
    await col.updateOne(
      { key: req.params.key },
      { $set: { key: req.params.key, data: req.body, updatedAt: new Date() } },
      { upsert: true }
    );
    res.sendStatus(204);
  } catch (e) { console.error(e); res.status(500).json({ error: 'db error' }); }
});

initDb()
  .then(() => app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`)))
  .catch(err => { console.error('DB init failed:', err); process.exit(1); });

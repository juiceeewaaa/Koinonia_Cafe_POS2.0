require('dotenv').config();
const path = require('path');
const express = require('express');
const { MongoClient } = require('mongodb');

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
}

const KEYS = new Set(['pos', 'cost']);
const keyGuard = (req, res, next) =>
  KEYS.has(req.params.key) ? next() : res.status(404).json({ error: 'unknown key' });

app.get('/api/:key', keyGuard, async (req, res) => {
  try {
    const doc = await col.findOne({ key: req.params.key });
    res.type('application/json').send(doc ? JSON.stringify(doc.data) : 'null');
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db error' });
  }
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
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'db error' });
  }
});

app.get('/api/health', (req, res) => res.json({ ok: true, at: new Date() }));

initDb()
  .then(() => app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`)))
  .catch(err => { console.error('DB init failed:', err); process.exit(1); });
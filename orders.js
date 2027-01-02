// Per-order saving, void/delete records, daily backups
const KEEP = 30;
module.exports = (app, db, queueApply) => {
  const col = db.collection('state'), bk = db.collection('backups');
  let chain = Promise.resolve();
  const lock = f => { const p = chain.then(f); chain = p.catch(() => {}); return p; };   // one POS write at a time
  const load = async () => ((await col.findOne({ key: 'pos' })) || {}).data;
  const store = (key, data) => col.updateOne({ key }, { $set: { key, data, updatedAt: new Date() } }, { upsert: true });
  const audit = e => col.updateOne({ key: 'audit' }, { $push: { 'data.log': { $each: [{ t: Date.now(), ...e }], $slice: -2000 } } }, { upsert: true });
  const route = (m, url, f) => app[m](url, (req, res) => lock(() => f(req.body || {}, res)).catch(e => { console.error(e); res.status(500).json({ error: 'db error' }); }));

  // if another device already used the number that day, give the new order the next one
  const number = (list, o) => {
    const day = list.filter(x => x.d === o.d);
    if (day.some(x => x.no === o.no)) o.no = String(Math.max(...day.map(x => +String(x.no).replace(/\D/g, '') || 0)) + 1).padStart(3, '0');
    list.push(o);
  };

  // A full save can add orders but never remove or change saved ones
  route('put', '/api/pos', async (body, res) => {
    if (!Array.isArray(body.orders) || !body.menu) return res.status(400).json({ error: 'bad data' });
    const old = (await load()) || { orders: [] };
    const cut = old.clearedAt || 0, have = new Set((old.orders || []).map(o => o.ts));
    const list = [...(old.orders || [])];
    body.orders.filter(o => o.ts > cut && !have.has(o.ts)).forEach(o => number(list, o));
    body.orders = list;
    body.clearedAt = cut;
    await store('pos', body); res.sendStatus(204); queueApply();
  });
  route('post', '/api/order', async ({ order }, res) => {
    const d = await load();
    if (!order || !order.ts) return res.status(400).json({ error: 'bad order' });
    if (!d) return res.status(409).json({ error: 'not ready' });
    if (order.ts > (d.clearedAt || 0) && !d.orders.some(o => o.ts === order.ts)) { number(d.orders, order); await store('pos', d); }
    res.sendStatus(204); queueApply();
  });
  route('post', '/api/order/update', async ({ ts, v, vb, vr, st }, res) => {
    const d = await load(), o = d && d.orders.find(x => x.ts === ts);
    if (!o) return res.status(410).json({ error: 'no such order' });
    const voiding = v && !o.v;
    if (voiding) Object.assign(o, { v: true, vb, vr, va: Date.now() });
    if (st) o.st = st;
    await store('pos', d);
    if (voiding) await audit({ a: 'void', by: vb, why: vr, no: o.no, d: o.d, total: o.total });
    res.sendStatus(204); queueApply();
  });
  route('post', '/api/orders/delete-all', async ({ pin }, res) => {
    const d = await load(), who = d && (d.staff || []).find(s => s.r === 'owner' && s.pin === pin);
    if (!who) return res.status(403).json({ error: 'Owner PIN required' });
    await backup('before-delete-' + Date.now());
    await audit({ a: 'delete-all', by: who.n, count: d.orders.length });
    await store('pos', { ...d, orders: [], seq: { d: '', n: 0 }, clearedAt: Date.now() });
    res.sendStatus(204);
  });
  route('post', '/api/eod', async (b, res) => { await audit({ a: 'eod', ...b }); res.sendStatus(204); });
  app.get('/api/audit', async (req, res) => {
    try { const a = await col.findOne({ key: 'audit' }); res.json((a && a.data.log) || []); }
    catch (e) { res.status(500).json({ error: 'db error' }); }
  });

  async function backup(day) {
    for (const s of await col.find({}).toArray())
      await bk.updateOne({ day, key: s.key }, { $setOnInsert: { day, key: s.key, data: s.data, at: new Date() } }, { upsert: true });
  }
  const daily = async () => {
    try {
      await backup(new Date(Date.now() + 288e5).toISOString().slice(0, 10));
      await bk.deleteMany({ at: { $lt: new Date(Date.now() - KEEP * 864e5) } });
    } catch (e) { console.error('backup failed', e); }
  };
  daily(); setInterval(daily, 36e5).unref();
};

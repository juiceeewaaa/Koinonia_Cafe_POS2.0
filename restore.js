// node restore.js            -> list backups
// node restore.js 2026-12-30 -> restore that day (stop the server first)
require('dotenv').config();
const { MongoClient } = require('mongodb');
(async () => {
  const c = await new MongoClient(process.env.MONGODB_URI).connect(), db = c.db(process.env.DB_NAME);
  const day = process.argv[2], docs = day ? await db.collection('backups').find({ day }).toArray() : [];
  if (!docs.length) console.log(await db.collection('backups').distinct('day'));
  for (const s of docs) {
    if (s.key === 'audit') continue;
    await db.collection('state').updateOne({ key: s.key }, { $set: { data: s.data, updatedAt: new Date() } }, { upsert: true });
    console.log('restored', s.key);
  }
  await c.close();
})();

/* One-time data update from KOINONIA.xlsx (ingredient prices + pack sizes).
   Safe to run many times: it only touches `cost.ing`, never deletes anything,
   and never overwrites an existing price with a blank. */
const MIG = 'xlsx-2026-12';
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// [name, other spellings, unit, pack size, pack price (0 = no price in the sheet)]
const XL = [
  ['Ice', [], 'g', 1000, 55],
  ['Coffee Bean', ['Espresso beans', 'Espresso Coffee Bean'], 'g', 500, 850],
  ['OatSide (Oat Milk)', [], 'ml', 1000, 0],
  ['Arla (Full Cream)', [], 'ml', 1000, 95],
  ['Everwhip (Cream)', [], 'ml', 1000, 0],
  ['Cowbell Condense Milk', [], 'g', 347, 45],
  ['Matcha Powder (TC)', [], 'g', 1000, 495],
  ['Ube Powder (FC)', [], 'g', 1000, 250],
  ['Iodize Salt', [], 'g', 500, 12],
  ['Cinnamon Powder', ['Cinammon Powder'], 'g', 1, 0],
  ['Caramel Syrup (TS)', [], 'ml', 750, 0],
  ['Salted Caramel Syrup (TS)', [], 'ml', 750, 0],
  ['French Vanilla Syrup (TS)', [], 'ml', 750, 0],
  ['Chocolate Syrup (ACC)', [], 'g', 1000, 0],
  ['Chocolate Syrup (Bubble)', [], 'g', 1000, 245],
  ['Caramel Syrup (ACC)', [], 'g', 1000, 185],
  ['Hazelnut Syrup (TS)', [], 'ml', 750, 0],
  ['Creamy Coconut Syrup (TS)', [], 'ml', 750, 0],
  ['Fruit Jelly (Milin)', [], 'g', 2500, 260],
  ['Blueberry Jam (Bobatea)', [], 'g', 2500, 320],
  ['Mango Jam (Bobatea)', [], 'g', 2500, 320],
  ['Strawberry Jam (Bobatea)', [], 'g', 2500, 320],
  ['Green Apple Syrup', [], 'g', 1250, 127],
  ['Crushed Oreo', ['Crusehd Oreo'], 'g', 454, 0],
  // packaging / consumables from the STOCKS sheet (cups, lids, straws have no price in the sheet)
  ['Cup 16oz', [], 'pc', 100, 0],
  ['Lid', [], 'pc', 100, 0],
  ['Straw', [], 'pc', 100, 0],
  ['Plastic Take-Out', ['Take out plastics'], 'pc', 100, 139],
  ['Take out plastics (S)', [], 'pc', 100, 84]
];

function migrateCost(cost) {
  const c = JSON.parse(JSON.stringify(cost || {}));
  if (!Array.isArray(c.ing)) return c;
  for (const [n, alts, u, pk, pr] of XL) {
    const names = [n, ...alts].map(norm);
    let x = c.ing.find(i => names.includes(norm(i.n)));
    if (!x && n === 'Coffee Bean') x = c.ing.find(i => /espresso/i.test(i.n));   // keep the name the stock deduction looks for
    if (x) {
      if (pr > 0) { x.u = u; x.pk = pk; x.pr = pr; }                              // update only when the sheet has a price
    } else {
      const name = n === 'Coffee Bean' ? 'Espresso Coffee Bean' : n;
      c.ing.push({ id: 'x' + norm(name).slice(0, 20) + Math.random().toString(36).slice(2, 6), n: name, u, pk, pr });
    }
  }
  c.mig = MIG;
  return c;
}
module.exports = { migrateCost, MIG };

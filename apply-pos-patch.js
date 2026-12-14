// Usage (from your project folder):
//   node apply-pos-patch.js public/pos.html                    (patch 1: new Order tab)
//   node apply-pos-patch.js public/pos.html pos-patch2.json    (patch 2: snacks)
// Safe to run again: steps that are already applied are skipped.
const fs = require('fs'), path = require('path');
const file = process.argv[2], pj = process.argv[3] || 'pos-patch.json';
if (!file) { console.log('Usage: node apply-pos-patch.js path/to/pos.html [patch.json]'); process.exit(1); }
const edits = JSON.parse(fs.readFileSync(path.join(__dirname, pj), 'utf8'));
let src = fs.readFileSync(file, 'utf8');
const todo = [];
for (const e of edits) {
  const done = e.mark ? src.includes(e.mark) : (e.new ? src.includes(e.new) : !src.includes(e.old));
  if (done) continue;
  const n = src.split(e.old).length - 1;
  if (n !== 1) { console.error('STOPPED. "' + e.name + '" matched ' + n + ' times (needs exactly 1). Nothing was changed.'); process.exit(1); }
  todo.push(e);
}
if (!todo.length) { console.log('Already applied. Nothing to do.'); process.exit(0); }
const bak = file + '.bak-' + Date.now();
fs.copyFileSync(file, bak);
for (const e of todo) src = src.split(e.old).join(e.new);
fs.writeFileSync(file, src);
console.log('Applied ' + todo.length + ' of ' + edits.length + ' steps. Backup: ' + bak);

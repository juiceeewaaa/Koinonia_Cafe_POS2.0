// Usage (from your project folder):  node patch/apply-pos-patch.js public/pos.html
const fs = require('fs'), path = require('path');
const file = process.argv[2];
if (!file) { console.log('Usage: node apply-pos-patch.js path/to/pos.html'); process.exit(1); }
const edits = JSON.parse(fs.readFileSync(path.join(__dirname, 'pos-patch.json'), 'utf8'));
let src = fs.readFileSync(file, 'utf8');
if (src.includes('function posCard(')) { console.log('Already patched. Nothing to do.'); process.exit(0); }
for (const e of edits) {                       // check everything first
  const n = src.split(e.old).length - 1;
  if (n !== 1) { console.error('STOPPED. "' + e.name + '" matched ' + n + ' times (needs exactly 1). Nothing was changed.'); process.exit(1); }
}
fs.copyFileSync(file, file + '.bak');
for (const e of edits) src = src.split(e.old).join(e.new);
fs.writeFileSync(file, src);
console.log('Patched ' + edits.length + ' places. Backup saved as ' + file + '.bak');

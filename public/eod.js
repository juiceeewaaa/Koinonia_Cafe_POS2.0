// Device letter and end-of-day check
function koiNo(d) {
  let L = localStorage.getItem('koi_dev');
  while (!/^[A-Z]$/.test(L || '')) L = (prompt('Letter for THIS device (A, B, C...). Each device needs a different one.') || '').trim().toUpperCase();
  localStorage.setItem('koi_dev', L);
  const n = Math.max(0, ...S.orders.filter(r => r.d == d && String(r.no).startsWith(L + '-')).map(r => +r.no.slice(2)));
  return L + '-' + String(n + 1).padStart(3, '0');
}
(function () {
  const rd = document.getElementById('rd'); if (!rd) return;
  const b = document.createElement('button'), p = document.createElement('div');
  b.className = 'chip'; b.textContent = 'End-of-day check'; rd.after(b, p);
  b.onclick = () => {
    const d = rd.value, L = S.orders.filter(r => r.d == d && !r.v), row = (id, t) => `<label>${t} <input id="${id}" type="number" value="0"></label><br>`;
    p.innerHTML = row('e_f', 'Opening cash') + row('e_x', 'Cash paid out') + row('e_Cash', 'Cash counted') + row('e_GCash', 'GCash received') + row('e_Maya', 'Maya received') + '<button class="chip" id="e_go">Compare</button><pre id="e_r" style="white-space:pre-wrap"></pre>';
    document.getElementById('e_go').onclick = async () => {
      const val = i => +document.getElementById(i).value || 0, diff = {};
      const lines = ['Cash', 'GCash', 'Maya'].map(m => {
        const exp = L.filter(r => r.m == m).reduce((a, r) => a + r.total, 0) + (m == 'Cash' ? val('e_f') - val('e_x') : 0);
        diff[m] = Math.round((val('e_' + m) - exp) * 100) / 100;
        return `${m}: expected ${P(exp)}, counted ${P(val('e_' + m))}, difference ${diff[m]}`;
      });
      if (koiPending()) lines.push('WARNING: this device still has unsent changes.');
      koiSend('/api/eod', { d, by: me ? me.n : '', diff });
      try {
        const log = await (await fetch('/api/audit')).json();
        for (const e of log.filter(e => e.a != 'eod').slice(-20)) lines.push(`${new Date(e.t).toLocaleString('en-PH')} ${e.a} ${e.no || e.count} by ${e.by} ${e.why || ''}`);
      } catch (_) { lines.push('Could not load void records.'); }
      document.getElementById('e_r').textContent = lines.join('\n');
    };
  };
})();

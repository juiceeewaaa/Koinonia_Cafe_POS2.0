(function () {
  const KEYS = { koinonia_pos_v1: '/api/pos', koinonia_cost_v1: '/api/cost' }, P = 'koinonia_pos_v1';
  const ls = window.localStorage, get = ls.getItem.bind(ls), set = ls.setItem.bind(ls), cache = {};
  let out = [], busy = false, failed = false;
  try { out = JSON.parse(get('__k_out') || '[]'); } catch (_) {}
  const keep = () => { try { set('__k_out', JSON.stringify(out)); } catch (_) { alert('Device storage is full. Do not close this page until orders are sent.'); } };

  function box(id, css, text) {
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('div'); el.id = id; el.style.cssText = 'position:fixed;z-index:9999;color:#fff;font:15px sans-serif;text-align:center;' + css; document.documentElement.appendChild(el); }
    el.textContent = text; el.hidden = !text; return el;
  }
  const note = () => box('koiq', 'left:8px;bottom:8px;padding:8px 12px;background:#b45309;border-radius:8px', out.length ? out.length + ' change(s) not yet saved to server' : '');

  // show unsent orders even after a reload or refresh
  function overlay(text) {
    if (!out.length) return text;
    const d = JSON.parse(text);
    for (const { url, body } of out) {
      if (url === '/api/order' && !d.orders.some(o => o.ts === body.order.ts)) d.orders.push(body.order);
      if (url === '/api/order/update') { const o = d.orders.find(x => x.ts === body.ts); if (o) Object.assign(o, body); }
    }
    return JSON.stringify(d);
  }
  async function flush() {
    if (busy) return; busy = true;
    while (out.length) {
      try {
        const r = await fetch(out[0].url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(out[0].body), signal: AbortSignal.timeout(60000) });
        if (r.status === 400 || r.status === 410) {   // can never succeed: set aside so later orders still send
          set('__k_rejected', JSON.stringify([...JSON.parse(get('__k_rejected') || '[]'), out[0]]));
          alert('The server rejected one change. Check the sales report.');
        } else if (!r.ok) break;
      } catch (_) { break; }
      out.shift(); keep();
    }
    busy = false; note();
  }
  window.koiSend = (url, body) => { out.push({ url, body }); keep(); note(); flush(); };
  window.koiPending = () => out.length;

  for (const k in KEYS) {
    const x = new XMLHttpRequest();
    try { x.open('GET', KEYS[k], false); x.send(); if (x.status !== 200) throw 0; const d = JSON.parse(x.responseText); cache[k] = d ? (k === P ? overlay(JSON.stringify(d)) : JSON.stringify(d)) : null; }
    catch (_) { failed = true; }
  }
  if (failed) {
    const el = box('koifail', 'inset:0;background:#7f1d1d;padding:40vh 20px', 'Could not load your data. Nothing will be saved. Tap to retry.');
    el.onclick = () => location.reload();
  }

  ls.getItem = k => KEYS[k] ? (cache[k] ?? null) : get(k);
  ls.setItem = (k, v) => {
    if (!KEYS[k]) return set(k, v);
    if (failed) return;
    cache[k] = v;
    const put = n => fetch(KEYS[k], { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: cache[k] })
      .then(r => { if (!r.ok) throw 0; }).catch(() => n > 1 ? setTimeout(put, 2000, n - 1) : alert('A change was NOT saved to the server. Check the connection and make the change again.'));
    put(4);
  };

  let loading = false;   // one refresh at a time, so slow requests do not pile up
  const refresh = () => {
    if (failed || loading) return;
    loading = true;
    Promise.all(Object.keys(KEYS).map(async k => {
      const r = await fetch(KEYS[k], { signal: AbortSignal.timeout(60000) }); if (!r.ok) return;
      let t = await r.text(); if (t === 'null') return;
      if (k === P) t = overlay(t);
      if (t !== cache[k]) { cache[k] = t; window.dispatchEvent(new CustomEvent('koinonia-sync', { detail: k })); }
    })).then(() => window.dispatchEvent(new CustomEvent('koinonia-refreshed'))).catch(() => {}).finally(() => { loading = false; });
  };
  window.koinoniaRefresh = refresh;
  window.addEventListener('koinonia-refresh', refresh);
  setInterval(refresh, 15000);
  setInterval(flush, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { flush(); refresh(); } });
  note(); flush();
})();

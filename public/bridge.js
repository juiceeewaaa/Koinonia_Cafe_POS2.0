(function () {
  const KEY_MAP = {
    'koinonia_pos_v1':  '/api/pos',
    'koinonia_cost_v1': '/api/cost'
  };
  const cache = {};

  function syncGet(url) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, false);
    try { xhr.send(null); } catch (e) { console.error('GET failed', url, e); return null; }
    if (xhr.status !== 200) { console.error('GET', url, 'status', xhr.status); return null; }
    const text = xhr.responseText;
    if (text === 'null' || text === '') return null;
    try { return JSON.stringify(JSON.parse(text)); }
    catch (e) { console.error('bad JSON from', url, e); return null; }
  }

  function asyncPut(url, body, tries) {
    tries = tries == null ? 4 : tries;
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { setTimeout(refresh, 500); return; }
      console.error('PUT', url, 'failed status', xhr.status);
      if (tries > 1) setTimeout(() => asyncPut(url, body, tries - 1), 1500);
    };
    xhr.onerror = () => {
      console.error('PUT', url, 'network error');
      if (tries > 1) setTimeout(() => asyncPut(url, body, tries - 1), 1500);
    };
    xhr.send(body);
  }

  Object.keys(KEY_MAP).forEach(k => { cache[k] = syncGet(KEY_MAP[k]); });

  const ls = window.localStorage;
  const realGet = ls.getItem.bind(ls);
  const realSet = ls.setItem.bind(ls);

  /* ---------- POS → /api/sales ---------- */
  const posted = new Set();
  const voided = new Set();
  const pendingPost = new Set();
  const pendingVoid = new Set();
  try {
    JSON.parse(realGet('__k_posted') || '[]').forEach(id => posted.add(id));
    JSON.parse(realGet('__k_voided') || '[]').forEach(id => voided.add(id));
  } catch (_) {}

  const saveSet = (k, s) => {
    try { realSet(k, JSON.stringify(Array.from(s).slice(-1000))); } catch (_) {}
  };

  function findMapping(nameAndSize, posState) {
    const name = (nameAndSize || '').trim();
    if (!name) return null;
    const menu = (posState && posState.menu && posState.mv == 3) ? posState.menu : [];
    for (const m of menu) {
      const sizes = m.z || ['12oz', '16oz'];
      for (const z of sizes) {
        const forms = [
          m.n + " (" + z + ")",
          m.n + " (Iced " + z + ")",
          m.n + " (Hot " + z + ")",
          m.n + " " + z,
          m.n + " (" + (m.t || "Iced") + " " + z + ")"
        ];
        if (forms.includes(name)) return { id: m.id, size: z };
      }
    }
    const paren = name.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (paren) {
      const baseName = paren[1].trim();
      const inside = paren[2].trim();
      const sizeMatch = inside.match(/(\d+oz)/i);
      const size = sizeMatch ? sizeMatch[1].toLowerCase() : null;
      const m = menu.find(m => m.n === baseName);
      if (m && size) return { id: m.id, size };
    }
    return null;
  }

  function deriveLine(item, posState) {
    if (item.id && item.size) {
      return { id: item.id, size: item.size, qty: item.q || 1, n: item.n || '' };
    }
    const map = findMapping(item.n, posState);
    if (!map) return null;
    return { id: map.id, size: map.size, qty: item.q || 1, n: item.n || '' };
  }

  function syncPosOrders() {
    let pos;
    try { pos = JSON.parse(cache['koinonia_pos_v1'] || 'null'); } catch (_) { return; }
    if (!pos || !Array.isArray(pos.orders)) return;

    for (const order of pos.orders) {
      if (!order || !order.id) continue;

      if (order.v) {
        if (posted.has(order.id) && !voided.has(order.id) && !pendingVoid.has(order.id)) {
          pendingVoid.add(order.id);
          fetch('/api/sales/void', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId: order.id })
          }).then(r => {
            pendingVoid.delete(order.id);
            if (r.ok) { voided.add(order.id); saveSet('__k_voided', voided); }
          }).catch(e => { pendingVoid.delete(order.id); console.error('void sync failed', e); });
        }
        continue;
      }

      if (posted.has(order.id) || pendingPost.has(order.id)) continue;

      const lines = (order.items || []).map(it => deriveLine(it, pos)).filter(Boolean);
      if (!lines.length) {
        pendingPost.add(order.id); // don't retry forever on unmappable lines
        setTimeout(() => { posted.add(order.id); pendingPost.delete(order.id); saveSet('__k_posted', posted); }, 0);
        continue;
      }

      pendingPost.add(order.id);
      fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, at: order.at, lines })
      }).then(r => {
        pendingPost.delete(order.id);
        if (r.ok) { posted.add(order.id); saveSet('__k_posted', posted); }
      }).catch(e => { pendingPost.delete(order.id); console.error('sale sync failed', e); });
    }
  }

  window.koinoniaDebug = function () {
    const pos = JSON.parse(cache['koinonia_pos_v1'] || 'null');
    console.log('pos.orders:', pos && pos.orders ? pos.orders.length : 0);
    console.log('posted:', posted.size, 'voided:', voided.size,
                'pendingPost:', pendingPost.size, 'pendingVoid:', pendingVoid.size);
    if (pos && pos.orders) {
      pos.orders.slice(-5).forEach(o => {
        console.log(' ', o.id, 'void:' + !!o.v, 'posted:' + posted.has(o.id),
                    (o.items || []).map(i => i.n).join(' | '));
      });
    }
  };
  /* ----------------------------------- */

  ls.getItem = function (key) {
    if (KEY_MAP[key]) return cache[key] ?? null;
    return realGet(key);
  };

  ls.setItem = function (key, value) {
    if (KEY_MAP[key]) {
      cache[key] = value;
      asyncPut(KEY_MAP[key], value);
      if (key === 'koinonia_pos_v1') setTimeout(syncPosOrders, 100);
      return;
    }
    return realSet(key, value);
  };

  const refresh = () => {
    Object.keys(KEY_MAP).forEach(k => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', KEY_MAP[k], true);
      xhr.onload = () => {
        if (xhr.status === 200 && xhr.responseText && xhr.responseText !== 'null') {
          if (xhr.responseText !== cache[k]) {
            cache[k] = xhr.responseText;
            window.dispatchEvent(new CustomEvent('koinonia-sync', { detail: k }));
          }
        }
      };
      xhr.send();
    });
    window.dispatchEvent(new CustomEvent('koinonia-refreshed'));
  };

  window.koinoniaRefresh = refresh;
  window.addEventListener('koinonia-refresh', refresh);
  setTimeout(syncPosOrders, 500);
  setInterval(refresh, 15000);
  setInterval(syncPosOrders, 5000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { refresh(); syncPosOrders(); }
  });
})();

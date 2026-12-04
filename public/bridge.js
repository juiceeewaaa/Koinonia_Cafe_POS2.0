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
      if (xhr.status >= 200 && xhr.status < 300) {
        // THIS IS THE MAGIC LINE FOR INSTANT SYNC
        setTimeout(refresh, 500); 
        return;
      }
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

  ls.getItem = function (key) {
    if (KEY_MAP[key]) return cache[key] ?? null;
    return realGet(key);
  };

  ls.setItem = function (key, value) {
    if (KEY_MAP[key]) {
      cache[key] = value;
      asyncPut(KEY_MAP[key], value);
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
  
  // Keep the 15-second background poll just in case they leave it open
  setInterval(refresh, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    window.koinoniaRefresh = refresh;
  window.addEventListener('koinonia-refresh', refresh);
})();

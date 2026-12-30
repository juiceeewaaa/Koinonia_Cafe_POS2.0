// Menu search and Best sellers (last 30 days)
(function () {
  const tabEl = document.getElementById('tabs'), bar = document.createElement('div');
  bar.style.cssText = 'display:flex;gap:8px;margin-bottom:8px';
  bar.innerHTML = '<input id="q_s" type="search" placeholder="Search menu" style="flex:1;min-width:0;font-size:16px;padding:8px"><button class="chip" id="q_b">★ Best sellers</button>';
  tabEl.before(bar);
  const q = document.getElementById('q_s'), b = document.getElementById('q_b');
  let best = false;

  function top() {
    const n = {}, from = Date.now() - 30 * 864e5;
    for (const r of S.orders) if (!r.v && r.ts > from) for (const i of r.items) n[i.id] = (n[i.id] || 0) + i.q;
    return Object.keys(n).sort((x, y) => n[y] - n[x]).map(id => S.menu.find(m => m.id == id)).filter(Boolean).slice(0, 8);
  }
  function show() {
    const t = q.value.trim().toLowerCase();
    b.classList.toggle('on', best && !t);
    if (!t && !best) return;
    const list = t ? S.menu.filter(m => (m.n + ' ' + m.c).toLowerCase().includes(t)) : top();
    document.getElementById('grid').innerHTML = list.map(m => `<div class="it${window.flag && flag(m) ? ' so' : ''}"><b>${esc(m.n)}</b><div class="sz">${szs(m).map(z => `<button data-id="${m.id}" data-s="${z}">${m.sn ? '' : z + '<br>'}${P(pz(m, z, o.x))}</button>`).join('')}</div></div>`).join('') || '<p style="padding:14px">No items to show yet.</p>';
  }
  const base = tabs;
  tabs = function () { base(); show(); };   // keep the list after the screen redraws
  q.oninput = () => { best = false; tabs(); };
  b.onclick = () => { best = !best; q.value = ''; tabs(); };
  tabEl.addEventListener('click', () => { best = false; q.value = ''; tabs(); });
})();

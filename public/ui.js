/* Koinonia shared UI helpers. Load with: <script src="/ui.js"></script>
   Styles live in theme.css (.cm-*). */
(function () {
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[<>&"]/g, function (c) {
      return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c];
    });
  };

  /* confirmDialog({title, message, keepText, confirmText}) -> Promise<boolean>
     true only when the red button is pressed. Esc, outside tap and Keep all give false.
     "Keep" is focused by default so an accidental Enter never destroys anything. */
  window.confirmDialog = function (o) {
    o = o || {};
    return new Promise(function (resolve) {
      var prev = document.activeElement, ov = document.createElement('div');
      ov.className = 'cm-overlay';
      ov.innerHTML =
        '<div class="cm-box" role="alertdialog" aria-modal="true" aria-labelledby="cm-t" aria-describedby="cm-d">' +
        '<h3 id="cm-t">' + esc(o.title || 'Are you sure?') + '</h3>' +
        '<p id="cm-d">' + esc(o.message || '') + '</p>' +
        '<div class="cm-actions"><button type="button" class="cm-keep">' + esc(o.keepText || 'Keep') +
        '</button><button type="button" class="cm-go">' + esc(o.confirmText || 'Delete') + '</button></div></div>';
      var keep = ov.querySelector('.cm-keep'), go = ov.querySelector('.cm-go');

      function close(v) {
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        if (prev && prev.focus) prev.focus();
        resolve(v);
      }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
        else if (e.key === 'Tab') {            /* keep focus inside the dialog */
          e.preventDefault();
          (document.activeElement === keep ? go : keep).focus();
        }
      }
      ov.addEventListener('click', function (e) { if (e.target === ov) close(false); });
      keep.addEventListener('click', function () { close(false); });
      go.addEventListener('click', function () { close(true); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(ov);
      keep.focus();
    });
  };

  /* confirmClearOrder(itemCount, total) -> Promise<boolean>
     Never opens for an empty cart (resolves false straight away). */
  window.confirmClearOrder = function (count, total) {
    count = +count || 0;
    if (count <= 0) return Promise.resolve(false);
    var t = (+total || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return window.confirmDialog({
      title: 'Clear this order?',
      message: count + (count === 1 ? ' item' : ' items') + ' · ₱' + t + ' will be removed.',
      keepText: 'Keep order',
      confirmText: 'Clear order'
    });
  };

  /* Levitate the card that was just tapped. Survives the POS re-rendering the grid. */
  var liftName = '', liftUntil = 0, liftTimer;
  function applyLift() {
    var g = document.getElementById('grid'); if (!g || Date.now() > liftUntil) return;
    [].forEach.call(g.querySelectorAll('.it'), function (c) {
      var b = c.querySelector('b');
      if (b && b.textContent === liftName) c.classList.add('lift');
    });
  }
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('#grid .it'), b = c && c.querySelector('b');
    if (!b) return;
    liftName = b.textContent; liftUntil = Date.now() + 1600;
    document.querySelectorAll('#grid .it.lift').forEach(function (x) { x.classList.remove('lift'); });
    c.classList.add('lift');
    clearTimeout(liftTimer);
    liftTimer = setTimeout(function () {
      liftUntil = 0;
      document.querySelectorAll('#grid .it.lift').forEach(function (x) { x.classList.remove('lift'); });
    }, 1600);
  });
  function watchGrid() {
    var g = document.getElementById('grid');
    if (g) new MutationObserver(applyLift).observe(g, { childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchGrid); else watchGrid();
})();

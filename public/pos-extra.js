/* Koinonia POS: new Order tab, snacks, Clear order confirmation.
   Loaded AFTER pos.html's own scripts (defer), so it only adds to / replaces functions at runtime. */
(function () {
  if (window.__posExtra) return; window.__posExtra = 1;
  var $id = function (i) { return document.getElementById(i); };
  var sq = "";

  /* ---- page pieces: search bar, big title, "Current order" heading ---- */
  var menu = $id("menu"), tabsEl = $id("tabs"), grid = $id("grid"), opts = $id("opts");
  var sb = document.createElement("div"); sb.id = "sbar";
  sb.innerHTML = '<input id="sq" type="search" placeholder="Search drinks" aria-label="Search drinks" autocomplete="off">';
  var ttl = document.createElement("h2"); ttl.id = "ttl";
  menu.insertBefore(sb, tabsEl); menu.insertBefore(ttl, tabsEl);
  var lines = $id("lines"), ct = document.createElement("h2"); ct.id = "ctt"; ct.textContent = "Current order";
  lines.parentNode.insertBefore(ct, lines);
  $id("sq").addEventListener("input", function (e) { sq = e.target.value.trim().toLowerCase(); tabs(); });
  tabsEl.addEventListener("click", function (e) {            /* picking a category ends a search */
    if (e.target.dataset && e.target.dataset.c) { sq = ""; $id("sq").value = ""; }
  }, true);

  /* ---- snacks: anything in the Snacks category is a real snack (one price, no drink options) ---- */
  function fixSnacks() {
    var ch = false;
    S.menu.forEach(function (m) { if (m.c == "Snacks" && !m.sn) { m.sn = 1; m.nx = 1; m.z = ["Regular"]; m.t = ""; ch = true; } });
    if (ch) save();
  }
  function addSnack() {
    modal('<h2 style="margin-top:0">Add snack</h2>' + fld("Snack name", "", '<input id="snn" maxlength="40" placeholder="e.g. Siomai">') +
      fld("Price", "", '<div class="ig"><b>₱</b><input id="snp" type="number" inputmode="decimal"></div>') +
      '<p class="warn" id="sne"></p><button class="btn" id="sny">Add snack</button><button class="btn alt" id="snx">Cancel</button>');
    $id("snx").onclick = function () { close(); }; $id("snn").focus();
    $id("sny").onclick = function () {
      var n = $id("snn").value.trim(), pr = parseFloat($id("snp").value);
      if (!n || isNaN(pr) || pr < 0) { $id("sne").textContent = "Enter the snack name and price."; return; }
      if (S.menu.some(function (m) { return m.c == "Snacks" && String(m.n).toLowerCase() == n.toLowerCase(); })) { $id("sne").textContent = "A snack with that name already exists."; return; }
      S.menu.push({ id: "m" + Date.now(), n: n, c: "Snacks", p: pr, z: ["Regular"], t: "", sn: 1, nx: 1 });
      save(); close(); cat = "Snacks"; tabs(); toast("Added " + n);
    };
  }
  opts.addEventListener("click", function (e) { if (e.target.closest("[data-addsnack]")) addSnack(); });

  /* ---- cards ---- */
  function qtyOf(id) { return cart.reduce(function (a, l) { return a + (l.id == id ? l.q : 0); }, 0); }
  function card(m) {
    var zs = szs(m), one = zs.length == 1, n = qtyOf(m.id), f = window.flag ? flag(m) : "";
    return '<div class="it' + (f ? " so" : "") + (f == "Sold out" ? " out" : "") + (n ? " has" : "") + (one ? " single" : "") + '" data-id="' + m.id + '">' +
      (m.img ? '<img src="' + esc(m.img) + '" alt="">' : "") + "<b>" + esc(m.n) + "</b>" +
      (f == "Sold out" ? '<span class="sob">' + f + "</span>" : "") + '<span class="cnt">×' + n + "</span>" +
      '<div class="sz">' + zs.map(function (z) { return '<button data-id="' + m.id + '" data-s="' + z + '">' + z + "<br>" + P(pz(m, z, o.x)) + "</button>"; }).join("") + "</div></div>";
  }
  function badges() {
    document.querySelectorAll("#grid .it[data-id]").forEach(function (c) {
      var n = qtyOf(c.dataset.id), k = c.querySelector(".cnt");
      c.classList.toggle("has", n > 0); if (k) k.textContent = "×" + n;
    });
  }
  grid.addEventListener("click", function (e) {              /* tap anywhere on a single-size card */
    var it = e.target.closest(".it.single");
    if (!it || e.target.closest("button")) return;
    var b = it.querySelector("button[data-s]"); if (b) { e.stopPropagation(); b.click(); }
  }, true);

  /* ---- the Order tab itself ---- */
  tabs = function () {
    fixSnacks();
    if (cat != "__ao" && !cats().includes(cat)) cat = cats()[0];
    tabsEl.innerHTML = cats().map(function (c) { return '<button class="tab ' + (c == cat && !sq ? "on" : "") + '" data-c="' + esc(c) + '">' + esc(c) + "</button>"; }).join("") +
      '<button class="tab ' + (cat == "__ao" && !sq ? "on" : "") + '" data-c="__ao">+ Add-ons</button>';
    ttl.textContent = sq ? "Search results" : (cat == "__ao" ? "Add-ons" : cat);
    if (cat == "__ao" && !sq) { aoView(); return; }
    var list = sq ? S.menu.filter(function (m) { return String(m.n).toLowerCase().indexOf(sq) > -1; }) : S.menu.filter(function (m) { return m.c == cat; });
    var all = function (f) { return list.every(f); };
    var tt = {}; list.forEach(function (m) { tt[m.t || ""] = 1; });
    var tk = Object.keys(tt), tf = tk.length == 1 ? tk[0] : "";
    opts.innerHTML = list.length && all(function (m) { return m.sn; }) ? "" :
      (tf ? '<span class="chip on">' + tf + " only</span>" : ["Iced", "Hot"].map(function (t) { return '<button class="chip ' + (o.t == t ? "on" : "") + '" data-o="' + t + '">' + t + "</button>"; }).join("")) +
      (all(function (m) { return m.nx; }) ? "" : '<button class="chip ' + (o.x ? "on" : "") + '" data-o="x">' + (o.x ? "✓ " : "+ ") + "Extra shot (+" + P(S.set.shot) + ")</button>") +
      '<span style="color:var(--mu);font-size:13px">' + (all(function (m) { return m.z; }) ? "Tap a size to add it to the order" : "Tap 12oz or 16oz on a drink to add it") + "</span>";
    if (cat == "Snacks" && !sq)
      opts.insertAdjacentHTML("beforeend", '<span style="color:var(--mu);font-size:13px">Tap a snack to add it to the order. No drink needed.</span>' +
        (me && me.r == "owner" ? '<button class="chip on" data-addsnack="1">+ Add snack</button>' : ""));
    grid.innerHTML = list.length ? list.map(card).join("") : '<p style="color:var(--mu);padding:14px">No drinks match your search.</p>';
  };
  var _d = draw; draw = function () { _d(); badges(); };

  /* ---- Clear order: confirm first, never opens when the cart is empty ---- */
  var old = $id("clr"), clr = old.cloneNode(true); old.parentNode.replaceChild(clr, old);   /* drops the old handlers */
  clr.addEventListener("click", function () {
    var n = cart.reduce(function (a, l) { return a + l.q; }, 0); if (!n) return;
    var ask = window.confirmClearOrder ? confirmClearOrder(n, calc().total) : Promise.resolve(confirm("Clear this order?"));
    ask.then(function (ok) {
      if (!ok) return;
      cart = []; dc = false; window.RD = false; $id("cn").value = ""; $id("ph").value = ""; draw();
    });
  });

  tabs(); draw();
})();

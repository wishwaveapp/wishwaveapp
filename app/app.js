/* =========================================================
   WISH WAVE — app logic
   You never need to edit this file. All pictures, videos and
   categories come from the "wishes" folder automatically.
   ========================================================= */
(function () {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const view = $("#view");
  const chipsEl = $("#chips");
  const viewer = $("#viewer");
  const stage = $("#stage");

  let DATA = { settings: {}, categories: [] };
  let ALL = [];            // every item, flat
  let BY_ID = new Map();
  let currentBase = null;  // route without the viewer part
  let currentList = [];    // items shown on the current page (for the viewer)
  let viewerIndex = -1;
  let blobCache = { id: null, promise: null };
  const FRAMES = ["f-pink", "f-aqua", "f-gold", "f-lilac"]; // glitter frame colours, in turn

  /* ---------------- Saved (favourites) ---------------- */
  const SAVE_KEY = "wishwave_saved";
  function getSaved() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "[]"); } catch (e) { return []; }
  }
  function setSaved(list) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(list)); } catch (e) { /* storage blocked */ }
  }
  function isSaved(id) { return getSaved().includes(id); }
  function toggleSaved(id) {
    const s = getSaved();
    const i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1); else s.unshift(id);
    setSaved(s);
    return i < 0;
  }

  /* ---------------- Helpers ---------------- */
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const abs = (u) => new URL(u, location.href).href;
  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }
  function fileName(item) {
    const app = (DATA.settings.appName || "wish").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const base = item.src.split("/").pop().split("?")[0];
    return decodeURIComponent(app + "-" + base);
  }
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  /* ---------------- Load content ---------------- */
  async function load() {
    try {
      const res = await fetch("content.json", { cache: "no-cache" });
      DATA = await res.json();
    } catch (e) {
      view.innerHTML = `<div class="empty"><div class="big">📡</div><b>No signal</b>Check your internet and try again.</div>`;
      return;
    }
    const s = DATA.settings || {};
    if (s.appName) { document.title = s.appName; const lg = $("#logo"); lg.dataset.text = s.appName; lg.firstElementChild.textContent = s.appName; }
    if (s.tagline) $("#tagline").textContent = s.tagline;
    ALL = [];
    DATA.categories.forEach((c) => c.items.forEach((it) => { it.cat = c.slug; it.catName = c.name; ALL.push(it); BY_ID.set(it.id, it); }));
    NEW_IDS = new Set(newest(6).map((it) => it.id));
    renderChips();
    route();
  }

  /* ---------------- Top tabs: All | Categories ---------------- */
  function renderChips() {
    chipsEl.innerHTML =
      `<a class="chip tab" href="#/" data-top="all"><i class="tab-ic" style="background-image:url(img/heart.png)"></i>All</a>` +
      `<a class="chip tab" href="#/cats" data-top="cats"><i class="tab-ic" style="background-image:url(img/star.png)"></i>Categories</a>`;
  }
  function markChip(which) {
    chipsEl.querySelectorAll(".chip").forEach((ch) => ch.classList.toggle("on", ch.dataset.top === which));
  }
  function markTab(tab) {
    document.querySelectorAll(".bottom a").forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
  }

  /* ---------------- Tiles ----------------
     Each page can hold several lists (shuffle, fresh, all...).
     A tile remembers which list it belongs to (key) and its place in it (i). */
  let lists = {};
  let NEW_IDS = new Set();
  function tileHTML(item, i, key) {
    const saved = isSaved(item.id) ? `<span class="heart" title="Saved"></span>` : "";
    const ratio = item.w && item.h ? ` width="${item.w}" height="${item.h}"` : "";
    let media;
    if (item.type === "video" && !item.thumb) {
      media = `<video muted playsinline preload="metadata" src="${esc(item.src)}#t=0.1" onloadeddata="this.classList.add('ok')"></video>`;
    } else {
      media = `<img loading="lazy" decoding="async" alt="${esc(item.catName || "")} wish" src="${esc(item.thumb || item.src)}"${ratio} onload="this.classList.add('ok')" onerror="this.classList.add('ok')">`;
    }
    const badge = item.type === "video" ? `<span class="badge vid">▶ VIDEO</span>` : (NEW_IDS.has(item.id) ? `<span class="badge">NEW</span>` : "");
    return `<button class="tile frame ${FRAMES[i % FRAMES.length]}" data-k="${key}" data-i="${i}" aria-label="Open wish">${media}${badge}${saved}<i class="corner tl"></i></button>`;
  }
  function tiles(list, key) {
    lists[key] = list;
    return list.map((it, i) => tileHTML(it, i, key)).join("");
  }
  function wall(list, key = "a") {
    return `<div class="wall">${tiles(list, key)}</div>`;
  }
  function newest(n) {
    return ALL.slice().sort((a, b) => (b.added || 0) - (a.added || 0)).slice(0, n);
  }
  function randomPick(notId) {
    if (!ALL.length) return null;
    if (ALL.length === 1) return ALL[0];
    let p;
    do { p = ALL[Math.floor(Math.random() * ALL.length)]; } while (p.id === notId);
    return p;
  }
  function catCards() {
    return DATA.categories.map((c, ci) => {
      const cv = c.cover || c.items[0];
      const media = cv
        ? (cv.type === "video" && !cv.thumb
          ? `<video muted playsinline preload="metadata" src="${esc(cv.src)}#t=0.1"></video>`
          : `<img loading="lazy" alt="" src="${esc(cv.thumb || cv.src)}">`)
        : "";
      return `<a class="cat frame ${FRAMES[ci % FRAMES.length]}" href="#/c/${c.slug}"><span class="pic">${media}</span><span class="label"><b>${esc(c.name)}</b><small>♥ ${c.items.length} designs</small></span><i class="corner tl"></i><i class="corner br"></i></a>`;
    }).join("");
  }
  const EMPTY = `<div class="empty"><div class="big">📼</div><b>No wishes yet</b>Add folders of pictures inside the "wishes" folder and they will show up here.</div>`;

  /* ---------------- Pages ---------------- */
  const HOME_ALL_PREVIEW = 12; // how many designs "All designs" shows before "See all"
  function pageHome() {
    markChip("all"); markTab("home"); lists = {};
    if (!ALL.length) { view.innerHTML = EMPTY; return; }
    const pick = randomPick();
    const all = newest(ALL.length);
    view.innerHTML = `
      <h2 class="section-title"><span><i class="ic" style="background-image:url(img/moon.png)"></i>Lucky shuffle</span></h2>
      <div class="shuffle">
        <div class="shuffle-pick" id="shufPick">${tiles([pick], "s")}</div>
        <div class="shuffle-side">
          <p class="shuffle-text">Can't decide? Let the stars pick a wish for you!</p>
          <button class="vbtn primary shuffle-btn" id="shufBtn"><i class="tab-ic" style="background-image:url(img/star.png)"></i>Shuffle</button>
        </div>
      </div>
      <h2 class="section-title"><span><i class="ic" style="background-image:url(img/star.png)"></i>Fresh drops</span><a href="#/new">See all ›</a></h2>
      <div class="row">${tiles(newest(10), "f")}</div>
      <h2 class="section-title"><span><i class="ic" style="background-image:url(img/heart.png)"></i>All designs</span><a href="#/all">See all ›</a></h2>
      ${wall(all.slice(0, HOME_ALL_PREVIEW), "a")}
      ${all.length > HOME_ALL_PREVIEW ? `<a class="see-more" href="#/all">See all ${all.length} designs ›</a>` : ""}`;
  }

  function pageAll() {
    markChip("all"); markTab("home"); lists = {};
    if (!ALL.length) { view.innerHTML = EMPTY; return; }
    view.innerHTML = `<a class="back" href="#/">‹ Back</a><h1 class="page-title">All designs</h1><p class="page-sub">${ALL.length} designs · newest first</p>` + wall(newest(ALL.length));
  }

  function pageCats() {
    markChip("cats"); markTab("home"); lists = {};
    if (!DATA.categories.length) { view.innerHTML = EMPTY; return; }
    view.innerHTML = `<h1 class="page-title">Categories</h1><p class="page-sub">Pick a category to see all its designs</p><div class="cats">${catCards()}</div>`;
  }

  function pageCategory(slug) {
    const c = DATA.categories.find((x) => x.slug === slug);
    markChip("cats"); markTab("home"); lists = {};
    if (!c) { view.innerHTML = `<div class="empty"><div class="big">🕹️</div><b>Not found</b>This category moved or was removed.</div>`; return; }
    view.innerHTML = `<a class="back" href="#/cats">‹ All categories</a><h1 class="page-title">${esc(c.name)}</h1><p class="page-sub">${c.items.length} designs · tap to download or share</p>` +
      (c.items.length ? wall(c.items) : `<div class="empty"><b>Coming soon</b>New designs are on the way.</div>`);
  }

  function pageNew() {
    markChip(null); markTab("new"); lists = {};
    view.innerHTML = `<h1 class="page-title">Fresh drops</h1><p class="page-sub">The newest designs, hot off the press</p>` + wall(newest(60));
  }

  function pageSaved() {
    markChip(null); markTab("saved"); lists = {};
    const list = getSaved().map((id) => BY_ID.get(id)).filter(Boolean);
    view.innerHTML = `<h1 class="page-title">Saved</h1><p class="page-sub">Your favourite wishes, all in one place</p>` +
      (list.length ? wall(list) : `<div class="empty"><div class="big">♡</div><b>Nothing saved yet</b>Tap ♡ Save on any design to keep it here.</div>`);
  }

  /* ---------------- Router ----------------
     #/              All (shuffle, fresh drops, all designs)
     #/all           every design
     #/cats          category list
     #/c/<slug>      one category
     #/new           newest
     #/saved         saved
     ...then "/v/<list><n>"  opens the viewer, e.g. #/v/f3   */
  let viewerKey = "a";
  function parse() {
    const h = location.hash.replace(/^#\/?/, "");
    const m = h.match(/^(.*?)(?:\/?v\/([a-z])(\d+))?$/);
    return { base: m[1] || "", key: m[2] || "a", v: m[3] != null ? Number(m[3]) : null };
  }
  function route() {
    const { base, key, v } = parse();
    if (base !== currentBase) {
      currentBase = base;
      const parts = base.split("/");
      if (parts[0] === "c") pageCategory(decodeURIComponent(parts[1] || ""));
      else if (parts[0] === "cats") pageCats();
      else if (parts[0] === "all") pageAll();
      else if (parts[0] === "new") pageNew();
      else if (parts[0] === "saved") pageSaved();
      else pageHome();
      if (v == null) window.scrollTo(0, 0);
    }
    const list = lists[key];
    if (v != null && list && list[v]) { viewerKey = key; currentList = list; openViewer(v); } else closeViewer();
  }
  window.addEventListener("hashchange", route);
  function viewerHash(key, n) { return (currentBase ? "#/" + currentBase + "/v/" : "#/v/") + key + n; }

  // Tap a tile -> open viewer; tap Shuffle -> new random pick
  view.addEventListener("click", (e) => {
    const sh = e.target.closest("#shufBtn");
    if (sh) {
      const old = lists.s && lists.s[0];
      const pick = randomPick(old && old.id);
      const box = $("#shufPick");
      box.innerHTML = tiles([pick], "s");
      box.classList.remove("spin"); void box.offsetWidth; box.classList.add("spin");
      return;
    }
    const t = e.target.closest(".tile");
    if (!t) return;
    location.hash = viewerHash(t.dataset.k, t.dataset.i);
  });

  /* ---------------- Viewer ---------------- */
  function openViewer(i) {
    viewerIndex = i;
    const item = currentList[i];
    viewer.hidden = false;
    document.body.style.overflow = "hidden";
    const frame = FRAMES[i % FRAMES.length];
    stage.innerHTML = `<div class="frame ${frame}">` + (item.type === "video"
      ? `<video src="${esc(item.src)}" controls autoplay loop playsinline></video>`
      : `<img src="${esc(item.src)}" alt="Wish design">`) + `<i class="corner tl"></i><i class="corner br"></i></div>`;
    $("#vCount").textContent = `${i + 1} / ${currentList.length}`;
    paintSave(item);
    // Start fetching the file now, so Download/Share feel instant
    blobCache = { id: item.id, promise: fetch(item.src).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }) };
    blobCache.promise.catch(() => {});
  }
  function closeViewer() {
    if (viewer.hidden) return;
    viewer.hidden = true;
    stage.innerHTML = "";
    document.body.style.overflow = "";
    // refresh hearts on the page underneath
    if (currentBase === "saved") { currentBase = null; route(); }
  }
  function step(d) {
    if (viewerIndex < 0) return;
    const n = (viewerIndex + d + currentList.length) % currentList.length;
    history.replaceState(null, "", viewerHash(viewerKey, n));
    openViewer(n);
  }
  function paintSave(item) {
    const b = $("#vSave"), on = isSaved(item.id);
    b.classList.toggle("saved", on);
    b.innerHTML = `<span class="ico">${on ? "♥" : "♡"}</span><span>${on ? "Saved" : "Save"}</span>`;
  }
  function getBlob(item) {
    if (blobCache.id === item.id && blobCache.promise) return blobCache.promise;
    return fetch(item.src).then((r) => r.blob());
  }

  $("#vClose").onclick = () => history.back();
  $("#vPrev").onclick = () => step(-1);
  $("#vNext").onclick = () => step(1);
  $("#vSave").onclick = () => {
    const item = currentList[viewerIndex];
    const on = toggleSaved(item.id);
    paintSave(item);
    toast(on ? "Saved ♥" : "Removed from saved");
  };

  $("#vDownload").onclick = async () => {
    const item = currentList[viewerIndex];
    const btn = $("#vDownload");
    btn.disabled = true;
    try {
      const blob = await getBlob(item);
      const file = new File([blob], fileName(item), { type: blob.type });
      // iPhone/iPad: the share sheet has "Save Image" / "Save Video"
      if (isIOS && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast("Downloaded ✓ Check your gallery or Downloads");
      }
    } catch (e) {
      if (e && e.name !== "AbortError") { window.open(item.src, "_blank"); toast("Long-press the picture to save it"); }
    } finally { btn.disabled = false; }
  };

  $("#vShare").onclick = async () => {
    const item = currentList[viewerIndex];
    const msg = DATA.settings.shareMessage || "";
    const site = DATA.settings.website || location.origin;
    const text = (msg + " " + site).trim();
    try {
      const blob = await getBlob(item);
      const file = new File([blob], fileName(item), { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
      } else if (navigator.share) {
        await navigator.share({ title: DATA.settings.appName, text, url: abs(item.src) });
      } else {
        window.open("https://wa.me/?text=" + encodeURIComponent(text + "\n" + abs(item.src)), "_blank");
      }
    } catch (e) {
      if (e && e.name !== "AbortError") window.open("https://wa.me/?text=" + encodeURIComponent(text + "\n" + abs(item.src)), "_blank");
    }
  };

  // Swipe left/right in the viewer
  let sx = 0, sy = 0;
  stage.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  stage.addEventListener("touchend", (e) => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
  });
  document.addEventListener("keydown", (e) => {
    if (viewer.hidden) return;
    if (e.key === "ArrowRight") step(1);
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "Escape") history.back();
  });

  /* ---------------- Install button (website only) ---------------- */
  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $("#installBtn").hidden = false;
  });
  $("#installBtn").onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $("#installBtn").hidden = true;
  };

  /* ---------------- Offline support ---------------- */
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  load();
})();

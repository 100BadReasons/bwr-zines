/*
  BWR Zines: a shelf of the zines on the new site's zine page, and a flipbook reader.

  The reader is the site's zine reader (shopify-theme/assets/bwr-zine.js) cut down for a
  full-screen app: page curl with StPageFlip 2.0.7, read like a book whichever way the
  screen is turned (the cover on its own, two-page spreads, the back cover on its own),
  swipe or tap the sides to turn, a page strip to jump.

  Written to run in Safari 12 on the iPad mini 2 as well as current browsers: plain
  functions and var, no ?. or ??, no WebP (pages are JPEG), nothing newer than iOS 12.
  The 1 GB iPad can't hold a whole zine of decoded pages, so only pages near the open
  spread keep their image.

  Links: #<zine> opens a zine, #<zine>/<page> opens it at a page; no hash is the shelf.

  Two homes: served from this folder (pages in pages/<zine>/, saved offline by sw.js), or as
  the private Shopify page (shopify-theme/templates/page.zine-app.liquid), which sets
  window.BWR_ZINE_FILES to the store's Files address; the pages are then
  bwr-zineapp-<zine>-NN.jpg there, and there's no offline mode.
*/
(function () {
  'use strict';

  var Z = window.BWR_ZINES || [];
  var shelf = document.getElementById('shelf');
  var row = document.getElementById('row');
  var statusEl = document.getElementById('status');
  var reader = document.getElementById('reader');
  var stage = reader.querySelector('.r-stage');
  var bookWrap = reader.querySelector('.r-book');
  var prevBtn = reader.querySelector('.r-prev');
  var nextBtn = reader.querySelector('.r-next');
  var countEl = reader.querySelector('[data-count]');
  var titleEl = reader.querySelector('[data-title]');
  var subEl = reader.querySelector('[data-sub]');
  var strip = reader.querySelector('.r-strip');

  if (!window.St || !St.PageFlip || !Z.length) {
    document.getElementById('fail').hidden = false;
    shelf.hidden = true;
    return;
  }

  var z = null, flip = null, pages = [], cur = 0, pageW = 0, pageH = 0;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var FILES = window.BWR_ZINE_FILES || '';
  // kind: '' page, 't' thumb, 'z' sharp zoom page
  function pic(zine, kind, i) {
    return FILES ? FILES + 'bwr-zineapp-' + zine.id + '-' + kind + pad(i + 1) + '.jpg'
                 : 'pages/' + zine.id + '/' + kind + pad(i + 1) + '.jpg';
  }
  function src(zine, i) { return pic(zine, '', i); }
  function thumb(zine, i) { return pic(zine, 't', i); }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function findZine(id) { for (var k = 0; k < Z.length; k++) if (Z[k].id === id) return Z[k]; return null; }

  /* ---------- shelf ---------- */

  function buildShelf() {
    row.innerHTML = '';
    Z.forEach(function (zine) {
      var a = document.createElement('button');
      a.type = 'button';
      a.className = 's-item';
      a.setAttribute('data-id', zine.id);
      a.innerHTML =
        '<span class="s-cover"><img alt="" src="' + src(zine, 0) + '"></span>' +
        '<span class="t head"></span><span class="s obl mid"></span>';
      a.querySelector('.t').textContent = zine.title;
      a.querySelector('.s').textContent = zine.sub + ' · ' + zine.pages + ' pages';
      a.querySelector('img').alt = zine.title + ', cover';
      a.addEventListener('click', function () { location.hash = zine.id; });
      row.appendChild(a);
    });
    sizeShelf();
  }

  function sizeShelf() {
    // covers share one height, each at its own page shape
    var h = Math.min(row.clientHeight - 90, 640);
    // shrink so every cover fits across when that only costs a little; otherwise the row scrolls (phones)
    var sum = 0;
    Z.forEach(function (zine) { sum += zine.ratio; });
    var fit = (row.clientWidth - 60 - Z.length * 36) / sum;
    if (fit >= h * 0.6) h = Math.min(h, fit);
    h = Math.max(160, Math.round(h));
    each(row.querySelectorAll('.s-item'), function (el) {
      var zine = findZine(el.getAttribute('data-id'));
      var c = el.querySelector('.s-cover');
      c.style.height = h + 'px';
      c.style.width = Math.round(h * zine.ratio) + 'px';
      el.style.width = c.style.width;
    });
  }

  /* ---------- reader ---------- */

  // which pages are on screen for a page index
  function spread(i) {
    var n = z.pages;
    if (i <= 0) return [0];
    var l = i % 2 ? i : i - 1;
    return l + 1 < n ? [l, l + 1] : [l];
  }

  // give an image to the pages near i, take it back from the rest
  function loadAround(i) {
    for (var k = 0; k < pages.length; k++) {
      var img = pages[k].firstChild;
      var near = k >= i - 3 && k <= i + 5;
      if (near && !img.getAttribute('src')) img.setAttribute('src', img.getAttribute('data-src'));
      else if (!near && img.getAttribute('src') && (k < i - 8 || k > i + 10)) img.removeAttribute('src');
    }
  }

  function size() {
    var sw = stage.clientWidth, sh = stage.clientHeight;
    var narrow = sw < 720, tall = !narrow && sw < sh;
    document.body.classList.toggle('narrow', narrow);
    document.body.classList.toggle('tall', tall);   // iPad upright: the spread is as wide as it can be
    // always two pages across, like a book; on narrow screens the book uses the full width
    var padX = narrow ? 8 : tall ? 44 : 96, padY = narrow ? 10 : 28;
    var availW = sw - padX * 2, availH = sh - padY * 2;
    var h = availH, w = h * z.ratio;
    if (w * 2 > availW) { w = availW / 2; h = w / z.ratio; }
    pageW = Math.max(40, Math.floor(w));
    pageH = Math.max(60, Math.floor(h));
  }

  function place() {
    // centre the closed cover and a back cover that sits alone
    var s = spread(cur), x = 0;
    if (s.length === 1) x = s[0] === 0 ? -pageW / 2 : pageW / 2;
    bookWrap.style.webkitTransform = bookWrap.style.transform = 'translateX(' + x + 'px)';
  }

  function update() {
    var s = spread(cur), n = z.pages;
    var label = s[0] === 0 ? 'Cover' : s.map(function (i) { return pad(i + 1); }).join('–');
    countEl.textContent = label + ' / ' + pad(n);
    prevBtn.disabled = cur <= 0;
    nextBtn.disabled = s[s.length - 1] >= n - 1;
    place();
    loadAround(cur);
    each(strip.children, function (b) {
      var on = s.indexOf(+b.getAttribute('data-i')) > -1;
      b.classList.toggle('on', on);
      if (on && +b.getAttribute('data-i') === s[0]) {
        var left = b.offsetLeft - strip.clientWidth / 2 + b.offsetWidth;
        if (b.offsetLeft < strip.scrollLeft || b.offsetLeft + b.offsetWidth * 2 > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = Math.max(0, left);
      }
    });
    var hash = '#' + z.id + (cur > 0 ? '/' + (cur + 1) : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function destroyBook() {
    if (flip) { try { flip.destroy(); } catch (e) {} flip = null; }
    bookWrap.innerHTML = '';
    pages = [];
  }

  function build(startAt) {
    destroyBook();
    size();
    var host = document.createElement('div');
    host.className = 'r-host';
    host.style.width = '100%';
    host.style.height = '100%';
    bookWrap.style.width = pageW * 2 + 'px';
    bookWrap.style.height = pageH + 'px';
    bookWrap.appendChild(host);
    for (var i = 0; i < z.pages; i++) {
      var d = document.createElement('div');
      d.className = 'r-page';
      var img = document.createElement('img');
      img.alt = z.title + ', page ' + (i + 1);
      img.setAttribute('data-src', src(z, i));
      img.draggable = false;
      d.appendChild(img);
      host.appendChild(d);
      pages.push(d);
    }
    cur = Math.max(0, Math.min(z.pages - 1, startAt || 0));
    loadAround(cur);
    flip = new St.PageFlip(host, {
      width: pageW, height: pageH, size: 'fixed',
      showCover: true, usePortrait: false, mobileScrollSupport: false,
      maxShadowOpacity: 0.35, flippingTime: 700, startPage: cur,
      useMouseEvents: true, swipeDistance: 24, showPageCorners: false
    });
    flip.loadFromHTML(pages);
    flip.on('flip', function (e) { cur = e.data; update(); });
    flip.on('changeOrientation', function () { update(); });
    cur = flip.getCurrentPageIndex();
    update();
  }

  function buildStrip() {
    strip.innerHTML = '';
    for (var i = 0; i < z.pages; i++) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-i', i);
      // a gap after the cover and between spreads, so the strip reads as spreads
      if (i % 2 === 1) b.className = 'gap';
      b.setAttribute('aria-label', 'Page ' + (i + 1));
      b.innerHTML = '<img alt="" src="' + thumb(z, i) + '"><span>' + pad(i + 1) + '</span>';
      strip.appendChild(b);
    }
  }

  function go(i) {
    if (!flip) return;
    i = Math.max(0, Math.min(z.pages - 1, i));
    if (spread(cur).indexOf(i) > -1) return;
    loadAround(i);
    if (Math.abs(i - cur) <= 2) flip.flip(i);
    else { flip.turnToPage(i); cur = flip.getCurrentPageIndex(); update(); }
  }

  function openZine(zine, page) {
    var same = z === zine && flip;
    z = zine;
    shelf.hidden = true;
    reader.hidden = false;
    if (same) { go(page); return; }
    titleEl.textContent = z.title;
    subEl.textContent = z.sub;
    buildStrip();
    build(page);
  }

  function showShelf() {
    if (!document.getElementById('zoom').hidden) closeZoom();
    destroyBook();
    z = null;
    reader.hidden = true;
    shelf.hidden = false;
    sizeShelf();
  }

  function route() {
    var m = /^#([\w-]+)(?:\/(\d+))?/.exec(location.hash);
    var zine = m && findZine(m[1]);
    if (zine) openZine(zine, m[2] ? parseInt(m[2], 10) - 1 : 0);
    else showShelf();
  }

  /* ---------- zoom ----------
     The open page or spread, full screen. Pinch to zoom (up to 4x), drag to move around,
     double-tap to jump in or out, pinch closed or Close to go back. Pinching the book opens
     it and the same pinch carries on. Uses the sharp zNN.jpg pages when the build had the
     zine's PDF, else the normal pages (also the fallback if a zoom page can't load).
     Touch events only: iOS 12 has no pointer events. */

  var zoomEl = document.getElementById('zoom');
  var zView = zoomEl.querySelector('.z-view');
  var zPages = zoomEl.querySelector('.z-pages');
  var zLabel = zoomEl.querySelector('[data-zlabel]');
  var MAX = 4;
  var zs = { s: 1, x: 0, y: 0, w: 0, h: 0 };   // scale, offset, size of the pages at scale 1
  var gest = null, lastTap = null, raf = 0;

  function zoomSrc(zine, i) { return zine.zoom ? pic(zine, 'z', i) : src(zine, i); }
  function zoomOpen() { return !zoomEl.hidden; }

  function paint() {
    raf = 0;
    var t = 'translate3d(' + zs.x + 'px,' + zs.y + 'px,0) scale(' + zs.s + ')';
    zPages.style.webkitTransform = zPages.style.transform = t;
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(paint); }

  // keep the pages on screen: centred when smaller than the view, edge to edge when bigger
  function clampPos() {
    var vw = zView.clientWidth, vh = zView.clientHeight, cw = zs.w * zs.s, ch = zs.h * zs.s;
    zs.x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, zs.x));
    zs.y = ch <= vh ? (vh - ch) / 2 : Math.min(0, Math.max(vh - ch, zs.y));
  }

  // scale to ns, keeping the point (px, py) of the view where it is
  function zoomAt(ns, px, py) {
    ns = Math.max(1, Math.min(MAX, ns));
    zs.x = px - (px - zs.x) * ns / zs.s;
    zs.y = py - (py - zs.y) * ns / zs.s;
    zs.s = ns;
  }

  function settle(animate) {
    clampPos();
    if (animate) {
      zPages.classList.add('anim');
      setTimeout(function () { zPages.classList.remove('anim'); }, 260);
    }
    schedule();
  }

  // stop the flipbook turning a page from the finger that started a pinch
  function quietFlip() {
    if (!flip) return;
    try {
      var ui = flip.getUI();
      if (ui) ui.touchPoint = null;
      if (flip.isUserMove) { flip.isUserTouch = false; flip.isUserMove = false; flip.flipController.stopMove(); }
      else flip.isUserTouch = false;
    } catch (e) {}
  }

  function openZoom(touches) {
    if (!z || zoomOpen()) return;
    quietFlip();
    var s = spread(cur);
    zoomEl.hidden = false;
    var vw = zView.clientWidth, vh = zView.clientHeight;
    var h = vh, w = h * z.ratio;
    if (w * s.length > vw) { w = vw / s.length; h = w / z.ratio; }
    zs.w = w * s.length; zs.h = h; zs.s = 1;
    zPages.style.width = zs.w + 'px';
    zPages.style.height = zs.h + 'px';
    zPages.innerHTML = '';
    s.forEach(function (i) {
      var img = document.createElement('img');
      img.alt = z.title + ', page ' + (i + 1);
      img.style.width = w + 'px';
      img.style.height = h + 'px';
      img.onerror = function () { img.onerror = null; img.src = src(z, i); };
      img.src = zoomSrc(z, i);
      zPages.appendChild(img);
    });
    zLabel.textContent = z.title + ' · ' + s.map(function (i) { return pad(i + 1); }).join('–');
    clampPos();
    paint();
    gest = null;
    if (touches && touches.length > 1) startPinch(touches);
  }

  function closeZoom() {
    zoomEl.hidden = true;
    zPages.innerHTML = '';   // let the big images go (1 GB iPad)
    gest = null;
  }

  function point(t) {
    var r = zView.getBoundingClientRect();
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }
  function distance(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)) || 1; }

  function startPinch(touches) {
    var a = point(touches[0]), b = point(touches[1]);
    gest = { mode: 'pinch', d0: distance(a, b), s0: zs.s, x0: zs.x, y0: zs.y, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, raw: 1 };
  }
  function startPan(t) {
    var p = point(t);
    gest = { mode: 'pan', px: p.x, py: p.y, x0: zs.x, y0: zs.y };
  }

  function toggleAt(p) {
    if (zs.s > 1.05) zoomAt(1, p.x, p.y); else zoomAt(2.5, p.x, p.y);
    settle(true);
  }

  // listen on the document so a pinch that began on the book keeps going here
  document.addEventListener('touchstart', function (e) {
    if (!zoomOpen() || e.target.closest('button')) return;
    e.preventDefault();
    if (e.touches.length > 1) { lastTap = null; startPinch(e.touches); return; }
    var p = point(e.touches[0]), now = Date.now();
    if (lastTap && now - lastTap.t < 320 && distance(p, lastTap) < 40) { lastTap = null; gest = null; toggleAt(p); return; }
    lastTap = { t: now, x: p.x, y: p.y };
    startPan(e.touches[0]);
  }, { passive: false });

  document.addEventListener('touchmove', function (e) {
    if (!zoomOpen() || !gest) return;
    e.preventDefault();
    if (gest.mode === 'pinch' && e.touches.length > 1) {
      var a = point(e.touches[0]), b = point(e.touches[1]);
      gest.raw = distance(a, b) / gest.d0;
      zs.s = gest.s0; zs.x = gest.x0; zs.y = gest.y0;
      zoomAt(gest.s0 * gest.raw, gest.cx, gest.cy);
      zs.x += (a.x + b.x) / 2 - gest.cx;
      zs.y += (a.y + b.y) / 2 - gest.cy;
      schedule();
    } else if (gest.mode === 'pan' && e.touches.length === 1) {
      var p = point(e.touches[0]);
      if (Math.abs(p.x - gest.px) + Math.abs(p.y - gest.py) > 8) lastTap = null;
      zs.x = gest.x0 + p.x - gest.px;
      zs.y = gest.y0 + p.y - gest.py;
      clampPos();
      schedule();
    }
  }, { passive: false });

  document.addEventListener('touchend', function (e) {
    if (!zoomOpen() || !gest) return;
    if (gest.mode === 'pinch' && gest.s0 <= 1.01 && gest.raw < 0.75 && e.touches.length === 0) { closeZoom(); return; }
    if (e.touches.length === 1) { startPan(e.touches[0]); return; }   // one finger left: keep moving
    if (e.touches.length === 0) { gest = null; settle(true); }
  });
  document.addEventListener('touchcancel', function () { if (zoomOpen()) { gest = null; settle(true); } });

  // two fingers on the book open zoom (capture, before the flipbook sees them)
  stage.addEventListener('touchstart', function (e) {
    if (e.touches.length > 1 && z && !zoomOpen()) {
      e.preventDefault();
      e.stopPropagation();
      openZoom(e.touches);
    }
  }, { capture: true, passive: false });

  // mouse and trackpad, for testing on a computer
  zView.addEventListener('wheel', function (e) {
    e.preventDefault();
    var r = zView.getBoundingClientRect();
    zoomAt(zs.s * Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
    clampPos();
    schedule();
  }, { passive: false });
  zView.addEventListener('mousedown', function (e) {
    var sx = e.clientX, sy = e.clientY, x0 = zs.x, y0 = zs.y;
    function move(m) { zs.x = x0 + m.clientX - sx; zs.y = y0 + m.clientY - sy; clampPos(); schedule(); }
    function up() { removeEventListener('mousemove', move); removeEventListener('mouseup', up); }
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  });
  zView.addEventListener('dblclick', function (e) {
    var r = zView.getBoundingClientRect();
    toggleAt({ x: e.clientX - r.left, y: e.clientY - r.top });
  });

  reader.querySelector('[data-zoom]').addEventListener('click', function () { openZoom(); });
  zoomEl.querySelector('[data-zclose]').addEventListener('click', closeZoom);

  /* ---------- controls ---------- */

  prevBtn.addEventListener('click', function () { if (flip) flip.flipPrev(); });
  nextBtn.addEventListener('click', function () { if (flip) flip.flipNext(); });
  strip.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) go(+b.getAttribute('data-i'));
  });
  reader.querySelector('[data-back]').addEventListener('click', function () {
    history.replaceState(null, '', location.pathname + location.search);
    showShelf();
  });

  document.addEventListener('keydown', function (e) {
    if (!z) return;
    if (zoomOpen()) { if (e.key === 'Escape' || e.key === 'z' || e.key === 'Z') closeZoom(); return; }
    if (e.key === 'z' || e.key === 'Z') openZoom();
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (flip) flip.flipNext(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); if (flip) flip.flipPrev(); }
    else if (e.key === 'Home') { e.preventDefault(); go(0); }
    else if (e.key === 'End') { e.preventDefault(); go(z.pages - 1); }
    else if (e.key === 'Escape') { history.replaceState(null, '', location.pathname + location.search); showShelf(); }
  });

  // no pinch-zoom of the whole app (Safari in a tab ignores user-scalable=no);
  // double-tap zoom is off through touch-action: manipulation in app.css
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  var rt, lastW = innerWidth, lastH = innerHeight;
  addEventListener('resize', function () {
    clearTimeout(rt);
    rt = setTimeout(function () {
      if (Math.abs(innerWidth - lastW) < 2 && Math.abs(innerHeight - lastH) < 2) return;
      lastW = innerWidth; lastH = innerHeight;
      if (z && flip) {
        var zoomed = zoomOpen();
        if (zoomed) closeZoom();
        build(cur);
        if (zoomed) openZoom();   // turned the iPad: lay the zoom out again
      } else sizeShelf();
    }, 200);
  });

  addEventListener('hashchange', route);

  /* ---------- offline ---------- */

  if ('serviceWorker' in navigator && !FILES) {   // Shopify can't serve sw.js, so not there
    // a new build takes over in the background; reload once so the iPad shows it
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (hadController) location.reload();
      hadController = true;
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      // an iPad left open for days still picks up new builds
      setInterval(function () { reg.update().catch(function () {}); }, 6 * 60 * 60 * 1000);
      return navigator.serviceWorker.ready;
    }).then(function () {
      statusEl.textContent = 'Saved on this device · works offline';
    }).catch(function () {});
  }

  buildShelf();
  route();
})();

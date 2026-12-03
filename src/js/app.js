/* Зошит — логіка редактора */
window.NB = window.NB || {};
(function (NB) {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var uid = function () { return 'b' + Math.random().toString(36).slice(2, 9); };
  var clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };

  var PALETTE = ['#1f3a6e', '#16181d', '#b0342b', '#1d6b4f', '#5b4b8a', '#b8860b', '#2d6da6', '#6d6d6d', '#c2621a', '#0f6b6b'];

  var S = {
    doc: null, zoom: 1, tool: 'text', selected: null, editing: null,
    boxes: [], guide: null, history: [], future: [], pending: null,
    sample: 'Життя — це зошит', storage: 'none', ready: false,
    hideHint: false, saveTimer: null, thumbTimer: null
  };

  var measureCv = document.createElement('canvas');
  var mctx = measureCv.getContext('2d');

  /* ---------- модель ---------- */

  function pageDefaults() {
    return {
      paper: 'grid', size: 'a4', cell: 18.9, line: 18.9,
      marginX: 75, marginY: 64, marginRight: 46,
      ruleColor: '#9db4cc', ruleW: 1, showRules: true, marginLine: true, rulesOverBg: false,
      bg: { src: null, w: 0, h: 0, fit: 'cover', rot: 0, scale: 1, dx: 0, dy: 0, opacity: 1, brightness: 1, contrast: 1 },
      ink: [],
 blocks: []
    };
  }

  function newPage(over) {
    var p = pageDefaults();
    if (over) { for (var k in over) { p[k] = over[k]; } }
    return p;
  }

  function emptyDoc() {
    var p = newPage();
    p.blocks.push({
      id: uid(), row: 3, col: 2,
      text: 'Привіт! Це ваш зошит.\nКлікніть по рядку — і друкуйте.',
      font: 'Caveat', size: 26, color: '#1f3a6e', bold: false, italic: false,
      align: 'left', widthCols: 22, lineGap: 1, opacity: 1, tracking: 0
    });
    return {
      version: 1, active: 0, pages: [p], customFonts: [], hand: { link: true, live: 0.4 },
      defaults: { font: 'Caveat', size: 26, color: '#1f3a6e', lineGap: 1, align: 'left', opacity: 1, bold: false, italic: false, tracking: 0, stroke: 0 }
    };
  }

  function activePage() { return S.doc.pages[S.doc.active] || S.doc.pages[0]; }
  function findBlock(id) {
    var pages = S.doc.pages;
    for (var i = 0; i < pages.length; i++) {
      var bs = pages[i].blocks;
      for (var j = 0; j < bs.length; j++) if (bs[j].id === id) return bs[j];
    }
    return null;
  }
  function selectedBlock() { return S.selected ? findBlock(S.selected) : null; }

  function allFontIds() {
    var ids = [S.doc.defaults.font];
    S.doc.pages.forEach(function (p) { p.blocks.forEach(function (b) { ids.push(b.font); }); });
    return ids;
  }

  /* ---------- історія ---------- */

  function snapshot() {
    return JSON.stringify({ pages: S.doc.pages, active: S.doc.active, defaults: S.doc.defaults, customFonts: S.doc.customFonts, hand: S.doc.hand, ink: S.doc.ink, photoStyle: S.doc.photoStyle || null });
  }

  function pushHistory(snap) {
    var cur = snap || snapshot();
    if (S.history.length && S.history[S.history.length - 1] === cur) return;
    S.history.push(cur);
    if (S.history.length > 60) S.history.shift();
    S.future.length = 0;
    updateToolbar();
  }

  function flushPending() {
    if (S.pending) {
      var snap = S.pending; S.pending = null;
      if (S.history.length === 0 || S.history[S.history.length - 1] !== snap) {
        S.history.push(snap);
        if (S.history.length > 60) S.history.shift();
        S.future.length = 0;
        updateToolbar();
      }
    }
  }

  function undo() {
    if (!S.history.length) return;
    var cur = snapshot();
    var prev = S.history.pop();
    S.future.push(cur);
    applySnapshot(prev);
    updateToolbar();
  }
  function redo() {
    if (!S.future.length) return;
    var cur = snapshot();
    var next = S.future.pop();
    S.history.push(cur);
    applySnapshot(next);
    updateToolbar();
  }
  function applySnapshot(str) {
    var d;
    try { d = JSON.parse(str); } catch (e) { return; }
    S.doc.pages = d.pages; S.doc.active = d.active; S.doc.defaults = d.defaults; S.doc.customFonts = d.customFonts || [];
    S.doc.photoStyle = d.photoStyle || null;
    if (d.hand) { S.doc.hand = d.hand; NB.render.setHand(S.doc.hand); }
 if (d.ink) S.doc.ink = d.ink; else delete S.doc.ink;
    S.selected = null; S.editing = null; editor.classList.remove('on');
    NB.fonts.ensure(allFontIds()).then(preloadPages).then(function () {
      buildPageList(); render(); sync(); photoStyleUI(); saveSoon();
    });
  }

  /* ---------- сховище ---------- */

  function idbOpen() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no idb')); return; }
      var req;
      try { req = indexedDB.open('zoshyt-app', 1); } catch (e) { reject(e); return; }
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; reject(new Error('timeout')); } }, 2500);
      req.onupgradeneeded = function () { try { req.result.createObjectStore('kv'); } catch (e) {} };
      req.onsuccess = function () { if (done) { req.result.close(); return; } done = true; clearTimeout(timer); resolve(req.result); };
      req.onerror = function () { if (done) return; done = true; clearTimeout(timer); reject(req.error || new Error('idb')); };
      req.onblocked = function () { if (done) return; done = true; clearTimeout(timer); reject(new Error('blocked')); };
    });
  }

  var idb = null;

  function initStorage() {
    return idbOpen().then(function (db) { idb = db; return 'idb'; }).catch(function () {
      try { localStorage.setItem('__zoshyt_test', '1'); localStorage.removeItem('__zoshyt_test'); return 'ls'; }
      catch (e) { return 'none'; }
    });
  }

  function storageGet(key) {
    if (S.storage === 'idb' && idb) {
      return new Promise(function (res) {
        try {
          var tx = idb.transaction('kv', 'readonly');
          var rq = tx.objectStore('kv').get(key);
          rq.onsuccess = function () { res(rq.result || null); };
          rq.onerror = function () { res(null); };
        } catch (e) { res(null); }
      });
    }
    if (S.storage === 'ls') {
      try { return Promise.resolve(localStorage.getItem(key)); } catch (e) { return Promise.resolve(null); }
    }
    return Promise.resolve(null);
  }

  function storageSet(key, value) {
    if (S.storage === 'idb' && idb) {
      return new Promise(function (res, rej) {
        try {
          var tx = idb.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(value, key);
          tx.oncomplete = function () { res(true); };
          tx.onerror = function () { rej(tx.error || new Error('idb write')); };
        } catch (e) { rej(e); }
      });
    }
    if (S.storage === 'ls') {
      try { localStorage.setItem(key, value); return Promise.resolve(true); }
      catch (e) { return Promise.reject(e); }
    }
    return Promise.reject(new Error('немає сховища'));
  }

  function saveSoon() {
    if (!S.ready) return;
    clearTimeout(S.saveTimer);
    S.saveTimer = setTimeout(doSave, 700);
  }

  function doSave() {
    var payload = snapshot();
    storageSet('doc', payload).then(function () { S.dirty = false; }).catch(function () {
      if (!S.warnedSave) { S.warnedSave = true; toast('Автозбереження недоступне — збережіть проєкт файлом', true); }
    });
  }

  /* ---------- рендер ---------- */

  var canvas, ctx, pageWrap, editor, stage;

  function render() {
    if (!S.ready) return;
    var page = activePage();
    var s = NB.render.size(page);
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var scale = S.zoom * dpr;
    canvas.width = Math.max(1, Math.round(s.w * scale));
    canvas.height = Math.max(1, Math.round(s.h * scale));
    canvas.style.width = (s.w * S.zoom) + 'px';
    canvas.style.height = (s.h * S.zoom) + 'px';
    pageWrap.style.width = (s.w * S.zoom) + 'px';
    pageWrap.style.height = (s.h * S.zoom) + 'px';
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
 if (inkCanvas) {
   inkCanvas.width = canvas.width;
   inkCanvas.height = canvas.height;
   inkCanvas.style.width = canvas.style.width;
   inkCanvas.style.height = canvas.style.height;
   inkCtx.setTransform(scale, 0, 0, scale, 0, 0);
   inkCtx.clearRect(0, 0, s.w, s.h);
 }
    NB.render.setHand(S.doc.hand);
    S.boxes = NB.render.draw(ctx, page, { selectedId: S.selected, guide: S.guide });
 updateEmptyHint();
    positionEditor();
    scheduleThumbs();
  }

  function scheduleThumbs() {
    clearTimeout(S.thumbTimer);
    S.thumbTimer = setTimeout(drawThumbs, 180);
  }

  function drawThumbs() {
    var items = $$('.page-item');
    if (!items.length) return;
    items.forEach(function (item, i) {
      var p = S.doc.pages[i];
      if (!p) return;
      var cv = item.querySelector('canvas');
      if (!cv) return;
      var s = NB.render.size(p);
      var w = 150;
      var h = Math.max(40, Math.round(w * s.h / s.w));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      var c = cv.getContext('2d');
      c.setTransform(cv.width / s.w, 0, 0, cv.width / s.w, 0, 0);
      try { NB.render.draw(c, p, {}); } catch (e) {}
    });
  }

  function lineHeightOf(page, b) {
    return NB.render.advance(page, b);
  }

  function positionEditor() {
    if (!S.editing) { editor.classList.remove('on'); return; }
    var page = activePage();
    var b = findBlock(S.editing);
    if (!b) { editor.classList.remove('on'); return; }
    var L = NB.render.layout(mctx, page, b);
    var f = NB.fonts.get(b.font);
    var z = S.zoom;
    var size = b.size * z;

    mctx.save();
    mctx.font = NB.render.fontString(page, b);
    var m = mctx.measureText('Нд');
    mctx.restore();
    var asc = m.fontBoundingBoxAscent || b.size * 0.8;
    var desc = m.fontBoundingBoxDescent || b.size * 0.2;
    var half = Math.max(2, (L.adv - (asc + desc)) / 2);
    var taBase = half + asc;
    var delta = L.bo - taBase;

    editor.classList.add('on');
    editor.style.left = (L.x * z) + 'px';
    editor.style.top = ((L.y + delta) * z) + 'px';
    editor.style.width = (L.wrapW * z) + 'px';
    editor.style.height = Math.max(1, L.lines.length) * L.adv * z + size * 0.5 + 'px';
    editor.style.fontFamily = '"' + (f.family || f.id) + '", "Segoe Script", "Segoe Print", "Comic Sans MS", cursive';
    var coarse = isPhone(); try { coarse = coarse || window.matchMedia('(pointer:coarse)').matches; } catch (e) {}
    var fs = (coarse && size < 16) ? 16 : size;
    editor.style.fontSize = fs + 'px';
    editor.style.fontWeight = b.bold ? '700' : '400';
    editor.style.fontStyle = (b.italic || f.oblique) ? 'oblique' : 'normal';
 var sw = (b.stroke || 0) * z;
 editor.style.webkitTextStroke = sw > 0.05 ? sw.toFixed(2) + 'px ' + (b.color || '#1f3a6e') : '';
    editor.style.lineHeight = Math.max(L.adv * z, fs * 1.2) + 'px';
    editor.style.letterSpacing = ((b.tracking || 0) * z) + 'px';
    editor.style.textAlign = b.align || 'left';
    editor.style.caretColor = b.color || '#1f3a6e';
  }

  /* ---------- координати ---------- */

  function toPage(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / S.zoom, y: (e.clientY - r.top) / S.zoom };
  }

  function hitTest(p) {
    for (var i = S.boxes.length - 1; i >= 0; i--) {
      var b = S.boxes[i];
      if (p.x >= b.x - 4 && p.x <= b.x + b.w + 4 && p.y >= b.y - 4 && p.y <= b.y + b.h + 4) return findBlock(b.id);
    }
    return null;
  }

  function rowColAt(p) {
    var page = activePage();
    var rowU = NB.render.rowUnit(page), colS = NB.render.colStep(page);
    return {
      row: Math.max(0, Math.floor((p.y - page.marginY) / rowU)),
      col: Math.max(0, Math.round((p.x - page.marginX) / colS))
    };
  }

  /* ---------- вибір / редагування ---------- */

  function selectBlock(id) {
    S.selected = id;
    render();
    sync();
  }

  function caretFromPoint(b, p) {
    var page = activePage();
    var L = NB.render.layout(mctx, page, b);
    var li = clamp(Math.floor((p.y - L.y - L.bo + L.adv * 0.5) / L.adv), 0, L.lines.length - 1);
    var line = L.lines[li] || L.lines[0];
    var rel = clamp(p.x - L.x, -999, 9999);
    var best = line.start, bestD = Infinity;
    for (var i = line.start; i <= line.end; i++) {
      var w = mctx.measureText(String(b.text).slice(line.start, i)).width;
      var d = Math.abs(w - rel);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function startEditing(b, caret, noHistory) {
    if (!b) return;
    if (!noHistory) pushHistory();
    S.editing = b.id;
    S.selected = b.id;
    editor.value = NB.render.typography(b.text || '');
    render();
    sync();
    try { editor.focus({ preventScroll: true }); } catch (e) { editor.focus(); }
    if (isPhone()) setTimeout(function () { try { editor.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }, 260);
    var pos = caret == null ? (b.text || '').length : caret;
    editor.setSelectionRange(pos, pos);
    hideHint();
  }

  function endEditing() {
    if (!S.editing) return;
    var b = findBlock(S.editing);
    S.editing = null;
    if (b && !String(b.text || '').trim()) {
      var page = activePage();
      page.blocks = page.blocks.filter(function (x) { return x.id !== b.id; });
      if (S.selected === b.id) S.selected = null;
    }
    render();
    sync();
    saveSoon();
  }

  function onEditorInput() {
 var b = findBlock(S.editing);
 if (!b) return;
 var raw = editor.value;
 var norm = NB.render.typography(raw);
 if (norm !== raw) {
 var pos = editor.selectionStart;
 editor.value = norm;
 try { editor.setSelectionRange(pos, pos); } catch (e) {}
 }
 b.text = norm;
 render();
 saveSoon();
 }

  /* ---------- рядки всередині абзацу ---------- */

function blockStyleOf(b) {
 return {
 font: b.font, size: b.size, color: b.color, bold: !!b.bold, italic: !!b.italic,
 align: b.align || 'left', widthCols: b.widthCols, lineGap: b.lineGap || 1,
 opacity: b.opacity == null ? 1 : b.opacity, tracking: b.tracking || 0, stroke: b.stroke || 0
 };
}

function blockFromStyle(st, text, row, col) {
 var o = { id: uid(), row: row, col: col, text: text };
 for (var k in st) o[k] = st[k];
 return o;
}

/* Розділяє абзац на три частини навколо вказаного рядка. Повертає середній блок. */
function splitBlockAt(b, li) {
 if (!b) return null;
 var page = activePage();
 var L = NB.render.layout(mctx, page, b);
 var n = L.lines.length;
 if (n < 2) return b;
 li = clamp(li == null ? 0 : li, 0, n - 1);
 var src = String(b.text == null ? '' : b.text);
 var rowU = NB.render.rowUnit(page);
 var adv = L.adv || rowU;
 var st = blockStyleOf(b);
 var beforeT = src.slice(0, L.lines[li].start).replace(/\s+$/, '');
 var lineT = src.slice(L.lines[li].start, L.lines[li].end).replace(/^\s+|\s+$/g, '');
 var afterT = src.slice(L.lines[li].end).replace(/^\s+/, '');
 var row = b.row, made = [], mid = null;
 if (beforeT) {
 made.push(blockFromStyle(st, beforeT, row, b.col));
 row += Math.max(1, Math.round(li * adv / rowU));
 }
 mid = blockFromStyle(st, lineT, row, b.col);
 made.push(mid);
 row += Math.max(1, Math.round(adv / rowU));
 if (afterT) made.push(blockFromStyle(st, afterT, row, b.col));
 var idx = page.blocks.indexOf(b);
 if (idx < 0) return b;
 page.blocks.splice.apply(page.blocks, [idx, 1].concat(made));
 S.selected = mid.id;
 S.editing = null;
 return mid;
}

/* Розбиває абзац на окремі блоки-рядки. Повертає кількість блоків. */
function splitBlockLines(b) {
 if (!b) return 0;
 var page = activePage();
 var L = NB.render.layout(mctx, page, b);
 if (L.lines.length < 2) return 1;
 var src = String(b.text == null ? '' : b.text);
 var rowU = NB.render.rowUnit(page);
 var adv = L.adv || rowU;
 var st = blockStyleOf(b);
 var row = b.row, made = [];
 for (var i = 0; i < L.lines.length; i++) {
 var t = src.slice(L.lines[i].start, L.lines[i].end).replace(/^\s+|\s+$/g, '');
 if (!t) continue;
 made.push(blockFromStyle(st, t, row, b.col));
 row += Math.max(1, Math.round(adv / rowU));
 }
 if (!made.length) return 0;
 var idx = page.blocks.indexOf(b);
 if (idx < 0) return 0;
 page.blocks.splice.apply(page.blocks, [idx, 1].concat(made));
 S.selected = made[0].id;
 S.editing = null;
 return made.length;
}
function createBlockAt(p) {
    var page = activePage();
    var rc = rowColAt(p);
    var colS = NB.render.colStep(page);
    var widthCols = Math.max(4, Math.floor(NB.render.contentWidth(page) / colS) - rc.col);
    var d = S.doc.defaults;
    var b = {
      id: uid(), row: rc.row, col: rc.col, text: '',
      font: d.font, size: d.size, color: d.color,
      bold: !!d.bold, italic: !!d.italic, align: d.align || 'left',
      widthCols: widthCols, lineGap: d.lineGap || 1,
      opacity: d.opacity == null ? 1 : d.opacity, tracking: 0,
 stroke: d.stroke || 0
    };
    page.blocks.push(b);
    return b;
  }

  /* ---------- покажчик ---------- */

  var drag = null;
  var press = null;

  function onPointerDown(e) {
    if (e.button !== 0) return;
 if (S.tool === 'draw') { if (e.preventDefault) e.preventDefault(); hideHint(); beginInk(e); return; }
    if (S.editing) { endEditing(); }
    var p = toPage(e);
    var hit = hitTest(p);
    hideHint();

    if (hit && e.altKey) {
  var Lh = NB.render.layout(mctx, activePage(), hit);
  var liAlt = clamp(Math.floor((p.y - Lh.y - Lh.bo + Lh.adv * 0.5) / Lh.adv), 0, Math.max(0, Lh.lines.length - 1));
  if (Lh.lines.length > 1) {
   pushHistory();
   var mid = splitBlockAt(hit, liAlt);
   if (mid) { render(); startEditing(mid, 0, true); return; }
  }
  startEditing(hit, caretFromPoint(hit, p));
  return;
 }
 if (hit) {
      // ще не знаємо, що це: короткий клік чи перетягування на інший рядок
      press = { b: hit, p: p, caret: caretFromPoint(hit, p), pid: e.pointerId };
      if (S.tool === 'select') selectBlock(hit.id);
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    press = null;
    if (S.tool === 'select') { selectBlock(null); return; }
    var b = createBlockAt(p);
    startEditing(b);
  }

  function startDrag(e, b, p) {
    drag = { b: b, sx: p.x, sy: p.y, row: b.row, col: b.col, moved: false, pid: e.pointerId };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  }

  function onPointerMove(e) {
 if (S.tool === 'draw') { if (inkLive.mode) { if (e.preventDefault) e.preventDefault(); moveInk(e); } return; }
    var p = toPage(e);
    if (press && !drag) {
      var mx = p.x - press.p.x, my = p.y - press.p.y;
      if (Math.abs(mx) + Math.abs(my) > 6) {
        S.selected = press.b.id;
        startDrag(e, press.b, press.p);
        pushHistory();
      }
    }
    if (drag) {
      var page = activePage();
      var dx = p.x - drag.sx, dy = p.y - drag.sy;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) {
        drag.moved = true;
      }
      if (drag.moved) {
        var rowU = NB.render.rowUnit(page), colS = NB.render.colStep(page);
        drag.b.row = Math.max(0, drag.row + Math.round(dy / rowU));
        drag.b.col = Math.max(0, drag.col + Math.round(dx / colS));
        S.guide = { row: drag.b.row, col: drag.b.col };
        canvas.style.cursor = 'grabbing';
        render();
      }
      return;
    }
    var rc = rowColAt(p);
    if (!S.guide || S.guide.row !== rc.row || S.guide.col !== rc.col) {
      S.guide = rc;
      canvas.style.cursor = hitTest(p) ? 'grab' : (S.tool === 'select' ? 'default' : 'text');
      render();
    }
  }

  function onPointerUp() {
 if (S.tool === 'draw') { finishInk(); return; }
    if (drag) {
      if (drag.moved) { S.guide = null; saveSoon(); }
      drag = null; press = null;
      canvas.style.cursor = '';
      render(); sync();
      return;
    }
    if (press) {
      var pr = press; press = null;
      if (S.tool === 'select') { selectBlock(pr.b.id); return; }
      startEditing(pr.b, pr.caret);
    }
  }

  function onPointerLeave() {
    if (S.guide) { S.guide = null; render(); }
  }

  /* ---------- рукописні схеми ---------- */

var inkCanvas = null, inkCtx = null;
var inkLive = { st: null, pre: null, mode: null, erased: false };

function pageInk(page) { return page.ink || (page.ink = []); }

function inkPrefs() {
 var d = S.doc;
 if (!d.ink) d.ink = {};
 if (!d.ink.color) d.ink.color = (d.defaults && d.defaults.color) || PALETTE[0];
 if (!d.ink.w) d.ink.w = 2;
 if (!d.ink.tool) d.ink.tool = 'pen';
 if (!NB.ink.SHAPES[d.ink.shape]) d.ink.shape = 'resistor';
 return d.ink;
}

function inkSeed() { return (Math.random() * 2147483647) | 0; }
function inkRadius() { return 10 / Math.max(0.45, S.zoom); }

function clearInkPreview() {
 if (!inkCtx) return;
 inkCtx.save();
 inkCtx.setTransform(1, 0, 0, 1, 0, 0);
 inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
 inkCtx.restore();
}

function drawInkPreview() {
 clearInkPreview();
 if (inkLive.st) NB.ink.drawStroke(inkCtx, inkLive.st);
}

function beginInk(e) {
 var p = toPage(e);
 var prefs = inkPrefs();
 inkLive.pre = snapshot();
 inkLive.erased = false;
 try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
 if (prefs.tool === 'eraser') {
   inkLive.mode = 'erase';
   eraseInkAt(p);
   return;
 }
 inkLive.mode = 'draw';
 if (prefs.tool === 'shape') {
   inkLive.st = { t: 'f', k: prefs.shape, x1: p.x, y1: p.y, x2: p.x, y2: p.y, c: prefs.color, w: prefs.w, s: inkSeed(), f: (S.doc.defaults && S.doc.defaults.font) || 'Caveat' };
 } else {
   inkLive.st = { t: 'p', pts: [p.x, p.y], c: prefs.color, w: prefs.w, s: inkSeed() };
 }
 drawInkPreview();
}

function moveInk(e) {
 var p = toPage(e);
 if (inkLive.mode === 'erase') { eraseInkAt(p); return; }
 var st = inkLive.st;
 if (!st) return;
 if (st.t === 'p') {
   var pts = st.pts, n = pts.length;
   var dx = p.x - pts[n - 2], dy = p.y - pts[n - 1];
   var step = 1.4 / Math.max(0.45, S.zoom);
   if (dx * dx + dy * dy < step * step) return;
   pts.push(p.x, p.y);
 } else {
   st.x2 = p.x; st.y2 = p.y;
 }
 drawInkPreview();
}

/* короткий клік по фігурі ставить її типового розміру */
function settleShape(st, page) {
 var s = NB.render.size(page);
 var len = Math.sqrt((st.x2 - st.x1) * (st.x2 - st.x1) + (st.y2 - st.y1) * (st.y2 - st.y1));
 if (len >= 10) return;
 var L = NB.ink.defaultLen(st.k);
 var flat = st.k === 'rect' || st.k === 'circle' || st.k === 'axes' || st.k === 'lens';
 var w = Math.min(L, s.w * 0.5);
 var h = flat ? Math.min(w * 0.62, s.h * 0.4) : 0;
 st.x2 = st.x1 + w;
 st.y2 = st.y1 + h;
 if (st.x2 > s.w - 12) { st.x1 -= st.x2 - (s.w - 12); st.x2 = s.w - 12; }
 if (st.y2 > s.h - 12) { st.y1 -= st.y2 - (s.h - 12); st.y2 = s.h - 12; }
}

function finishInk() {
 var page = activePage();
 if (inkLive.mode === 'erase') {
   var changed = inkLive.erased;
   inkLive.mode = null;
   if (changed) { pushHistory(inkLive.pre); sync(); saveSoon(); }
   inkLive.pre = null; inkLive.erased = false;
   return;
 }
 var st = inkLive.st, pre = inkLive.pre;
 inkLive.st = null; inkLive.mode = null; inkLive.pre = null;
 if (!st) { clearInkPreview(); return; }
 if (st.t === 'f') settleShape(st, page);
 pageInk(page).push(st);
 pushHistory(pre);
 render(); sync(); saveSoon();
}

function eraseInkAt(p) {
 var page = activePage();
 var arr = page.ink;
 if (!arr || !arr.length) return;
 var thr = inkRadius(), hitAny = false;
 for (var i = arr.length - 1; i >= 0; i--) {
   if (NB.ink.hit(arr[i], p.x, p.y, thr)) { arr.splice(i, 1); hitAny = true; }
 }
 if (!hitAny) return;
 inkLive.erased = true;
 render();
 saveSoon();
}

function syncInk() {
 if (!S.doc) return;
 var prefs = inkPrefs();
 $$('#inkColors .ink-color').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.color === prefs.color ? 'true' : 'false'); });
 $$('#inkShapes .ink-chip').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.shape === prefs.shape ? 'true' : 'false'); });
 $$('.ink-btn[data-ink]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.ink === prefs.tool ? 'true' : 'false'); });
 var nm = $('#inkShapeName');
 var sh = NB.ink.SHAPES[prefs.shape];
 if (nm && sh) nm.textContent = sh.label;
 var wv = $('#inkW'), wl = $('#inkWVal');
 if (wv) wv.value = String(prefs.w);
 if (wl) wl.textContent = String(prefs.w).replace('.0', '');
 var shp = $('#inkShapes'), shpBtn = $('.ink-btn[data-ink="shape"]');
 if (shpBtn && shp) shpBtn.setAttribute('aria-expanded', shp.hidden ? 'false' : 'true');
}

function buildInkUI() {
 var colors = $('#inkColors');
 if (colors && !colors.children.length) {
   PALETTE.forEach(function (c) {
     var b = document.createElement('button');
     b.type = 'button'; b.className = 'ink-color';
     b.dataset.color = c; b.style.background = c;
     b.title = c; b.setAttribute('aria-label', 'Колір ' + c);
     b.addEventListener('click', function () { inkPrefs().color = c; inkPrefs().tool = 'pen'; syncInk(); });
     colors.appendChild(b);
   });
 }
 var box = $('#inkShapes');
 if (box && !box.children.length) {
   Object.keys(NB.ink.SHAPES).forEach(function (k) {
     var def = NB.ink.SHAPES[k];
     var b = document.createElement('button');
     b.type = 'button'; b.className = 'ink-chip'; b.dataset.shape = k;
     b.title = def.label; b.setAttribute('aria-label', def.label);
     b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + def.icon + '</svg><span>' + def.label + '</span>';
     b.addEventListener('click', function () {
       var pr = inkPrefs(); pr.shape = k; pr.tool = 'shape';
       box.hidden = true;
       syncInk();
     });
     box.appendChild(b);
   });
 }
 $$('.ink-btn[data-ink]').forEach(function (b) {
   b.addEventListener('click', function () {
     var pr = inkPrefs(), want = b.dataset.ink;
     var grid = $('#inkShapes');
     if (want === 'shape') {
       if (pr.tool === 'shape' && grid) grid.hidden = !grid.hidden;
       else { pr.tool = 'shape'; if (grid) grid.hidden = false; }
     } else {
       pr.tool = want;
       if (grid) grid.hidden = true;
     }
     syncInk();
   });
 });
 var wv = $('#inkW');
 if (wv) wv.addEventListener('input', function () {
   inkPrefs().w = parseFloat(this.value) || 2;
   syncInk();
 });
}

/* ---------- сторінки ---------- */


  function buildPageList() {
    var list = $('#pageList');
    list.innerHTML = '';
    var doc = S.doc;
    S.doc.pages.forEach(function (p, i) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'page-item';
      item.setAttribute('aria-current', i === S.doc.active ? 'true' : 'false');
      item.setAttribute('aria-label', 'Сторінка ' + (i + 1));
      var cv = document.createElement('canvas');
      cv.width = 150; cv.height = 212;
      var num = document.createElement('span');
      num.className = 'num'; num.textContent = String(i + 1);
      var del = document.createElement('span');
      del.className = 'del'; del.textContent = '×'; del.title = 'Видалити сторінку';
      del.addEventListener('click', function (ev) { ev.stopPropagation(); deletePage(i); });
      item.appendChild(cv); item.appendChild(num); item.appendChild(del);
      item.addEventListener('click', function () {
        if (doc.active === i) return;
        endEditing();
        doc.active = i; S.selected = null; S.editing = null;
        buildPageList(); render(); sync(); saveSoon();
        drawThumbs();
      });
      list.appendChild(item);
    });
    drawThumbs();
  }

  function deletePage(i) {
    if (S.doc.pages.length === 1) { toast('Має лишитися хоча б одна сторінка'); return; }
    var p = S.doc.pages[i];
    if ((p.blocks.length || (p.bg && p.bg.src) || (p.ink && p.ink.length)) && !window.confirm('Видалити сторінку ' + (i + 1) + '?')) return;
    pushHistory();
    S.doc.pages.splice(i, 1);
    if (S.doc.active >= S.doc.pages.length) S.doc.active = S.doc.pages.length - 1;
    S.selected = null; S.editing = null;
    buildPageList(); render(); sync(); saveSoon();
  }

  function addPage() {
    pushHistory();
    var cur = activePage();
    var p = newPage({ paper: cur.paper === 'blank' ? 'grid' : cur.paper, size: cur.size, cell: cur.cell, line: cur.line });
    if (p.size === 'custom') { p.size = 'a4'; }
    S.doc.pages.push(p);
    S.doc.active = S.doc.pages.length - 1;
    S.selected = null; S.editing = null;
    buildPageList(); render(); sync(); saveSoon();
  }

  function readAsDataURL(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result)); };
      r.onerror = function () { rej(r.error); };
      r.readAsDataURL(file);
    });
  }

  async function addImagePages(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    var added = [];
    for (var i = 0; i < list.length; i++) {
      var file = list[i];
      if (!/^image\//.test(file.type)) continue;
      try {
        var dataUrl = await readAsDataURL(file);
        var img = await NB.render.loadImage(dataUrl);
        var w = img.naturalWidth || 800, h = img.naturalHeight || 1100;
        var pageW = 794;
        var pageH = clamp(Math.round(pageW * h / w), 420, 1600);
        var p = newPage({ paper: 'lined', size: 'custom', w: pageW, h: pageH, marginX: 62, marginY: 58, cell: 18.9, line: 30 });
        p.bg = { src: dataUrl, w: w, h: h, fit: 'cover', rot: 0, scale: 1, dx: 0, dy: 0, opacity: 1, brightness: 1, contrast: 1 };
        p.showRules = false;
        p.marginLine = false;
        S.doc.pages.push(p);
        added.push(p);
      } catch (e) { toast('Не вдалося додати «' + file.name + '»', true); }
    }
    if (!added.length) return;
    pushHistory();
    S.doc.active = S.doc.pages.length - added.length;
    S.selected = null; S.editing = null;
    buildPageList(); render(); sync(); saveSoon();
    hideHint();
    toast('Додано сторінок: ' + added.length);
    setTimeout(function () {
      added.forEach(function (p) {
        try { detectRulesForPage(p, true); } catch (e) {}
      });
      render(); sync(); saveSoon();
    }, 120);
  }

  function preloadPages() {
    var jobs = [];
    S.doc.pages.forEach(function (p) {
      if (p.bg && p.bg.src) jobs.push(NB.render.loadImage(p.bg.src).catch(function () {}));
    });
    return Promise.all(jobs);
  }

  /* ---------- калібрування сітки ---------- */

  function calibrate(page, m) {
    if (!page.bg || !page.bg.src) return false;
    var g = NB.render.bgGeometry(page);
    if (!g) return false;
    if (g.rot === 90 || g.rot === 270) return false;
    var n = m.norm;
    if (!n || !n.lineSpacing) return false;
    var spacing = n.lineSpacing * g.dh;
    if (!(spacing > 8 && spacing < 220)) return false;
    var s = NB.render.size(page);
    var firstY = NB.render.imageToPage(page, 0.5, n.firstLine).y;
    page.line = spacing;
    page.marginY = ((firstY % spacing) + spacing) % spacing;
    if (n.colSpacing) {
      var cell = n.colSpacing * g.dw;
      if (cell > 8 && cell < 120) {
        page.cell = cell;
        var firstX = NB.render.imageToPage(page, n.firstCol, 0.5).x;
        if (firstX > 24 && firstX < s.w * 0.5) page.marginX = Math.round(firstX);
        if (Math.abs(cell - spacing) < Math.max(3, spacing * 0.25) && page.paper === 'lined') page.paper = 'grid';
      }
    }
    if (!(n.colSpacing && n.firstCol) && n.marginX) {
      var mx = NB.render.imageToPage(page, n.marginX, 0.5).x;
      if (mx > 24 && mx < s.w * 0.45) page.marginX = Math.round(mx + 12);
    }
    return true;
  }

  function detectRulesForPage(page, silent) {
    if (!page.bg || !page.bg.src) { if (!silent) toast('Спочатку завантажте сторінку'); return false; }
    var img = NB.render.image(page.bg.src);
    if (!img) return false;
    var m;
    try { m = NB.photo.analyse(img); } catch (e) { if (!silent) toast('Не вдалося проаналізувати фото', true); return false; }
    var ok = calibrate(page, m);
    if (!ok && !silent) toast('Лінійок не знайдено — налаштуйте сітку вручну');
    if (ok && !silent) toast('Сітку підігнано під фото');
    return ok;
  }

  /* ---------- шрифти ---------- */

  function currentFontId() {
    var b = selectedBlock();
    return b ? b.font : S.doc.defaults.font;
  }

 function fitFontSample(sample) {
 if (!sample || !sample.clientWidth) return;
 var fs = 24;
 sample.style.fontSize = fs + 'px';
 while (sample.scrollWidth > sample.clientWidth + 1 && fs > 15) {
 fs -= 1;
 sample.style.fontSize = fs + 'px';
 }
 }

 function fitFontSamples() {
 $$('.font-card .sample').forEach(fitFontSample);
 }

  function buildFontGrid() {
    var grid = $('#fontGrid');
    if (!grid) return;
    var q = ($('#fontSearch') ? $('#fontSearch').value : '').trim().toLowerCase();
    grid.innerHTML = '';
    var fonts = NB.fonts.list().filter(function (f) {
      if (f.system && !NB.fonts.isSystemAvailable(f)) return false;
      if (!q) return true;
      return (f.name + ' ' + (f.hint || '')).toLowerCase().indexOf(q) >= 0;
    });
    fonts.forEach(function (f) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'font-card';
      card.dataset.font = f.id;
      var sample = document.createElement('span');
      sample.className = 'sample';
 var stxt = S.sample || 'Абв 123';
 sample.textContent = stxt.length > 22 ? stxt.slice(0, 21).trim() + '…' : stxt;
      sample.style.fontFamily = NB.fonts.stack(f.family || f.id);
 if (f.oblique) sample.style.fontStyle = 'oblique';
 sample.style.fontSize = '26px';
 var name = document.createElement('span');
      name.className = 'name';
      name.textContent = f.name;
      if (f.hint) {
        var hint = document.createElement('span');
        hint.textContent = '· ' + f.hint;
        name.appendChild(hint);
      }
      if (f.custom) {
        var badge = document.createElement('span');
        badge.className = 'badge'; badge.textContent = 'мій';
        name.appendChild(badge);
      }
      card.appendChild(sample); card.appendChild(name);
      card.addEventListener('click', function () { applyFont(f.id); });
 grid.appendChild(card);
 fitFontSample(sample);
 });
 markActiveFont();
 }


  function markActiveFont() {
    var id = currentFontId();
    $$('.font-card').forEach(function (c) {
      c.setAttribute('aria-pressed', c.dataset.font === id ? 'true' : 'false');
    });
  }

 function applyFont(id) {
 var b = selectedBlock();
 pushHistory();
 S.doc.defaults.font = id;
 if (b) {
 b.font = id;
 toast('Шрифт «' + NB.fonts.get(id).name + '» — для виділеного тексту');
 } else {
 toast('Шрифт «' + NB.fonts.get(id).name + '» — для нового тексту. Виберіть напис, щоб змінити наявний.');
 }
 NB.fonts.ensure([id]).then(function () { render(); markActiveFont(); saveSoon(); });
 markActiveFont();
 render();
 saveSoon();
 }

  /* ---------- фото ---------- */

  var lastPhoto = null;

  async function handlePhotoFile(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Потрібне зображення', true); return; }
    try {
      var url = await readAsDataURL(file);
      var img = await NB.render.loadImage(url);
      var m = NB.photo.analyse(img);
      lastPhoto = { url: url, img: img, m: m };
      showPhotoResult(m, url);
    } catch (e) {
      toast('Не вдалося прочитати фото', true);
    }
  }

  function styleLabel(w) {
    if (w < 1.1) return 'тонке';
    if (w < 2.2) return 'середнє';
    if (w < 3.1) return 'насичене';
    return 'жирне';
  }

 function photoSize(m) {
 var page = activePage();
 var sheet = NB.render.size(page);
 var bodyPx = (m.norm && m.norm.body ? m.norm.body : m.bodyHeight / m.height) * sheet.h;
 return clamp(Math.round(bodyPx / 0.5), 8, 120);
 }

  function showPhotoResult(m, url) {
    var box = $('#photoResult');
    box.innerHTML = '';
    box.style.display = 'flex';

    if (!m.ok) {
      var p = document.createElement('p');
      p.className = 'hint';
      p.textContent = 'На фото не знайдено письма. Спробуйте світлину з чіткішим контрастом.';
      box.appendChild(p);
      return;
    }

    var card = document.createElement('div');
    card.className = 'card';
    if (m.preview) {
      var im = document.createElement('img');
      im.src = m.preview; im.className = 'photo-preview'; im.alt = 'Фрагмент письма';
      card.appendChild(im);
    }
    var inkRow = document.createElement('div');
    inkRow.className = 'row';
    var chip = document.createElement('span');
    chip.className = 'inkchip';
    chip.style.background = m.color;
    var inkLabel = document.createElement('span');
    inkLabel.style.flex = '1';
    inkLabel.style.fontSize = '12px';
    inkLabel.textContent = 'колір пасти ' + m.color;
    var inkBtn = document.createElement('button');
    inkBtn.className = 'btn sm';
    inkBtn.textContent = 'Взяти';
    inkBtn.addEventListener('click', function () {
      var b = selectedBlock();
      pushHistory();
      if (b) b.color = m.color; else S.doc.defaults.color = m.color;
      render(); sync(); saveSoon();
      toast('Колір пасти взято з фото');
    });
    inkRow.appendChild(chip); inkRow.appendChild(inkLabel); inkRow.appendChild(inkBtn);
    card.appendChild(inkRow);

    var stats = document.createElement('div');
    stats.className = 'kv';
    stats.innerHTML = '<span>нахил</span><b>' + Math.round(m.slant) + '°</b>';
    card.appendChild(stats);
    var stats2 = document.createElement('div');
    stats2.className = 'kv';
    stats2.innerHTML = '<span>натиск</span><b>' + styleLabel(m.weight) + '</b>';
    card.appendChild(stats2);
    var stats3 = document.createElement('div');
    stats3.className = 'kv';
    stats3.innerHTML = '<span>зв’язність літер</span><b>' + Math.round(m.cursive * 100) + '%</b>';
    card.appendChild(stats3);
    box.appendChild(card);

    var title = document.createElement('div');
    title.className = 'panel-title';
    title.textContent = 'Схожі шрифти';
    box.appendChild(title);

    var ranked = NB.fonts.rank(m);
    ranked.forEach(function (r, idx) {
      var row = document.createElement('div');
      row.className = 'match';
      var sample = document.createElement('span');
      sample.className = 'sample';
      sample.style.fontFamily = NB.fonts.stack(r.font.family || r.font.id);
      sample.textContent = S.sample || 'Абв 123';
      var meta = document.createElement('span');
      meta.className = 'meta';
      var nm = document.createElement('b');
      nm.textContent = r.font.name;
      var pct = document.createElement('span');
      pct.className = 'pct';
      pct.textContent = idx === 0 ? 'найближчий' : 'схожий';
      meta.appendChild(nm); meta.appendChild(pct);
      var btn = document.createElement('button');
      btn.className = 'btn sm' + (idx === 0 ? ' primary' : '');
      btn.textContent = 'Обрати';
      btn.addEventListener('click', function () { applyFont(r.font.id); });
      row.appendChild(sample); row.appendChild(meta); row.appendChild(btn);
      box.appendChild(row);
    });

    var note = document.createElement('p');
    note.className = 'hint';
    note.textContent = 'Точний шрифт із фото визначити неможливо — ми підбираємо найближчий за характером письма.';
    box.appendChild(note);

    var sizeBtn = document.createElement('button');
    sizeBtn.className = 'btn sm';
    sizeBtn.textContent = '↕ Підігнати розмір під фото';
    sizeBtn.addEventListener('click', function () {
 var page = activePage();
 var sheet = NB.render.size(page);
 var bodyPx = (m.norm && m.norm.body ? m.norm.body : m.bodyHeight / m.height) * sheet.h;
 var size = clamp(Math.round(bodyPx / 0.5), 8, 120);
      var b = selectedBlock();
      pushHistory();
      if (b) { b.size = size; } else { S.doc.defaults.size = size; }
      render(); sync(); saveSoon();
      toast('Розмір тексту: ' + size + ' px');
    });
    box.appendChild(sizeBtn);

    if (m.rules && m.rules.lines) {
      var mmVal = Math.round(m.norm.lineSpacing * 297);
      var rinfo = document.createElement('p');
      rinfo.className = 'hint';
      rinfo.textContent = 'Знайдено лінійку: крок ≈ ' + mmVal + ' мм, ліній ' + m.rules.lines.count + '.';
      box.appendChild(rinfo);
    }

    var mk = document.createElement('button');
 var myBtn = document.createElement('button');
 myBtn.className = 'btn sm primary';
 myBtn.textContent = '＋ Додати як шрифт «Мій почерк»';
 myBtn.addEventListener('click', function () {
 var entry = NB.fonts.addFromPhoto(m, ranked[0] ? ranked[0].font.id : null);
 var size = photoSize(m);
 pushHistory();
 S.doc.customFonts = S.doc.customFonts || [];
 S.doc.customFonts.push({ id: entry.id, name: entry.id, my: true, family: entry.family, baseFont: entry.baseFont, hint: entry.hint, slant: entry.slant, weight: entry.weight, style: entry.style, spacing: entry.spacing, oblique: !!entry.oblique });
 applyFont(entry.id);
 var b = selectedBlock();
 if (b) { b.color = m.color; b.size = size; } else { S.doc.defaults.color = m.color; S.doc.defaults.size = size; }
 buildFontGrid();
 render(); sync(); saveSoon();
 toast('Шрифт «' + entry.id + '» додано у список шрифтів');
 var ft = document.querySelector('.tab[data-tab=font]');
 if (ft) ft.click();
 setTimeout(function () {
 var card = document.querySelector('.font-card[data-font="' + entry.id + '"]');
 if (card) card.scrollIntoView({ block: 'center' });
 }, 80);
 });
 box.appendChild(myBtn);

 var contBtn = document.createElement('button');
 contBtn.className = 'btn sm';
 contBtn.textContent = '✍ Продовжити писати на цій сторінці';
 contBtn.addEventListener('click', function () { continueOnPhoto(url, m); });
 box.appendChild(contBtn);

    mk.className = 'btn sm primary';
    mk.textContent = '＋ Зробити це фото сторінкою';
    mk.addEventListener('click', function () { addPageFromPhoto(url, m); });
    box.appendChild(mk);
  }

  async function addPageFromPhoto(url, m) {
    var img = await NB.render.loadImage(url);
    var w = img.naturalWidth || 800, h = img.naturalHeight || 1100;
    var pageW = 794;
    var pageH = clamp(Math.round(pageW * h / w), 420, 1600);
    pushHistory();
    var p = newPage({ paper: 'lined', size: 'custom', w: pageW, h: pageH, marginX: 62, marginY: 58, cell: 18.9, line: 30 });
    p.bg = { src: url, w: w, h: h, fit: 'cover', rot: 0, scale: 1, dx: 0, dy: 0, opacity: 1, brightness: 1, contrast: 1 };
    p.showRules = false; p.marginLine = false;
    calibrate(p, m);
    S.doc.pages.push(p);
    S.doc.active = S.doc.pages.length - 1;
    S.selected = null; S.editing = null;
    buildPageList(); render(); sync(); saveSoon();
    toast('Фото додано як сторінку');
  }

  /* ---------- Аішка: папір і письмо з фото ---------- */

  function penWord(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return 'чорна паста';
    var n = parseInt(m[1], 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn < 20) return mx < 76 ? 'чорна паста' : (mx < 150 ? 'сіра паста' : 'світла паста');
    if (b >= r && b >= g) return (b - Math.max(r, g) > 26) ? 'синя паста' : 'фіолетова паста';
    if (r >= g && r >= b) return (g > b + 24) ? 'коричнева паста' : (b > g + 30 ? 'малинова паста' : 'червона паста');
    if (g >= r && g >= b) return 'зелена паста';
    return 'темна паста';
  }

  function mmLabel(px) {
    var v = Math.round(NB.render.pxToMm(px) * 10) / 10;
    return String(v).replace('.', ',');
  }

  function paperWord(p) {
    if (p.paper === 'grid') return 'клітинка ' + mmLabel(p.cell) + ' мм';
    if (p.paper === 'lined') return 'лінійка ' + mmLabel(p.line) + ' мм';
    if (p.paper === 'dots') return 'крапки ' + mmLabel(p.cell) + ' мм';
    return 'чистий папір';
  }

  function photoThumb(img) {
    try {
      var max = 72;
      var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      var k = Math.min(1, max / Math.max(iw, ih));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(iw * k));
      c.height = Math.max(1, Math.round(ih * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.74);
    } catch (e) { return null; }
  }

  function photoStyleUI() {
    if (!aiStyleRow) return;
    var st = S.doc && S.doc.photoStyle;
    if (!st) {
      aiStyleRow.hidden = true;
      if (aiStyleBtn) aiStyleBtn.classList.remove('on');
      return;
    }
    if (aiStyleThumb) {
      if (st.thumb) aiStyleThumb.src = st.thumb; else aiStyleThumb.removeAttribute('src');
    }
    if (aiStyleTxt) aiStyleTxt.textContent = st.title || 'стиль із фото';
    aiStyleRow.hidden = false;
    if (aiStyleBtn) aiStyleBtn.classList.add('on');
  }

  function photoStyleClear() {
    if (!S.doc.photoStyle) return;
    pushHistory();
    S.doc.photoStyle = null;
    photoStyleUI();
    render(); sync(); saveSoon();
    toast('Стиль із фото прибрано');
    aiBubble('ai', 'Прибрала стиль із фото. Пишу як зазвичай.');
  }

  /* фото стає папером, якщо на ньому майже немає письма */
  function photoLooksBlank(m) {
    if (!m) return false;
    if (!m.ok) return true;
    if (m.textRatio != null) return m.textRatio < 0.003;
    return !!(m.norm && m.norm.lineSpacing && m.inkRatio != null && m.inkRatio < 0.006);
  }

  function aiStylePenToDoc(st) {
    S.doc.defaults.font = st.font || S.doc.defaults.font;
    S.doc.defaults.color = st.color || S.doc.defaults.color;
    S.doc.defaults.size = clamp(st.size || S.doc.defaults.size || 26, 6, 160);
    S.doc.defaults.stroke = clamp(st.stroke || 0, 0, 2);
    S.doc.hand = S.doc.hand || { link: true, live: 0.4 };
    S.doc.hand.live = clamp(Math.max(S.doc.hand.live == null ? 0.4 : S.doc.hand.live, st.live || 0.55), 0, 1);
    NB.render.setHand(S.doc.hand);
  }

  function aiStyleNewPage(st, base) {
    var p = newPage();
    if (base) {
      ['paper', 'size', 'w', 'h', 'cell', 'line', 'marginX', 'marginY', 'marginRight', 'ruleColor', 'ruleW', 'marginLine', 'rulesOverBg', 'paperColor'].forEach(function (k) { if (base[k] !== undefined) p[k] = base[k]; });
      p.showRules = base.showRules;
      p.bg = JSON.parse(JSON.stringify(base.bg));
    } else {
      var sz = NB.render.size(activePage());
      p.size = 'custom'; p.w = sz.w; p.h = sz.h;
      p.paper = st.paper || 'lined';
      var row = st.lineSpacing ? clamp(Math.round(st.lineSpacing * sz.h), 16, 80) : 30;
      p.line = row;
      p.cell = st.colSpacing ? clamp(Math.round(st.colSpacing * sz.w), 14, 80) : row;
      if (st.firstLine) p.marginY = clamp(Math.round(st.firstLine * sz.h) - p.line, 0, Math.round(sz.h * 0.4));
      if (st.marginX) p.marginX = clamp(Math.round(st.marginX * sz.w) + 12, 24, Math.round(sz.w * 0.45));
      p.showRules = true;
    }
    p.photoStyle = st.id;
    p.blocks = [];
    return p;
  }

  function aiStyledPageAgain(fromUser) {
    var st = S.doc.photoStyle;
    if (!st) {
      if (fromUser) aiBubble('ai', 'Спершу натисніть 📷 біля поля вводу й дайте фото сторінки — я візьму звідти папір і письмо.');
      return false;
    }
    var base = null, i;
    for (i = 0; i < S.doc.pages.length; i++) {
      var pg = S.doc.pages[i];
      if (pg.photoStyle === st.id && pg.bg && pg.bg.src) base = pg;
    }
    pushHistory();
    var p = aiStyleNewPage(st, base);
    S.doc.pages.splice(S.doc.active + 1, 0, p);
    S.doc.active += 1;
    S.selected = null; S.editing = null;
    aiStylePenToDoc(st);
    buildPageList(); render(); sync(); saveSoon();
    if (fromUser) aiBubble('ai', 'Додала ще одну сторінку в тому ж стилі — ' + (st.title || 'як на фото') + '. Диктуйте текст.');
    return true;
  }

  async function aiStyleFromPhoto(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Потрібне зображення', true); return; }
    var url, img, m;
    try {
      url = await readAsDataURL(file);
      img = await NB.render.loadImage(url);
      m = NB.photo.analyse(img);
    } catch (e) { toast('Не вдалося прочитати фото', true); return; }

    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var photoPaper = photoLooksBlank(m);
    var paper = 'lined';
    if (m.rules && m.rules.lines) paper = (m.rules.cols && m.rules.cols.spacing) ? 'grid' : 'lined';
    if (photoPaper && !(m.rules && m.rules.lines)) paper = 'blank';

    pushHistory();
    var host = activePage();
    var w = 794, h = 1123;
    if (photoPaper) {
      h = clamp(Math.round(w * ih / iw), 420, 1600);
    } else {
      var hs = NB.render.size(host);
      w = Math.round(hs.w); h = Math.round(hs.h);
    }
    var p = newPage({ paper: paper, size: photoPaper ? 'custom' : host.size, w: w, h: h, marginX: 75, marginY: 64, marginRight: 46, cell: 18.9, line: 30 });
    p.w = w; p.h = h;
    if (photoPaper) {
      p.bg = { src: url, w: iw, h: ih, fit: 'cover', rot: 0, scale: 1, dx: 0, dy: 0, opacity: 1, brightness: 1, contrast: 1 };
      p.showRules = false; p.marginLine = false;
      try { calibrate(p, m); } catch (e) {}
      if (!(p.line > 12 && p.line < 90)) p.line = 30;
      else p.marginY += p.line; // писати з першої лінійки фото, а не з проміжку над нею
    } else if (m.norm && m.norm.lineSpacing) {
      p.line = clamp(Math.round(m.norm.lineSpacing * h), 16, 80);
      if (paper === 'grid') p.cell = clamp(Math.round(m.norm.colSpacing ? m.norm.colSpacing * w : p.line), 14, 80);
      if (m.norm.firstLine) p.marginY = clamp(Math.round(m.norm.firstLine * h) - p.line, 0, Math.round(h * 0.4));
      if (m.norm.marginX) p.marginX = clamp(Math.round(m.norm.marginX * w) + 12, 24, Math.round(w * 0.45));
    }

    var sheet = NB.render.size(p);
    var lettered = m.ok && !photoPaper;
    var bodyPx = lettered && m.norm && m.norm.body ? m.norm.body * sheet.h : 0;
    var fsize = bodyPx > 0 ? clamp(Math.round(bodyPx / 0.5), 8, 120) : clamp(Math.round(S.doc.defaults.size || 26), 8, 120);
    var color = lettered && m.color ? m.color : (S.doc.defaults.color || '#1f3a6e');
    var font = null;
    if (lettered) { try { var ranked = NB.fonts.rank(m); if (ranked && ranked[0]) font = ranked[0].font.id; } catch (e) {} }
    var stroke = lettered ? clamp(Math.round((m.weight || 0) * 35) / 100, 0, 1.6) : 0;
    var live = photoPaper ? 0.55 : 0.72;
    var st = {
      id: 'ps' + Date.now().toString(36),
      title: '',
      pen: penWord(color),
      color: color,
      font: font || S.doc.defaults.font || 'Caveat',
      size: fsize,
      stroke: stroke,
      live: live,
      paper: p.paper,
      lineSpacing: m.norm ? m.norm.lineSpacing : null,
      colSpacing: m.norm ? m.norm.colSpacing : null,
      firstLine: m.norm ? m.norm.firstLine : null,
      marginX: m.norm ? m.norm.marginX : null,
      paperMode: photoPaper ? 'photo' : 'clean',
      slant: lettered ? Math.round(m.slant) : null,
      thumb: photoThumb(img),
      at: Date.now()
    };
    st.title = [st.pen, photoPaper ? 'папір із фото' : paperWord(p), st.slant != null ? 'нахил ' + st.slant + '°' : ''].filter(Boolean).join(' · ');
    p.photoStyle = st.id;

    S.doc.pages.splice(S.doc.active + 1, 0, p);
    S.doc.active += 1;
    S.selected = null; S.editing = null;
    aiStylePenToDoc(st);
    S.doc.photoStyle = st;
    photoStyleUI();
    buildPageList(); render(); sync(); saveSoon();
    toast('Сторінку в стилі фото створено');

    var hi = 'Бачу: ' + st.title + '. ';
    hi += photoPaper ? 'Беру цей папір як фон сторінки. ' : 'Папір — чистий, письмо — як на фото. ';
    hi += 'Живість письма ' + Math.round(S.doc.hand.live * 100) + '% — не ідеально рівно, як від руки. ';
    hi += 'Диктуйте текст — і я напишу його на цій сторінці.';
    if (!S.doc.hand.link) hi += ' Увімкніть «Зв’язки літер», щоб літери злипалися, як у рукописі.';
    aiBubble('ai', hi);
  }

  /* ---------- інспектор ---------- */

  function sync() {
    if (!S.ready) return;
    var page = activePage();
    var b = selectedBlock();
    updateToolbar();
    $('#chkLink').checked = S.doc.hand.link !== false;
    var liveVal = Math.round((S.doc.hand.live == null ? 0.4 : S.doc.hand.live) * 100);
    $('#rLive').value = liveVal;
    $('#valLive').textContent = liveVal + '%';

    var fmt = $('#inFormat');
    var customOpt = fmt.querySelector('option[value=custom]');
    if (page.size === 'custom') {
      if (!customOpt) { customOpt = document.createElement('option'); customOpt.value = 'custom'; customOpt.textContent = 'за сторінкою'; fmt.appendChild(customOpt); }
      fmt.value = 'custom';
    } else {
      if (customOpt) customOpt.remove();
      fmt.value = page.size;
    }

    $$('#paperSeg button').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.dataset.paper === page.paper ? 'true' : 'false');
    });

    var isGrid = page.paper === 'grid' || page.paper === 'dots';
    $('#lblCell').textContent = page.paper === 'lined' ? 'Міжряддя' : (page.paper === 'blank' ? 'Крок рядків' : 'Клітинка');
    var unitPx = isGrid ? page.cell : page.line;
    $('#rCell').value = String(NB.render.pxToMm(unitPx).toFixed(1));
    $('#valCell').textContent = (NB.render.pxToMm(unitPx)).toFixed(1) + ' мм';

    $('#rRuleW').value = page.ruleW;
    $('#valRule').textContent = page.ruleW + ' px';
    $('#inRuleColor').value = page.ruleColor;
    $('#chkRules').checked = page.showRules !== false;
    $('#chkMargin').checked = !!page.marginLine;
    $('#rMarginX').value = String(NB.render.pxToMm(page.marginX).toFixed(1));
    $('#rMarginY').value = String(NB.render.pxToMm(page.marginY).toFixed(1));
    $('#valMargins').textContent = NB.render.pxToMm(page.marginX).toFixed(0) + ' / ' + NB.render.pxToMm(page.marginY).toFixed(0) + ' мм';

    var hasBg = !!(page.bg && page.bg.src);
    $('#bgControls').style.display = hasBg ? 'flex' : 'none';
    $('#btnBgClear').disabled = !hasBg;
    $('#bgHint').textContent = hasBg ? 'Фото сторінки завантажено.' : 'Фото або скан сторінки стане тлом — текст ляже поверх.';
    if (hasBg) {
      $('#selBgFit').value = page.bg.fit || 'cover';
      $('#selBgRot').value = String(page.bg.rot || 0);
      $('#rBgBright').value = String(Math.round((page.bg.brightness || 1) * 100));
      $('#valBright').textContent = Math.round((page.bg.brightness || 1) * 100) + '%';
      $('#rBgContrast').value = String(Math.round((page.bg.contrast || 1) * 100));
      $('#valContrast').textContent = Math.round((page.bg.contrast || 1) * 100) + '%';
      $('#rBgOpacity').value = String(Math.round((page.bg.opacity == null ? 1 : page.bg.opacity) * 100));
      $('#valBgOp').textContent = Math.round((page.bg.opacity == null ? 1 : page.bg.opacity) * 100) + '%';
      $('#chkRulesOverBg').checked = !!page.rulesOverBg;

    }

    $('#textEmpty').style.display = b ? 'none' : 'flex';
    $('#textControls').style.display = b ? 'flex' : 'none';
    if (b) {
      $('#inRow').value = b.row;
      $('#inCol').value = b.col;
      $('#valPos').textContent = 'рядок ' + (b.row + 1) + ' · відступ ' + b.col;
      $('#rSize').value = b.size;
      $('#valSize').textContent = Math.round(b.size) + ' px';
      $('#rGap').value = b.lineGap || 1;
      $('#valGap').textContent = (b.lineGap || 1).toFixed(2).replace(/0$/, '');
      $('#rWidth').value = b.widthCols || 20;
      $('#valWidth').textContent = Math.round((b.widthCols || 20) * NB.render.colStep(page)) + ' px';
      $('#inColor').value = b.color;
      $('#rStroke').value = (b.stroke || 0);
 $('#valStroke').textContent = (b.stroke || 0).toFixed(1) + ' px';
 $('#rOpacity').value = Math.round((b.opacity == null ? 1 : b.opacity) * 100);
      $('#valOpacity').textContent = Math.round((b.opacity == null ? 1 : b.opacity) * 100) + '%';
      $('#btnBold').setAttribute('aria-pressed', b.bold ? 'true' : 'false');
      $('#btnItalic').setAttribute('aria-pressed', b.italic ? 'true' : 'false');
      $$('#alignSeg button').forEach(function (x) { x.setAttribute('aria-pressed', (b.align || 'left') === x.dataset.align ? 'true' : 'false'); });
      $$('#swatches button').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.color.toLowerCase() === String(b.color).toLowerCase() ? 'true' : 'false'); });
    }
    markActiveFont();
  }

  function updateToolbar() {
 syncInk();
    var b = selectedBlock();
    $('#undo').disabled = !S.history.length;
    $('#redo').disabled = !S.future.length;
    $('#duplicate').disabled = !b;
    $('#deleteBlock').disabled = !b;
    $$('.tool').forEach(function (t) { t.setAttribute('aria-pressed', t.dataset.tool === S.tool ? 'true' : 'false'); });
    $('#zoomLabel').textContent = Math.round(S.zoom * 100) + '%';
  }

  function withBlock(fn) {
    var b = selectedBlock();
    if (!b) return;
    pushHistory();
    fn(b);
    render(); sync(); saveSoon();
  }

  function applyBlock(fn) {
    var b = selectedBlock();
    if (!b) return;
    fn(b);
    render(); saveSoon();
  }

  /* ---------- допоміжне ---------- */

  var toastTimer = null;
  function toast(msg, isErr) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast' + (isErr ? ' err' : ''); }, 2600);
  }

 function updateEmptyHint() {
 var box = $('#stageEmpty');
 if (!box || !S.doc) return;
 var page = S.doc.pages[S.doc.active];
 var empty = !!(page && (!page.blocks || !page.blocks.length) && !(page.ink && page.ink.length) && !S.editing);
 box.hidden = !empty || S.hideHint;
 }

 // продовжити писати на скані: фото стає сторінкою, шрифт і паста — з фото
 async function continueOnPhoto(url, m) {
 await addPageFromPhoto(url, m);
 var page = activePage();
 var d = S.doc.defaults;
 var ranked = NB.fonts.rank(m);
 var mine = (S.doc.customFonts || []).filter(function (f) { return f.my; })[0];
 d.font = mine ? mine.id : (ranked[0] ? ranked[0].font.id : d.font);
 d.color = m.color;
 d.size = photoSize(m);
 d.lineGap = 1;
 d.stroke = Math.max(0.2, Math.min(1.4, (m.weight - 1.1) * 0.9));
 var rowU = NB.render.rowUnit(page);
 var yEnd = page.marginY + rowU * 3;
 if (m.ink && m.ink.y1) {
 var pt = NB.render.imageToPage(page, 0.5, m.ink.y1 / m.height);
 if (pt) yEnd = pt.y;
 }
 var row = Math.max(0, Math.round((yEnd - page.marginY) / rowU) + 1);
 var sheetH = NB.render.size(page).h;
 var maxRow = Math.max(1, Math.floor((sheetH - page.marginY - rowU) / rowU));
 if (row >= maxRow) {
 // на скані вже не лишилось місця — продовжуємо на наступній сторінці
 var np = newPage({ paper: page.paper, size: page.size, w: page.w, h: page.h, cell: page.cell, line: page.line, marginX: page.marginX, marginY: page.marginY });
 np.blocks = [];
 S.doc.pages.splice(S.doc.active + 1, 0, np);
 S.doc.active = S.doc.active + 1;
 page = np;
 row = 1;
 }
 var colS = NB.render.colStep(page);
 var b = {
 id: uid(), row: row, col: 0, text: '',
 font: d.font, size: d.size, color: d.color,
 bold: false, italic: false, align: 'left',
 widthCols: Math.max(4, Math.floor(NB.render.contentWidth(page) / colS)),
 lineGap: 1, opacity: 1, tracking: 0, stroke: d.stroke
 };
 page.blocks.push(b);
 S.selected = b.id; S.editing = null;
 buildPageList(); render(); sync(); saveSoon();
 startEditing(b);
 toast('Продовжуйте писати — шрифт і колір пасти вже з фото');
 }



  
/* ---------- Аішка: помічниця з письма ---------- */

var aiDock = null, aiFab = null, aiLog = null, aiInput = null, aiChips = null;
var aiStyleRow = null, aiStyleBtn = null, aiStyleThumb = null, aiStyleTxt = null;
var aiState = { greeted: false, busy: false };

function aiPlural(n, one, few, many) {
 var n10 = n % 10, n100 = n % 100;
 if (n10 === 1 && n100 !== 11) return one;
 if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
 return many;
}

function aiCtx() {
 return { pages: S.doc.pages, active: S.doc.active, selected: S.selected, defaults: S.doc.defaults, fonts: NB.fonts.list(), hand: S.doc.hand, photoStyle: S.doc.photoStyle || null };
}

function aiBubble(who, text) {
 if (!aiLog) return null;
 var el = document.createElement('div');
 el.className = 'ai-msg ' + (who === 'me' ? 'me' : 'ai');
 var shown = String(text == null ? '' : text);
 if (who === 'me' && shown.length > 260) shown = shown.slice(0, 257) + '…';
 el.textContent = shown;
 aiLog.appendChild(el);
 aiLog.scrollTop = aiLog.scrollHeight;
 return el;
}

function aiTyping(on) {
 if (!aiLog) return;
 var t = aiLog.querySelector('.ai-typing');
 if (on) {
 if (t) return;
 t = document.createElement('div');
 t.className = 'ai-msg ai ai-typing';
 t.innerHTML = '<span></span><span></span><span></span>';
 aiLog.appendChild(t);
 aiLog.scrollTop = aiLog.scrollHeight;
 } else if (t) {
 t.remove();
 }
}

function aiAutoGrow() {
 if (!aiInput) return;
 aiInput.style.height = 'auto';
 aiInput.style.height = Math.min(96, aiInput.scrollHeight) + 'px';
}

function aiBuildChips() {
 if (!aiChips || aiChips.childElementCount) return;
 if (!NB.ai || !NB.ai.chips) return;
 NB.ai.chips.forEach(function (c) {
 var b = document.createElement('button');
 b.type = 'button'; b.className = 'ai-chip'; b.textContent = c;
 b.addEventListener('click', function () { aiSendText(c); });
 aiChips.appendChild(b);
 });
}

function aiOpenPanel(open) {
 if (!aiDock) return;
 aiDock.hidden = !open;
 if (aiFab) aiFab.classList.toggle('on', !!open);
 if (!open) return;
 if (!aiState.greeted) {
 aiState.greeted = true;
 var hello = NB.ai.intro + '\n\nНадиктуйте текст — і я напишу його на сторінці. Або скажіть, що змінити: колір, розмір, товщину, шрифт.';
 if (!NB.ai.online()) hello += '\n\nЩоб я думала сама, а не лише за шаблонами, вставте свій ключ Google AI Studio — кнопка ⚙ угорі.';
 aiBubble('ai', hello);
 aiBuildChips();
 }
 setTimeout(function () { try { aiInput.focus(); } catch (e) {} }, 40);
}

function aiFindPageOf(id) {
 for (var i = 0; i < S.doc.pages.length; i++) {
 var bs = S.doc.pages[i].blocks || [];
 for (var j = 0; j < bs.length; j++) if (bs[j].id === id) return { page: S.doc.pages[i], block: bs[j], index: i };
 }
 return null;
}

function aiBlocksFor(target) {
 var page = activePage(), out = [];
 function add(b) { if (b && out.indexOf(b) < 0) out.push(b); }
 if (target === 'selection') add(selectedBlock());
 else if (target === 'last') { var bs = page.blocks || []; if (bs.length) add(bs[bs.length - 1]); }
 else if (target === 'all') S.doc.pages.forEach(function (p) { (p.blocks || []).forEach(add); });
 else (page.blocks || []).forEach(add);
 return out;
}

function aiTargetBlock(target) {
 var list = aiBlocksFor(target || 'last');
 return list.length ? list[list.length - 1] : null;
}

function aiWriteBlock(op) {
 var page = S.doc.pages[op.page];
 if (!page) return null;
 var st = op.style || {};
 var b = {
 id: uid(), row: Math.max(0, op.row || 0), col: Math.max(0, op.col || 0), text: String(op.text || ''),
 font: st.font, size: st.size, color: st.color,
 bold: !!st.bold, italic: !!st.italic, align: st.align || 'left',
 widthCols: st.widthCols || 20, lineGap: st.lineGap || 1,
 opacity: st.opacity == null ? 1 : st.opacity, tracking: st.tracking || 0,
 stroke: st.stroke || 0
 };
 page.blocks.push(b);
 S.selected = b.id;
 S.editing = null;
 return b;
}

function aiInsertPage(op) {
 var from = S.doc.pages[op.from != null ? op.from : S.doc.active] || S.doc.pages[0];
 var p = newPage({ paper: op.paper || from.paper, size: from.size, cell: from.cell, line: from.line });
 var fsz = NB.render.size(from);
 p.w = fsz.w; p.h = fsz.h;
 p.marginX = from.marginX; p.marginY = from.marginY;
 p.showRules = from.showRules; p.ruleColor = from.ruleColor; p.ruleW = from.ruleW;
 p.marginLine = from.marginLine; p.bg = { src: null };
 var at = op.at == null ? S.doc.pages.length : clamp(op.at, 0, S.doc.pages.length);
 S.doc.pages.splice(at, 0, p);
 if (op.activate) S.doc.active = at;
 return p;
}

function aiApplyStyle(op) {
 var list = aiBlocksFor(op.target);
 var pr = op.props || {};
 list.forEach(function (b) {
 if (pr.color) b.color = pr.color;
 if (pr.font) b.font = pr.font;
 if (pr.align) b.align = pr.align;
 if (pr.size) b.size = clamp(pr.size, 6, 160);
 if (pr.sizeMul) b.size = clamp(Math.round(b.size * pr.sizeMul), 6, 160);
 if (pr.stroke != null) b.stroke = clamp(pr.stroke, 0, 2);
 if (pr.strokeDelta) b.stroke = clamp((b.stroke || 0) + pr.strokeDelta, 0, 2);
 if (typeof pr.italic === 'boolean') b.italic = pr.italic;
 if (typeof pr.bold === 'boolean') b.bold = pr.bold;
 });
 return list.length;
}

function aiExport(kind) {
 if (kind === 'json') exportProject();
 else if (kind === 'pdf') printPages();
 else exportPng();
}

function aiSummary(res) {
 var out = [];
 if (res.headings) out.push('Написала ' + (res.headings > 1 ? res.headings + ' ' + aiPlural(res.headings, 'заголовок', 'заголовки', 'заголовків') : 'заголовок') + ' на сторінці ' + (S.doc.active + 1) + '.');
 if (res.written) out.push('Написала ' + res.written + ' ' + aiPlural(res.written, 'абзац', 'абзаци', 'абзаців') + ' на сторінці ' + (S.doc.active + 1) + '.');
 if (res.pages) out.push('Додала ' + res.pages + ' ' + aiPlural(res.pages, 'сторінку', 'сторінки', 'сторінок') + '.');
 if (res.styled) out.push('Оновила ' + res.styled + ' ' + aiPlural(res.styled, 'напис', 'написи', 'написів') + '.');
 if (res.handed) out.push('Пожвавила письмо — не ідеально рівно, як від руки.');
 return out.join(' ');
}

function aiExecute(plan, done) {
 if (!plan || !plan.length) { if (done) done(''); return; }
 var isHist = plan.length === 1 && (plan[0].op === 'undo' || plan[0].op === 'redo');
 if (!isHist) pushHistory();
 var res = { written: 0, headings: 0, pages: 0, styled: 0 };
 var i = 0;
 function step() {
 var budget = 3;
 while (i < plan.length && budget-- > 0) {
 var op = plan[i++];
 if (op.op === 'write' && op.text != null && !op.style) {
  var sub = NB.ai.planText(S.doc, String(op.text), { heading: !!op.heading, page: op.page });
  plan = plan.slice(0, i - 1).concat(sub, plan.slice(i));
  i -= 1;
  continue;
 }
 if (op.op === 'write') {
 if (aiWriteBlock(op)) { if (op.heading) res.headings++; else res.written++; }
 }
 else if (op.op === 'newPage') { aiInsertPage(op); res.pages++; }
 else if (op.op === 'focus') { S.doc.active = clamp(op.page, 0, S.doc.pages.length - 1); }
 else if (op.op === 'goto') { S.doc.active = clamp(op.page - 1, 0, S.doc.pages.length - 1); S.selected = null; }
 else if (op.op === 'style') { res.styled += aiApplyStyle(op); }
 else if (op.op === 'move') {
 var mb = aiTargetBlock(op.target);
 if (mb) { mb.row = Math.max(0, mb.row + (op.rows || 0)); mb.col = Math.max(0, mb.col + (op.cols || 0)); }
 }
 else if (op.op === 'duplicate') {
 var db = aiTargetBlock(op.target);
 if (db) {
 var cp = JSON.parse(JSON.stringify(db));
 cp.id = uid(); cp.row = db.row + 1;
 var host = aiFindPageOf(db.id);
 if (host) { host.page.blocks.push(cp); S.selected = cp.id; }
 }
 }
 else if (op.op === 'delete') {
 var xb = aiTargetBlock(op.target);
 if (xb) {
 var host2 = aiFindPageOf(xb.id);
 if (host2) host2.page.blocks = host2.page.blocks.filter(function (x) { return x.id !== xb.id; });
 if (S.selected === xb.id) S.selected = null;
 }
 }
 else if (op.op === 'splitLines') {
 var sb = aiTargetBlock(op.target || 'selection');
 if (sb) splitBlockLines(sb);
 }
 else if (op.op === 'clearPage') {
 activePage().blocks = []; S.selected = null;
 }
 else if (op.op === 'deletePage') {
 var n = (op.page || S.doc.active + 1) - 1;
 if (S.doc.pages.length > 1 && n >= 0 && n < S.doc.pages.length) {
 S.doc.pages.splice(n, 1);
 S.doc.active = clamp(S.doc.active >= n ? S.doc.active - 1 : S.doc.active, 0, S.doc.pages.length - 1);
 S.selected = null;
 }
 }
 else if (op.op === 'newStyledPage') { if (aiStyledPageAgain(false)) res.pages++; }
 else if (op.op === 'hand') {
 S.doc.hand.live = clamp(op.live == null ? 0.7 : op.live, 0, 1);
 NB.render.setHand(S.doc.hand);
 res.handed = true;
 }
 else if (op.op === 'undo') { undo(); }
 else if (op.op === 'redo') { redo(); }
 else if (op.op === 'export') { aiExport(op.kind); }
 }
 buildPageList(); render(); sync(); saveSoon();
 if (i < plan.length) setTimeout(step, 150);
 else if (done) done(aiSummary(res));
 }
 step();
}

function aiLocal(t) {
 var res;
 try { res = NB.ai.parse(t, aiCtx()); }
 catch (e) { res = { say: 'Не розібрала цю фразу. Спробуйте інакше або скажіть «допомога».' }; }
 if (!res.plan || !res.plan.length) { aiBubble('ai', res.say); return; }
 aiState.busy = true;
 aiTyping(true);
 setTimeout(function () {
 aiTyping(false);
 try {
 aiExecute(res.plan, function (summary) {
 aiState.busy = false;
 aiBubble('ai', summary || res.say);
 });
 } catch (e) {
 aiState.busy = false;
 aiBubble('ai', 'Не вдалося виконати цю дію. Спробуйте ще раз.');
 }
 }, 320);
}

/* Перетворює операції моделі на план застосунку: письмо завжди розкладається по рядках planText. */
function aiNormalize(ops) {
 var out = [];
 (ops || []).forEach(function (op) {
 if (!op || !op.op) return;
 if (op.op === 'write' && (!op.text || !String(op.text).trim())) return;
 var cp = {};
 for (var k in op) if (Object.prototype.hasOwnProperty.call(op, k)) cp[k] = op[k];
 if (cp.op === 'newPage') {
  if (cp.at == null) cp.at = S.doc.pages.length;
  if (cp.from == null) cp.from = S.doc.pages.length - 1;
  if (cp.activate == null) cp.activate = true;
 }
 out.push(cp);
 });
 return out;
}

function aiSendText(text) {
 var t = String(text == null ? (aiInput ? aiInput.value : '') : text).trim();
 if (!t || !NB.ai) return;
 if (aiState.busy) return;
 if (aiState.greeted === false) aiState.greeted = true;
 aiBubble('me', t);
 if (aiInput) { aiInput.value = ''; aiAutoGrow(); }
 if (!NB.ai.online() || t.length > 3500 || NB.ai.looksLikeDictation(t)) { aiLocal(t); return; }
 aiState.busy = true;
 aiTyping(true);
 NB.ai.ask(t, aiCtx()).then(function (res) {
 aiState.busy = false;
 aiTyping(false);
 var plan = aiNormalize(res.ops);
 if (!plan.length) { aiBubble('ai', res.reply || 'Готово.'); return; }
 aiExecute(plan, function (summary) { aiBubble('ai', summary || res.reply || 'Готово.'); });
 }).catch(function () {
 aiState.busy = false;
 aiTyping(false);
 aiLocal(t);
 });
}

function bindAI() {
 aiDock = $('#aiDock'); aiFab = $('#aiFab'); aiLog = $('#aiLog'); aiInput = $('#aiInput'); aiChips = $('#aiChips');
 aiStyleRow = $('#aiStyleRow'); aiStyleBtn = $('#aiStyleBtn'); aiStyleThumb = $('#aiStyleThumb'); aiStyleTxt = $('#aiStyleTxt');
 if (!aiDock || !aiFab) return;
 aiFab.addEventListener('click', function () { hideHint(); aiOpenPanel(aiDock.hidden); });
 var close = $('#aiClose');
 if (close) close.addEventListener('click', function () { aiOpenPanel(false); });
 var send = $('#aiSend');
 if (send) send.addEventListener('click', function () { aiSendText(); });
 aiInput.addEventListener('keydown', function (e) {
 if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSendText(); return; }
 if (e.key === 'Escape') { e.preventDefault(); aiOpenPanel(false); canvas.focus(); }
 });
 var gear = $('#aiGear'), setBox = $('#aiSet'), keyIn = $('#aiKey'), modelSel = $('#aiModel'), keySave = $('#aiKeySave');
 function aiSyncMode() {
  var on = NB.ai.online();
  var mode = $('#aiMode');
  if (mode) mode.textContent = on ? 'помічниця з письма · Gemini' : 'помічниця з письма · локально';
  var setup = $('#aiSetup');
  if (setup) setup.hidden = on || !!(setBox && !setBox.hidden);
  if (keyIn) keyIn.value = NB.ai.key();
  if (modelSel) {
   var m = NB.ai.model(), hit = -1;
   for (var i = 0; i < modelSel.options.length; i++) if (modelSel.options[i].value === m) hit = i;
   if (hit < 0) { var o = document.createElement('option'); o.value = m; o.textContent = m; modelSel.appendChild(o); hit = modelSel.options.length - 1; }
   modelSel.selectedIndex = hit;
  }
  var note = $('#aiKeyNote');
  if (note) {
   if (on) { note.textContent = 'Ваш ключ збережено лише в цьому браузері. Текст повідомлень надсилається в Google Gemini.'; note.className = 'ai-set-note ok'; }
   else { note.textContent = 'Ключа немає — Аішка працює локально: пише під диктовку й розуміє прості команди. Вставте свій ключ, щоб вона думала сама.'; note.className = 'ai-set-note'; }
  }
 }
 aiSyncMode();
 if (gear && setBox) gear.addEventListener('click', function () {
  var open = setBox.hidden;
  setBox.hidden = !open;
  gear.setAttribute('aria-expanded', open ? 'true' : 'false');
  aiSyncMode();
 });
 var setupBtn = $('#aiSetupBtn');
 if (setupBtn) setupBtn.addEventListener('click', function () {
  aiOpenPanel(true);
  if (setBox) setBox.hidden = false;
  if (gear) gear.setAttribute('aria-expanded', 'true');
  aiSyncMode();
  setTimeout(function () { if (keyIn) { try { keyIn.focus(); keyIn.select(); } catch (e) {} } }, 80);
 });
 if (keySave) keySave.addEventListener('click', function () {
  if (keyIn) NB.ai.key(keyIn.value);
  if (modelSel) NB.ai.model(modelSel.value);
  aiSyncMode();
  aiBubble('ai', NB.ai.online() ? 'Ключ збережено — тепер я думаю сама. Питайте будь-що.' : 'Ключ прибрано — працюю локально, як раніше.');
 });
 if (modelSel) modelSel.addEventListener('change', function () { NB.ai.model(modelSel.value); });
 aiInput.addEventListener('input', aiAutoGrow);
 var styleFile = $('#aiStyleFile');
 if (aiStyleBtn && styleFile) {
 aiStyleBtn.addEventListener('click', function () { styleFile.click(); });
 styleFile.addEventListener('change', function (e) {
 var f = e.target.files && e.target.files[0];
 e.target.value = '';
 if (f) aiStyleFromPhoto(f);
 });
 }
 var styleAgain = $('#aiStyleAgain');
 if (styleAgain) styleAgain.addEventListener('click', function () { aiStyledPageAgain(true); });
 var styleClear = $('#aiStyleClear');
 if (styleClear) styleClear.addEventListener('click', photoStyleClear);
 if (aiDock) {
 ['dragenter', 'dragover'].forEach(function (ev) {
 aiDock.addEventListener(ev, function (e) {
 if (!e.dataTransfer || !e.dataTransfer.types || e.dataTransfer.types.indexOf('Files') < 0) return;
 e.preventDefault(); aiDock.classList.add('drop');
 });
 });
 aiDock.addEventListener('dragleave', function (e) { if (!aiDock.contains(e.relatedTarget)) aiDock.classList.remove('drop'); });
 aiDock.addEventListener('drop', function (e) {
 if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files[0]) return;
 e.preventDefault(); aiDock.classList.remove('drop');
 var f = e.dataTransfer.files[0];
 if (/^image\//.test(f.type)) aiStyleFromPhoto(f);
 });
 }
 photoStyleUI();
}

function hideHint() {
    if (S.hideHint) return;
    S.hideHint = true;
    var h = $('#stageHint');
    if (h) h.classList.add('hide');
 }

  function setTool(tool) {
    S.tool = tool;
    if (tool !== 'text' && S.editing) endEditing();
 if (tool !== 'draw' && inkLive.mode) { inkLive.mode = null; inkLive.st = null; inkLive.pre = null; clearInkPreview(); }
 document.body.classList.toggle('draw-mode', tool === 'draw');
 var inkBar = $('#inkBar');
 if (inkBar) inkBar.hidden = tool !== 'draw';
 if (tool !== 'draw') { var inkGrid = $('#inkShapes'); if (inkGrid) inkGrid.hidden = true; }
 if (tool === 'draw') { hideHint(); syncInk(); }
    canvas.style.cursor = tool === 'draw' ? 'crosshair' : (tool === 'select' ? 'default' : 'text');
    updateToolbar();
  }

  function isPhone() { try { return window.matchMedia('(max-width:700px)').matches; } catch (e) { return window.innerWidth <= 700; } }

  function fitZoom() {
    var s = NB.render.size(activePage());
    var pad = isPhone() ? 14 : 64;
    var zw = (stage.clientWidth - pad) / s.w;
    var zh = (stage.clientHeight - (isPhone() ? 16 : 80)) / s.h;
    var z = isPhone() ? zw : Math.min(zw, zh > 0 ? zh : zw);
    S.zoom = clamp(Math.round(z * 100) / 100, 0.2, 1.4);
  }

  function setZoom(z) {
    S.zoom = clamp(Math.round(z * 100) / 100, 0.25, 3);
    render(); updateToolbar();
  }

  /* ---------- експорт ---------- */

  function downloadBlob(blob, name) {
     if (window.NB && NB.native && NB.native.save) {
  NB.native.save(blob, name).catch(function () { downloadBlobWeb(blob, name); });
  return;
 }
 downloadBlobWeb(blob, name);
}
function downloadBlobWeb(blob, name) {
 var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }

  function exportPng() {
    NB.render.setHand(S.doc.hand);
    var page = activePage();
    var cv = NB.render.renderToCanvas(page, 2);
    cv.toBlob(function (blob) {
      downloadBlob(blob, 'zoshyt-' + (S.doc.active + 1) + '.png');
      toast('PNG збережено');
    }, 'image/png');
  }

  /* PDF без системного друку: сторінки як JPEG — працює і в браузері, і на телефоні */
function dataUrlBytes(url) {
 var b64 = url.slice(url.indexOf(',') + 1);
 var bin = atob(b64);
 var u8 = new Uint8Array(bin.length);
 for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
 return u8;
}

function pdfBlob(done, fail) {
 try {
  NB.render.setHand(S.doc.hand);
  var pages = S.doc.pages.slice();
  var N = pages.length;
  if (!N) throw new Error('empty');
  var enc = new TextEncoder();
  var parts = [], len = 0, offsets = {};
  function raw(u8) { parts.push(u8); len += u8.length; }
  function txt(s) { raw(enc.encode(s)); }
  function begin(id) { offsets[id] = len; txt(id + ' 0 obj\n'); }
  function end() { txt('endobj\n'); }
  var size = 3 + N * 3;
  function assemble() {
   var startxref = len;
   txt('xref\n0 ' + size + '\n0000000000 65535 f \n');
   for (var k = 1; k < size; k++) {
    var o = offsets[k];
    txt((o == null ? '0000000000' : String(o).padStart(10, '0')) + ' 00000 ' + (o == null ? 'f' : 'n') + ' \n');
   }
   txt('trailer\n<< /Size ' + size + ' /Root 1 0 R >>\nstartxref\n' + startxref + '\n%%EOF\n');
   done(new Blob(parts, { type: 'application/pdf' }));
  }
  var kids = [];
  for (var i = 0; i < N; i++) kids.push((3 + i * 3) + ' 0 R');
  txt('%PDF-1.4\n');
  raw(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  begin(1); txt('<< /Type /Catalog /Pages 2 0 R >>\n'); end();
  begin(2); txt('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + N + ' >>\n'); end();
  var idx = 0;
  function step() {
   if (idx >= N) return assemble();
   var page = pages[idx];
   var cv = NB.render.renderToCanvas(page, 2);
   var jpeg = dataUrlBytes(cv.toDataURL('image/jpeg', 0.95));
   var sz = NB.render.size(page);
   var W = +(sz.w * 0.75).toFixed(2), H = +(sz.h * 0.75).toFixed(2);
   var pid = 3 + idx * 3, cid = pid + 1, iid = pid + 2;
   var content = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q\n';
   begin(pid);
   txt('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + iid + ' 0 R >> >> /Contents ' + cid + ' 0 R >>\n');
   end();
   begin(cid); txt('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\n'); end();
   begin(iid);
   txt('<< /Type /XObject /Subtype /Image /Width ' + cv.width + ' /Height ' + cv.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
   raw(jpeg); txt('\nendstream\n'); end();
   idx++;
   setTimeout(step, 0);
  }
  step();
 } catch (e) { if (fail) fail(e); }
}
NB._pdfBlob = pdfBlob;

function printPages() {
    NB.render.setHand(S.doc.hand);
     if (window.NB && NB.native && NB.native.save) {
  toast('Готую PDF…');
  pdfBlob(function (blob) { downloadBlob(blob, 'zoshyt.pdf'); toast('PDF готовий'); }, function () { toast('Не вдалося зробити PDF', true); });
  return;
 }
 var win = window.open('', '_blank');
    if (!win) { toast('Дозвольте спливаючі вікна, щоб зберегти PDF', true); return; }
    var parts = [];
    parts.push('<!doctype html><html lang="uk"><head><meta charset="utf-8"><title>Зошит</title>');
    parts.push('<style>@page{size:A4;margin:0}html,body{margin:0;padding:0;background:#fff}img{display:block;width:100%;height:auto;page-break-after:always}img:last-child{page-break-after:auto}</style>');
    parts.push('</head><body>');
    S.doc.pages.forEach(function (p) {
      var cv = NB.render.renderToCanvas(p, 2);
      parts.push('<img src="' + cv.toDataURL('image/png') + '" alt="">');
    });
    parts.push('</body></html>');
    win.document.open();
    win.document.write(parts.join(''));
    win.document.close();
    setTimeout(function () { try { win.focus(); win.print(); } catch (e) {} }, 600);
  }

  function exportProject() {
    var payload = JSON.stringify({ version: 1, pages: S.doc.pages, active: S.doc.active, defaults: S.doc.defaults, customFonts: S.doc.customFonts, hand: S.doc.hand, ink: S.doc.ink, photoStyle: S.doc.photoStyle || null });
    downloadBlob(new Blob([payload], { type: 'application/json' }), 'zoshyt-project.json');
    toast('Проєкт збережено');
  }

  async function importProject(file) {
    try {
      var text = await file.text();
      var d = JSON.parse(text);
      if (!d || !Array.isArray(d.pages) || !d.pages.length) throw new Error('bad');
      pushHistory();
      S.doc.pages = d.pages;
      S.doc.active = d.active || 0;
 if (d.ink) S.doc.ink = d.ink;
 inkPrefs();
      S.doc.defaults = d.defaults || S.doc.defaults;
      S.doc.customFonts = d.customFonts || [];
      S.doc.photoStyle = d.photoStyle || null;
      if (d.hand) { S.doc.hand = { link: d.hand.link !== false, live: d.hand.live == null ? 0.4 : Math.max(0, Math.min(1, Number(d.hand.live) || 0)) }; NB.render.setHand(S.doc.hand); }
      S.selected = null; S.editing = null;
      for (var i = 0; i < S.doc.customFonts.length; i++) {
        var f = S.doc.customFonts[i];
 try { if (f.my) NB.fonts.registerMy(f); else await NB.fonts.registerUploaded(f.name, f.dataUrl); } catch (e) {}
      }
      await preloadPages();
      await NB.fonts.ensure(allFontIds());
      S.doc.pages.forEach(function (p) { if (!Array.isArray(p.ink)) p.ink = []; });
 buildPageList(); buildFontGrid(); render(); sync(); photoStyleUI(); saveSoon();
      toast('Проєкт відкрито');
    } catch (e) {
      toast('Не вдалося відкрити файл проєкту', true);
    }
  }

  /* ---------- перевірка вручну ---------- */

  function hitAt(page, b) {
    for (var i = 0; i < S.boxes.length; i++) if (S.boxes[i].id === b.id) return S.boxes[i];
    return null;
  }

  function caretAt(page, b, px, py) {
    var L = NB.render.layout(mctx, page, b);
    var li = clamp(Math.floor((py - L.y - L.bo + L.adv * 0.5) / L.adv), 0, L.lines.length - 1);
    var line = L.lines[li] || L.lines[0];
    mctx.save();
    mctx.font = NB.render.fontString(page, b);
    var best = line.start, bestD = Infinity;
    for (var i = line.start; i <= line.end; i++) {
      var w = mctx.measureText(String(b.text || '').slice(line.start, i)).width;
      var d = Math.abs(w - (px - L.x));
      if (d < bestD) { bestD = d; best = i; }
    }
    mctx.restore();
    return best;
  }

  function selfTest() {
    var log = [];
    var ok = true;
    function check(name, cond, info) {
      log.push((cond ? 'OK ' : 'FAIL ') + name + (info ? ' — ' + info : ''));
      if (!cond) ok = false;
    }
    var startSnap = snapshot();
 S.doc.pages.push(newPage());
 S.doc.active = S.doc.pages.length - 1;
 S.selected = null; S.editing = null;
 buildPageList(); render();
 var page = activePage();
    var s = NB.render.size(page);

    check('свіжа сторінка порожня', page.blocks.length === 0);
    check('сідка сітки 5 мм', Math.abs(page.cell - NB.render.mm(5)) < 0.6, String(page.cell));

    // створення блока кліком
    var pt = { clientX: 0, clientY: 0 };
    var r = canvas.getBoundingClientRect();
    var target = { x: page.marginX + 5 * page.cell, y: page.marginY + 12 * page.line };
    pt.clientX = r.left + target.x * S.zoom;
    pt.clientY = r.top + target.y * S.zoom;
    var before = page.blocks.length;
    onPointerDown({ button: 0, clientX: pt.clientX, clientY: pt.clientY, pointerId: 1 });
    check('клік створює блок', page.blocks.length === before + 1, String(page.blocks.length));
    var nb = page.blocks[page.blocks.length - 1];
    check('блок стає в рядок 12', nb.row === 11 || nb.row === 12, 'row=' + nb.row);
    check('блок готовий до набору', S.editing === nb.id);
    check('поле редагування видиме', editor.classList.contains('on'));

    // друкуємо текст
    editor.value = 'Перевірка першого рядка\nПеревірка другого рядка';
    editor.dispatchEvent(new Event('input'));
    render();
    check('текст лягає на рядки', (nb.text || '').indexOf('другого') > 0);
    endEditing();
    var box = hitAt(page, nb);
    check('блок має рамку для влучання', !!box, box ? Math.round(box.w) + 'x' + Math.round(box.h) : '');
    if (box) {
      var hx = r.left + (box.x + 6) * S.zoom, hy = r.top + (box.y + 6) * S.zoom;
      onPointerDown({ button: 0, clientX: hx, clientY: hy, pointerId: 2 });
      onPointerUp();
      check('клік по тексту продовжує набір', S.editing === nb.id);
      endEditing();
    }

    // каретка
    pushHistory();
    nb.text = 'Абвгд';
    render();
    box = hitAt(page, nb);
    if (box) {
      var caret = caretFromPoint(nb, { x: box.x + 3, y: box.y + box.bo });
      check('каретка на початок', caret === 0, 'caret=' + caret);
      positionEditorFor(nb);
      var taTop = parseFloat(editor.style.top) / S.zoom;
 mctx.save(); mctx.font = NB.render.fontString(page, nb);
 var tm = mctx.measureText('Нд'); mctx.restore();
 var asc2 = tm.fontBoundingBoxAscent || nb.size * 0.8;
 var desc2 = tm.fontBoundingBoxDescent || nb.size * 0.2;
 var taBase = Math.max(2, (box.adv - (asc2 + desc2)) / 2) + asc2;
 var lineTop = box.y + box.bo - taBase;
      check('поле редагування збігається з рядком', Math.abs(taTop - lineTop) < 3.5, 'зсув ' + (taTop - lineTop).toFixed(1) + ' px');
    }

    // переміщення
    var row0 = nb.row;
    pushHistory();
    nb.row = row0 + 3;
    render();
    box = hitAt(page, nb);
    var okRow = !!box;
    if (box) {
      var gy = page.line || page.cell;
      var frac = Math.abs((box.y - page.marginY) / gy - Math.round((box.y - page.marginY) / gy));
      okRow = Math.abs(box.y + 2 - (page.marginY + nb.row * NB.render.rowUnit(page))) < 3;
    }
    check('переміщено на 3 рядки вниз', okRow, box ? 'y=' + box.y.toFixed(1) + ' target.y=' + target.y.toFixed(1) + ' rowU=' + NB.render.rowUnit(page).toFixed(2) + ' frac=' + frac.toFixed(2) : 'нема рамки');

    // розмір і колір
    nb.size = 34; nb.color = '#b0342b';
    render();
    check('розмір змінено', nb.size === 34);

    // лінійка
    pushHistory();
    page.paper = 'lined';
    page.line = NB.render.mm(8);
    render();
    check('папір-лінійка', Math.abs(NB.render.rowUnit(page) - NB.render.mm(8)) < 0.01);
    page.paper = 'grid'; page.cell = page.line = NB.render.mm(5);

    // шрифти
    check('є вбудовані шрифти', NB.fonts.list().length >= 12, String(NB.fonts.list().length));
    var ranked = NB.fonts.rank({ slant: 14, weight: 2, cursive: 0.7 });
    check('ранжування шрифтів повертає 3', ranked.length === 3, ranked.map(function (x) { return x.font.name; }).join(', '));

    // сторінки
    var pages0 = S.doc.pages.length;
    addPage();
    check('додано сторінку', S.doc.pages.length === pages0 + 1);
    check('активна нова сторінка', S.doc.active === pages0);
    S.doc.pages.splice(S.doc.active, 1);
    S.doc.active = 0;
    buildPageList(); render();

// Аішка
 var aiDoc = { pages: S.doc.pages, active: 0, selected: null, defaults: S.doc.defaults, fonts: NB.fonts.list() };
 check('Аішка підключена', !!(window.NB.ai && NB.ai.parse));
 var aiPlan = NB.ai.parse('напиши: Перевірка', aiDoc);
 check('Аішка розуміє диктовку', !!(aiPlan.plan && aiPlan.plan.filter(function (x) { return x.op === 'write'; }).length === 1));
 var aiHelp = NB.ai.parse('допомога', aiDoc);
 check('Аішка знає свої можливості', /вмію/.test(aiHelp.say || ''));
 var aiStyle = NB.ai.parse('колір червоний', aiDoc);
 check('Аішка змінює колір', !!(aiStyle.plan && aiStyle.plan[0] && aiStyle.plan[0].op === 'style'), aiStyle.say);
 var aiPage = NB.ai.parse('нова сторінка', aiDoc);
 check('Аішка додає сторінку', !!(aiPage.plan && aiPage.plan[0] && aiPage.plan[0].op === 'newPage'));
 var aiLong = '';
 for (var aiQ = 0; aiQ < 8; aiQ++) aiLong += 'Абзац ' + (aiQ + 1) + '. ' + new Array(60).join('слово ') + '\n\n';
 var aiLayoutDoc = { defaults: S.doc.defaults, active: 0, pages: [JSON.parse(JSON.stringify(S.doc.pages[0]))] };
 var aiLayout = NB.ai.planText(aiLayoutDoc, aiLong, {});
 var aiWrites = aiLayout.filter(function (x) { return x.op === 'write'; });
 var aiBreaks = aiLayout.filter(function (x) { return x.op === 'newPage'; });
 check('Аішка тримає поля й рядки', aiWrites.length >= 2 && aiBreaks.length >= 1 && aiWrites.every(function (x) { return x.text && x.row >= 0 && x.col === 0; }));
     check('лапки й тире стають рукописними', NB.render.typography('«Раз» — два') === '„Раз“ – два', NB.render.typography('«Раз» — два'));
     var alignProbe = { id: 'ap', row: 4, col: 0, text: 'Центр', font: 'Caveat', size: 28, color: '#1f3a6e', align: 'center', widthCols: 6, lineGap: 1, tracking: 0, stroke: 0, opacity: 1 };
     var apL = NB.render.layout(mctx, page, alignProbe);
     check('по центру — на всю ширину', Math.abs(apL.wrapW - NB.render.contentWidth(page)) < 1 && apL.align === 'center', String(Math.round(apL.wrapW)));
     var spText = 'Перший рядок довгого тексту, який точно переноситься на новий рядок. Другий рядок теж досить довгий і теж переноситься.';
     var spBlock = { id: 'sp', row: 6, col: 0, text: spText, font: 'Caveat', size: 28, color: '#1f3a6e', align: 'left', widthCols: 10, lineGap: 1, tracking: 0, stroke: 0, opacity: 1 };
     var spPage = activePage();
     var keepBlocks = spPage.blocks.slice();
     spPage.blocks.push(spBlock);
     var spN = splitBlockLines(spBlock);
     var keepIds = {};
     keepBlocks.forEach(function (x) { keepIds[x.id] = 1; });
     var spJoined = spPage.blocks.filter(function (x) { return !keepIds[x.id]; }).map(function (x) { return x.text; }).join(' ').replace(/\s+/g, ' ').trim();
     check('абзац ділиться на рядки', spN >= 2 && spJoined === spText.replace(/\s+/g, ' ').trim(), String(spN));
     spPage.blocks = keepBlocks;
     check('Аішка пише довгий текст дослівно', NB.ai.looksLikeDictation('заповни 2 сторінки: ' + new Array(30).join('слово ')));

     // рукописні зв’язки
     var hPage = { size: 'a4', paper: 'grid', cell: 18.9, line: 18.9, marginX: 10, marginY: 10, marginRight: 10, showRules: false, marginLine: false,
       blocks: [{ id: 'hh', row: 1, col: 0, text: 'Пишемо разом', font: 'Caveat', size: 40, color: '#000', align: 'left', widthCols: 30, lineGap: 1, tracking: 0, stroke: 0, opacity: 1 }] };
     function inkStats(link, live) {
       NB.render.setHand({ link: link, live: live });
       var cv = NB.render.renderToCanvas(hPage, 1);
       var d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
       var n = 0, minX = 1e9, maxX = -1;
       for (var q = 0; q < d.length; q += 4) {
         if (d[q + 3] > 30 && d[q] < 200) { n++; var px = (q / 4) % cv.width; if (px < minX) minX = px; if (px > maxX) maxX = px; }
       }
       return { n: n, w: maxX - minX + 1 };
     }
     var hsOn = inkStats(true, 0), hsOff = inkStats(false, 0), hsLive = inkStats(true, 0.4);
     NB.render.setHand(S.doc.hand);
     check('рукописні зв’язки додають штрихи', hsOn.n > hsOff.n + 20, hsOn.n + ' vs ' + hsOff.n);
     check('зв’язки не змінюють ширину рядка', Math.abs(hsOn.w - hsOff.w) <= 3, hsOn.w + ' vs ' + hsOff.w);
     check('живість не ламає рядок', Math.abs(hsLive.w - hsOff.w) <= 6, hsLive.w + ' vs ' + hsOff.w);

     // рукописні схеми
var inkPage = { size: 'a4', paper: 'blank', cell: 18.9, line: 18.9, marginX: 10, marginY: 10, marginRight: 10, showRules: false, marginLine: false, blocks: [],
  ink: [{ t: 'p', pts: [80, 90, 130, 140, 185, 105, 240, 150], c: '#1f3a6e', w: 2, s: 7 }] };
var inkCv = NB.render.renderToCanvas(inkPage, 1);
var inkData = inkCv.getContext('2d').getImageData(0, 0, inkCv.width, inkCv.height).data;
var inkDark = 0, inkMin = 1e9, inkMax = -1;
for (var ik = 0; ik < inkData.length; ik += 4) {
  if (inkData[ik + 3] > 40 && inkData[ik] < 200) {
    inkDark++;
    var ikx = (ik / 4) % inkCv.width;
    if (ikx < inkMin) inkMin = ikx;
    if (ikx > inkMax) inkMax = ikx;
  }
}
check('перо лишає слід на папері', inkDark > 40, String(inkDark));
check('слід там, де вели руку', inkMin > 70 && inkMax < 250, inkMin + '…' + inkMax);
var shapesOk = true;
Object.keys(NB.ink.SHAPES).forEach(function (k) {
  var g = NB.ink.geometry({ t: 'f', k: k, x1: 100, y1: 100, x2: 260, y2: 140 });
  if (!g.paths.length) shapesOk = false;
  for (var pi = 0; pi < g.paths.length; pi++) {
    for (var pj = 0; pj < g.paths[pi].length; pj++) if (!isFinite(g.paths[pi][pj])) shapesOk = false;
  }
});
check('усі фігури мають геометрію', shapesOk, String(Object.keys(NB.ink.SHAPES).length));
var drawOk = true;
['resistor', 'lamp', 'battery', 'circle', 'arrow'].forEach(function (k) {
  var tc = NB.render.renderToCanvas({ size: 'a4', paper: 'blank', cell: 18.9, line: 18.9, marginX: 10, marginY: 10, marginRight: 10, showRules: false, marginLine: false, blocks: [],
    ink: [{ t: 'f', k: k, x1: 100, y1: 120, x2: 260, y2: 160, c: '#1f3a6e', w: 2, s: 3 }] }, 1);
  var td = tc.getContext('2d').getImageData(0, 0, tc.width, tc.height).data, n = 0;
  for (var ti = 0; ti < td.length; ti += 4) if (td[ti + 3] > 40 && td[ti] < 200) n++;
  if (n < 20) drawOk = false;
});
check('символи лягають на папір', drawOk);
check('гумка влучає в лінію', NB.ink.hit(inkPage.ink[0], 130, 140, 6) === true);
check('гумка не чіпає порожнє', NB.ink.hit(inkPage.ink[0], 420, 420, 6) === false);
var inkSnapshot = snapshot();
inkPage.ink.push({ t: 'f', k: 'battery', x1: 100, y1: 300, x2: 220, y2: 300, c: '#1f3a6e', w: 2, s: 5 });
check('фігура додається на сторінку', inkPage.ink.length === 2);
inkPage.ink.pop();
check('скасування прибирає фігуру', snapshot() === inkSnapshot);

// скасування
    applySnapshot(startSnap);
    setTimeout(function () {
      check('скасувати повертає початковий стан', snapshot() === startSnap);
      log.push(ok ? 'ВСІ ПЕРЕВІРКИ ПРОЙДЕНО' : 'Є ПОМИЛКИ');
      (NB.app.lastTest = log);
      log.forEach(function (line) { console.log(line); });
    }, 60);
  }

  function positionEditorFor(b) {
    var save = S.editing;
    S.editing = b.id;
    positionEditor();
    S.editing = save;
  }

  function debugEditor() {
    var page = activePage();
    var b = selectedBlock() || page.blocks[0];
    render();
    var L = NB.render.layout(mctx, page, b);
    var box = null;
    for (var i = 0; i < S.boxes.length; i++) if (S.boxes[i].id === b.id) box = S.boxes[i];
    S.editing = b.id;
    positionEditor();
    var taStyle = { top: editor.style.top, left: editor.style.left, lh: editor.style.lineHeight, fs: editor.style.fontSize };
    S.editing = null; editor.classList.remove('on');
    mctx.save(); mctx.font = NB.render.fontString(page, b);
    var m = mctx.measureText('Нд'); mctx.restore();
    return JSON.stringify({ zoom: S.zoom, layout: { x: L.x, y: L.y, bo: L.bo, adv: L.adv, wrapW: L.wrapW }, box: box && { x: box.x, y: box.y, bo: box.bo, adv: box.adv }, asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent, ta: taStyle, taRect: { top: editor.getBoundingClientRect().top - canvas.getBoundingClientRect().top, left: editor.getBoundingClientRect().left - canvas.getBoundingClientRect().left } });
  }

  /* ---------- події ---------- */

  function bind() {
    $$('.tool').forEach(function (t) {
      t.addEventListener('click', function () { setTool(t.dataset.tool); });
    });

    $('#undo').addEventListener('click', undo);
    $('#redo').addEventListener('click', redo);
    $('#duplicate').addEventListener('click', function () { duplicateBlock(); });
    $('#deleteBlock').addEventListener('click', function () { deleteBlock(); });

    $('#zoomIn').addEventListener('click', function () { setZoom(S.zoom + 0.1); });
    $('#zoomOut').addEventListener('click', function () { setZoom(S.zoom - 0.1); });

    $('#pageInput').addEventListener('change', function (e) {
      addImagePages(e.target.files);
      e.target.value = '';
    });
 $('#emptyBg').addEventListener('click', function () { $('#bgInput').click(); });
 $('#emptyPages').addEventListener('click', addPage);
    $('#addPage').addEventListener('click', addPage);

    $('#btnPng').addEventListener('click', exportPng);
    $('#btnPdf').addEventListener('click', printPages);
    $('#btnHelp').addEventListener('click', function () { $('#helpModal').classList.add('on'); });
    $$('[data-close-help]').forEach(function (b) { b.addEventListener('click', function () { $('#helpModal').classList.remove('on'); }); });
    $('#helpModal').addEventListener('click', function (e) { if (e.target === this) this.classList.remove('on'); });

    $('#btnExportProject').addEventListener('click', exportProject);
    $('#btnImportProject').addEventListener('click', function () { $('#projectInput').click(); });
    $('#projectInput').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) importProject(e.target.files[0]);
      e.target.value = '';
    });

    // вкладки
 $$('.tab').forEach(function (tab) {
 tab.addEventListener('click', function () {
 var wasOn = tab.getAttribute('aria-selected') === 'true';
 $$('.tab').forEach(function (t) { t.setAttribute('aria-selected', t === tab ? 'true' : 'false'); });
 $$('.panel').forEach(function (p) { p.classList.toggle('on', p.dataset.panel === tab.dataset.tab); });
 if (isPhone()) {
 if (wasOn && document.body.classList.contains('sheet-open')) document.body.classList.remove('sheet-open');
 else document.body.classList.add('sheet-open');
 }
 if (tab.dataset.tab === 'font') setTimeout(fitFontSamples, 0);
 });
 });
 var sheetClose = $('#sheetClose');
 if (sheetClose) sheetClose.addEventListener('click', function () { document.body.classList.remove('sheet-open'); });
 document.addEventListener('click', function (e) {
 if (!document.body.classList.contains('sheet-open')) return;
 if (e.target === document.querySelector('.inspector')) document.body.classList.remove('sheet-open');
 });
 document.addEventListener('keydown', function (e) {
 if (e.key === 'Escape' && document.body.classList.contains('sheet-open')) document.body.classList.remove('sheet-open');
 });

// папір
    $$('#paperSeg button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        pushHistory();
        var page = activePage();
        page.paper = btn.dataset.paper;
        if (page.paper === 'grid' || page.paper === 'dots') page.line = page.cell;
    if (page.paper === 'lined') page.line = Math.max(page.line || 0, NB.render.mm(8));
        render(); sync(); saveSoon();
      });
    });

    $('#inFormat').addEventListener('change', function () {
      var page = activePage();
      pushHistory();
      page.size = this.value;
      render(); sync(); saveSoon();
    });

    $('#rCell').addEventListener('input', function () {
      var page = activePage();
      var mm = parseFloat(this.value);
      var px = NB.render.mm(mm);
      if (page.paper === 'grid' || page.paper === 'dots') { page.cell = px; page.line = px; }
      else page.line = px;
      $('#valCell').textContent = mm.toFixed(1) + ' мм';
      render(); saveSoon();
    });
    $('#rCell').addEventListener('change', function () { flushPending(); sync(); });

    $('#rRuleW').addEventListener('input', function () {
      activePage().ruleW = parseFloat(this.value);
      $('#valRule').textContent = this.value + ' px';
      render(); saveSoon();
    });
    $('#rRuleW').addEventListener('change', function () { flushPending(); });

    $('#inRuleColor').addEventListener('input', function () {
      activePage().ruleColor = this.value;
      render(); saveSoon();
    });
    $('#inRuleColor').addEventListener('change', function () { flushPending(); });

    $('#chkLink').addEventListener('change', function () {
      pushHistory();
      S.doc.hand.link = this.checked;
      NB.render.setHand(S.doc.hand);
      render(); saveSoon();
    });
    var livePending = false;
    $('#rLive').addEventListener('input', function () {
      if (!livePending) { pushHistory(); livePending = true; }
      var v = parseInt(this.value, 10) / 100;
      S.doc.hand.live = v;
      $('#valLive').textContent = Math.round(v * 100) + '%';
      NB.render.setHand(S.doc.hand);
      render();
    });
    $('#rLive').addEventListener('change', function () { livePending = false; saveSoon(); });

    $('#chkRules').addEventListener('change', function () {
      pushHistory();
      activePage().showRules = this.checked;
      render(); saveSoon();
    });
    $('#chkMargin').addEventListener('change', function () {
      pushHistory();
      activePage().marginLine = this.checked;
      render(); saveSoon();
    });

    $('#rMarginX').addEventListener('input', function () {
      activePage().marginX = NB.render.mm(parseFloat(this.value));
      $('#valMargins').textContent = parseFloat(this.value).toFixed(0) + ' / ' + NB.render.pxToMm(activePage().marginY).toFixed(0) + ' мм';
      render(); saveSoon();
    });
    $('#rMarginX').addEventListener('change', function () { flushPending(); });
    $('#rMarginY').addEventListener('input', function () {
      activePage().marginY = NB.render.mm(parseFloat(this.value));
      $('#valMargins').textContent = NB.render.pxToMm(activePage().marginX).toFixed(0) + ' / ' + parseFloat(this.value).toFixed(0) + ' мм';
      render(); saveSoon();
    });
    $('#rMarginY').addEventListener('change', function () { flushPending(); });

    $('#btnBgFile').addEventListener('click', function () { $('#bgInput').click(); });
    $('#bgInput').addEventListener('change', function (e) {
      if (e.target.files && e.target.files[0]) setPageBackground(e.target.files[0]);
      e.target.value = '';
    });
    $('#btnBgClear').addEventListener('click', function () {
      pushHistory();
      var page = activePage();
      page.bg = pageDefaults().bg;
      page.size = 'a4';
      render(); sync(); saveSoon();
    });
    $('#selBgFit').addEventListener('change', function () {
      pushHistory(); activePage().bg.fit = this.value; render(); saveSoon();
    });
    $('#selBgRot').addEventListener('change', function () {
      pushHistory(); activePage().bg.rot = parseInt(this.value, 10) || 0; render(); saveSoon();
    });
    $('#rBgBright').addEventListener('input', function () {
      activePage().bg.brightness = parseInt(this.value, 10) / 100;
      $('#valBright').textContent = this.value + '%';
      render(); saveSoon();
    });
    $('#rBgBright').addEventListener('change', function () { flushPending(); });
    $('#rBgContrast').addEventListener('input', function () {
      activePage().bg.contrast = parseInt(this.value, 10) / 100;
      $('#valContrast').textContent = this.value + '%';
      render(); saveSoon();
    });
    $('#rBgContrast').addEventListener('change', function () { flushPending(); });
    $('#rBgOpacity').addEventListener('input', function () {
      activePage().bg.opacity = parseInt(this.value, 10) / 100;
      $('#valBgOp').textContent = this.value + '%';
      render(); saveSoon();
    });
    $('#rBgOpacity').addEventListener('change', function () { flushPending(); });
    $('#chkRulesOverBg').addEventListener('change', function () {
      pushHistory(); activePage().rulesOverBg = this.checked; render(); saveSoon();
    });
    $('#btnDetectRules').addEventListener('click', function () {
      var page = activePage();
      if (detectRulesForPage(page, false)) { render(); sync(); saveSoon(); }
    });

    // текст
    $('#inRow').addEventListener('change', function () {
      withBlock(function (b) { b.row = Math.max(0, parseInt(this.value, 10) || 0); }.bind(this));
    });
    $('#inCol').addEventListener('change', function () {
      withBlock(function (b) { b.col = Math.max(0, parseInt(this.value, 10) || 0); }.bind(this));
    });
    $$('[data-nudge]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var d = btn.dataset.nudge;
        withBlock(function (b) {
          if (d === 'up') b.row = Math.max(0, b.row - 1);
          if (d === 'down') b.row = Math.max(0, b.row + 1);
          if (d === 'left') b.col = Math.max(0, b.col - 1);
          if (d === 'right') b.col = Math.max(0, b.col + 1);
        });
      });
    });
    $('#btnEditText').addEventListener('click', function () {
      var b = selectedBlock();
      if (b) startEditing(b);
    });

    $('#rSize').addEventListener('input', function () {
      var v = parseInt(this.value, 10);
      applyBlock(function (b) { b.size = v; });
      $('#valSize').textContent = v + ' px';
    });
    $('#rSize').addEventListener('change', function () { flushPending(); });
    $('#btnStepUp').addEventListener('click', function () { stepSize(1); });
    $('#btnStepDown').addEventListener('click', function () { stepSize(-1); });
    $('#btnFitRow').addEventListener('click', function () {
      var page = activePage();
      withBlock(function (b) { b.size = Math.round(NB.render.rowUnit(page) * 0.78); });
    });
    $('#rGap').addEventListener('input', function () {
      var v = parseFloat(this.value);
      applyBlock(function (b) { b.lineGap = v; });
      $('#valGap').textContent = String(v);
    });
    $('#rGap').addEventListener('change', function () { flushPending(); });
    $('#rWidth').addEventListener('input', function () {
      var v = parseInt(this.value, 10);
      applyBlock(function (b) { b.widthCols = v; });
      $('#valWidth').textContent = Math.round(v * NB.render.colStep(activePage())) + ' px';
    });
    $('#rWidth').addEventListener('change', function () { flushPending(); });
    $('#inColor').addEventListener('change', function () {
      var v = this.value;
      withBlock(function (b) { b.color = v; });
      S.doc.defaults.color = v;
    });
    $$('#alignSeg button').forEach(function (btn) {
      btn.addEventListener('click', function () {
        withBlock(function (b) { b.align = btn.dataset.align; });
      });
    });
    $('#btnBold').addEventListener('click', function () { withBlock(function (b) { b.bold = !b.bold; }); });
    $('#btnSplitLines').addEventListener('click', function () {
      var b = selectedBlock();
      if (!b) { toast('Спочатку виберіть напис', true); return; }
      pushHistory();
      var n = splitBlockLines(b);
      render(); sync(); saveSoon();
      toast(n > 1 ? 'Розбито на ' + n + ' рядків' : 'Тут лише один рядок');
    });
    $('#btnItalic').addEventListener('click', function () { withBlock(function (b) { b.italic = !b.italic; }); });
    $('#rOpacity').addEventListener('input', function () {
      var v = parseInt(this.value, 10) / 100;
      applyBlock(function (b) { b.opacity = v; });
      $('#valOpacity').textContent = this.value + '%';
    });
    $('#rOpacity').addEventListener('change', function () { flushPending(); });
 $('#rStroke').addEventListener('input', function () {
 var v = parseFloat(this.value) || 0;
 applyBlock(function (b) { b.stroke = v; });
 S.doc.defaults.stroke = v;
 $('#valStroke').textContent = v.toFixed(1) + ' px';
 });
 $('#rStroke').addEventListener('change', function () { flushPending(); });
    $('#btnDupBlock').addEventListener('click', duplicateBlock);
    $('#btnDelBlock').addEventListener('click', deleteBlock);

    // шрифти
    $('#sampleInput').addEventListener('input', function () {
      S.sample = this.value || 'Абв 123';
      buildFontGrid();
    });
    $('#fontSearch').addEventListener('input', buildFontGrid);
    $('#btnFontFile').addEventListener('click', function () { $('#fontFileInput').click(); });
    $('#fontFileInput').addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        var entry = await NB.fonts.addFile(file);
        S.doc.customFonts.push({ name: entry.id, dataUrl: entry.dataUrl });
        pushHistory();
        buildFontGrid();
        applyFont(entry.id);
        saveSoon();
        toast('Шрифт «' + entry.name + '» додано');
      } catch (err) {
        toast('Не вдалося завантажити шрифт', true);
      }
    });

    // фото
    var dz = $('#photoDrop');
    dz.addEventListener('click', function () { $('#photoInput').click(); });
    dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#photoInput').click(); } });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('drag'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('drag'); });
    });
    dz.addEventListener('drop', function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handlePhotoFile(f);
    });
    $('#photoInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) handlePhotoFile(f);
    });

    // полотно
    canvas.addEventListener('mousedown', function (e) { e.preventDefault(); });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

 // перетягнути зображення просто на сторінку — стане тлом
 ['dragenter', 'dragover'].forEach(function (ev) {
 stage.addEventListener(ev, function (e) {
 if (!e.dataTransfer || e.dataTransfer.types.indexOf('Files') < 0) return;
 e.preventDefault(); stage.classList.add('drop');
 });
 });
 stage.addEventListener('dragleave', function (e) {
 if (!stage.contains(e.relatedTarget)) stage.classList.remove('drop');
 });
 stage.addEventListener('drop', function (e) {
 if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files[0]) return;
 e.preventDefault(); stage.classList.remove('drop');
 var f = e.dataTransfer.files[0];
 if (/^image\//.test(f.type)) setPageBackground(f);
 });

    editor.addEventListener('input', onEditorInput);
    editor.addEventListener('blur', function () { setTimeout(endEditing, 0); });
    editor.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); endEditing(); canvas.focus(); }
    });

    stage.addEventListener('wheel', function (e) {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(S.zoom + (e.deltaY < 0 ? 0.08 : -0.08));
    }, { passive: false });

    bindAI();
 document.addEventListener('keydown', onKeyDown);

    document.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.type === 'range') S.pending = snapshot();
    }, true);

    var lastW = window.innerWidth;
    window.addEventListener('resize', function () {
      if (!S.ready) return;
      if (window.innerWidth !== lastW) {
        lastW = window.innerWidth;
        if (isPhone()) { fitZoom(); updateToolbar(); }
      }
      render();
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () { if (!S.ready) return; if (isPhone()) fitZoom(); render(); }, 250);
    });

    window.addEventListener('beforeunload', function () {
      if (S.ready) doSave();
    });
  }

  function stepSize(dir) {
    var page = activePage();
    var step = dir > 0 ? 2 : -2;
    withBlock(function (b) { b.size = clamp(Math.round(b.size) + step, 6, 160); });
  }

  function duplicateBlock() {
    var b = selectedBlock();
    if (!b) return;
    pushHistory();
    var copy = JSON.parse(JSON.stringify(b));
    copy.id = uid();
    copy.row = b.row + 1;
    activePage().blocks.push(copy);
    S.selected = copy.id;
    render(); sync(); saveSoon();
  }

  function deleteBlock() {
    var b = selectedBlock();
    if (!b) return;
    pushHistory();
    var page = activePage();
    page.blocks = page.blocks.filter(function (x) { return x.id !== b.id; });
    S.selected = null;
    if (S.editing === b.id) { S.editing = null; editor.classList.remove('on'); }
    render(); sync(); saveSoon();
  }

  async function setPageBackground(file) {
    try {
      var url = await readAsDataURL(file);
      var img = await NB.render.loadImage(url);
      pushHistory();
      var page = activePage();
      var w = img.naturalWidth, h = img.naturalHeight;
      page.bg = { src: url, w: w, h: h, fit: 'cover', rot: 0, scale: 1, dx: 0, dy: 0, opacity: 1, brightness: 1, contrast: 1 };
      var ratio = h / w;
      if (Math.abs(ratio - 1123 / 794) > 0.08) {
        page.size = 'custom';
        page.w = 794;
        page.h = clamp(Math.round(794 * ratio), 420, 1600);
      }
 toast('Фото стало тлом сторінки');
      page.showRules = false;
      render(); sync(); saveSoon();
      setTimeout(function () { if (detectRulesForPage(page, true)) { render(); sync(); saveSoon(); toast('Сітку підігнано під фото'); } }, 80);
    } catch (e) { toast('Не вдалося відкрити зображення', true); }
  }

  function onKeyDown(e) {
    if (!S.ready) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
    var meta = e.ctrlKey || e.metaKey;
    var b = selectedBlock();

    if (meta && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (meta && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (meta && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateBlock(); return; }
    if (meta && e.key.toLowerCase() === 's') { e.preventDefault(); doSave(); toast('Збережено'); return; }

    if (e.key === 'Escape') {
      if ($('#helpModal').classList.contains('on')) { $('#helpModal').classList.remove('on'); return; }
 if ($('#inkShapes') && !$('#inkShapes').hidden) { $('#inkShapes').hidden = true; syncInk(); return; }
      S.selected = null; render(); sync();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && b) { e.preventDefault(); deleteBlock(); return; }
    if (!b) {
      if (e.key.toLowerCase() === 't') setTool('text');
      if (e.key.toLowerCase() === 'v') setTool('select');
 if (e.key.toLowerCase() === 'd') setTool('draw');
      return;
    }
    var step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      pushHistory();
      if (e.key === 'ArrowUp') b.row = Math.max(0, b.row - step);
      if (e.key === 'ArrowDown') b.row = b.row + step;
      if (e.key === 'ArrowLeft') b.col = Math.max(0, b.col - step);
      if (e.key === 'ArrowRight') b.col = b.col + step;
      render(); sync(); saveSoon();
      return;
    }
    if (e.key === '+' || e.key === '=') { e.preventDefault(); stepSize(1); return; }
    if (e.key === '-' || e.key === '_') { e.preventDefault(); stepSize(-1); return; }
    if (e.key === 'Enter') { e.preventDefault(); startEditing(b); return; }
    if (e.key.toLowerCase() === 't') setTool('text');
    if (e.key.toLowerCase() === 'v') setTool('select');
 if (e.key.toLowerCase() === 'd') setTool('draw');
  }

  /* ---------- запуск ---------- */

  function buildSwatches() {
    var box = $('#swatches');
    PALETTE.forEach(function (c) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.color = c;
      btn.style.background = c;
      btn.title = c;
      btn.setAttribute('aria-label', 'Колір ' + c);
      btn.addEventListener('click', function () {
        withBlock(function (b) { b.color = c; });
        S.doc.defaults.color = c;
      });
      box.appendChild(btn);
    });
  }

  /* ---------- застосунок (PWA) ---------- */
var pwaPrompt = null, pwaUpdated = false;
function isStandalone() {
 return !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true);
}
function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
/* ---------- завантаження справжніх застосунків ---------- */
function initDownloads() {
 var b = $('#btnDownload'), m = $('#downloadModal');
 if (!b || !m) return;
 b.addEventListener('click', function () { m.classList.add('on'); });
 $$('[data-close-download]').forEach(function (x) { x.addEventListener('click', function () { m.classList.remove('on'); }); });
 m.addEventListener('click', function (e) { if (e.target === m) m.classList.remove('on'); });
}

function initPwa() {
 var btn = $('#btnInstall'), help = $('#installHelp'), done = $('#installDone');
 var installed = isStandalone();
 var hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
 if (installed) {
  if (done) done.hidden = false;
  if (help) help.textContent = 'Застосунок уже встановлено';
 }
 if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(function () {});
  navigator.serviceWorker.addEventListener('controllerchange', function () {
   if (!hadController) { hadController = true; return; }
   if (pwaUpdated) return;
   pwaUpdated = true;
   toast('Застосунок оновлено — перезавантажте сторінку');
  });
 }
 window.addEventListener('beforeinstallprompt', function (e) {
  e.preventDefault();
  pwaPrompt = e;
  if (!installed && btn) btn.hidden = false;
 });
 window.addEventListener('appinstalled', function () {
  pwaPrompt = null;
  if (btn) btn.hidden = true;
  if (done) done.hidden = false;
  toast('Готово! «Зошит» уже серед застосунків');
 });
 if (!btn) return;
 if (!installed && isIos()) btn.hidden = false;
 btn.addEventListener('click', function () {
  if (pwaPrompt) {
   var p = pwaPrompt;
   pwaPrompt = null;
   p.prompt();
   p.userChoice.then(function () { btn.hidden = true; });
   return;
  }
  $('#helpModal').classList.add('on');
  var sec = $('#installHelp');
  if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'center' });
 });
}

async function init() {
    canvas = $('#canvas');
    ctx = canvas.getContext('2d');
    pageWrap = $('#pageWrap');
    editor = $('#editor');
    stage = $('#stage');
 inkCanvas = $('#inkCanvas');
 inkCtx = inkCanvas ? inkCanvas.getContext('2d') : null;

    buildSwatches();
 buildInkUI();
    bind();
    // на телефоні PNG переїжджає в панель інструментів, щоб шапка лишалась у два рядки
    if (isPhone()) { var pngBtn = $('#btnPng'), toolsBox = $('.tools'); if (pngBtn && toolsBox) toolsBox.appendChild(pngBtn); }

    S.storage = await initStorage();

    var raw = await storageGet('doc');
    var doc = null;
    if (raw) { try { doc = JSON.parse(raw); } catch (e) { doc = null; } }
    if (!doc || !doc.pages || !doc.pages.length) doc = emptyDoc();
    S.doc = doc;
    S.doc.defaults = S.doc.defaults || emptyDoc().defaults;
    var hd = S.doc.hand || {};
    S.doc.hand = { link: hd.link !== false, live: hd.live == null ? 0.4 : Math.max(0, Math.min(1, Number(hd.live) || 0)) };
    NB.render.setHand(S.doc.hand);
    S.doc.customFonts = S.doc.customFonts || [];
    S.doc.pages.forEach(function (p) { if (!Array.isArray(p.ink)) p.ink = []; });
 photoStyleUI();
 inkPrefs();
 S.doc.active = clamp(S.doc.active || 0, 0, S.doc.pages.length - 1);

    for (var i = 0; i < S.doc.customFonts.length; i++) {
 var cf = S.doc.customFonts[i];
 try { if (cf.my) NB.fonts.registerMy(cf); else await NB.fonts.registerUploaded(cf.name, cf.dataUrl); } catch (e) {}
    }

    await preloadPages();
    await NB.fonts.ensure(allFontIds());
    try { await document.fonts.ready; } catch (e) {}

    S.ready = true;
    buildPageList();
    buildFontGrid();
    fitZoom();
    render();
    sync();
    syncInk();
 canvas.style.cursor = 'text';
 initPwa();
initDownloads();
  }

  NB.app = { S: S, buildPageList: buildPageList, saveSoon: saveSoon, applyFont: applyFont, render: render, sync: sync, init: init, selfTest: selfTest, debugEditor: debugEditor, aiSend: aiSendText, aiOpen: aiOpenPanel, pwa: { installed: isStandalone, canInstall: function () { return !!pwaPrompt; } } };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
 updateEmptyHint();
})(window.NB)

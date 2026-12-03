/* Малювання сторінки на canvas */
window.NB = window.NB || {};
(function (NB) {
  'use strict';

  var SIZES = { a4: { w: 794, h: 1123 }, a5: { w: 559, h: 794 }, letter: { w: 816, h: 1056 } };
  var MM = 96 / 25.4;
  var images = Object.create(null);
  var loading = Object.create(null);

  function size(page) {
    if (page.size === 'custom' && page.w > 0 && page.h > 0) return { w: page.w, h: page.h };
    return SIZES[page.size] || SIZES.a4;
  }
  function mm(v) { return v * MM; }
  function pxToMm(v) { return v / MM; }

  /* Рукописна типографіка: « » → „ “, довге тире → коротке. Заміни 1:1, щоб не збити курсор. */
var TYPO = { '\u00ab': '\u201e', '\u00bb': '\u201c', '\u2014': '\u2013', '\u2015': '\u2013' };
var TYPO_RE = /[\u00ab\u00bb\u2014\u2015]/g;
function typography(s) {
 var t = String(s == null ? '' : s);
 if (!TYPO_RE.test(t)) { TYPO_RE.lastIndex = 0; return t; }
 TYPO_RE.lastIndex = 0;
 return t.replace(TYPO_RE, function (ch) { return TYPO[ch] || ch; });
}

/* ---- рукописні зв’язки літер і «живість» письма ---- */
var HAND = { link: true, live: 0.4 };
function setHand(h) {
 var src = h || {};
 HAND.link = src.link !== false;
 var v = src.live == null ? 0.4 : Number(src.live);
 HAND.live = isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.4;
 return HAND;
}
function handCfg() { return HAND; }
function isHandLetter(ch) {
 if (!ch || ch.length !== 1) return false;
 var c = ch.charCodeAt(0);
 if (c >= 1072 && c <= 1103) return true;
 if (c >= 97 && c <= 122) return true;
 return 'іїєґё'.indexOf(ch) >= 0;
}
function hashStr(str) {
 var h = 2166136261;
 for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
 return h >>> 0;
}
function rnd(seed) {
 var n = (seed * 1664525 + 1013904223) | 0;
 n ^= n >>> 13; n = Math.imul(n, 1274126177); n ^= n >>> 16;
 return (n >>> 0) / 4294967296;
}

function rowUnit(page) {
    return (page.paper === 'grid' || page.paper === 'dots') ? page.cell : page.line;
  }
  function colStep(page) { return page.cell || 18.9; }
  function contentWidth(page) {
    var s = size(page);
    return Math.max(30, s.w - page.marginX - (page.marginRight || 46));
  }

function fontString(page, b, extra) {
 var f = NB.fonts.get(b.font);
 var fam = '"' + (f.family || f.id) + '"';
 var weight = b.bold ? '700 ' : '400 ';
 var style = b.italic ? 'italic ' : (f.oblique ? 'oblique ' : '');
 return style + weight + (b.size * (extra || 1)) + 'px ' + fam + ', "Segoe Script", "Segoe Print", "Ink Free", "Comic Sans MS", cursive';
}

  function advance(page, b) {
    var base = page.paper === 'lined' ? rowUnit(page) : b.size * 1.34;
    return base * (b.lineGap || 1);
  }
  function baselineOffset(page, b) {
    // у зошиті в лінійку рядок тексту стоїть на лінійці, а не висить над нею
 return page.paper === 'lined' ? rowUnit(page) : b.size * 0.82;
  }

  function wrap(ctx, text, maxW) {
    var lines = [];
    var start = 0;
    var chunks = String(text == null ? '' : text).split('\n');
    for (var ci = 0; ci < chunks.length; ci++) {
      var chunk = chunks[ci];
      if (chunk === '') { lines.push({ text: '', start: start, end: start }); start += 1; continue; }
      var words = chunk.split(' ');
      var cur = '', curStart = start;
      for (var wi = 0; wi < words.length; wi++) {
        var word = words[wi];
        if (!cur && ctx.measureText(word).width > maxW) {
          var rest = word;
          while (rest.length && ctx.measureText(rest).width > maxW) {
            var lo = 1, hi = rest.length;
            while (lo < hi) {
              var mid = (lo + hi + 1) >> 1;
              if (ctx.measureText(rest.slice(0, mid)).width <= maxW) lo = mid; else hi = mid - 1;
            }
            lines.push({ text: rest.slice(0, lo), start: curStart, end: curStart + lo });
            curStart += lo; rest = rest.slice(lo);
          }
          cur = rest;
          continue;
        }
        var cand = cur ? cur + ' ' + word : word;
        if (ctx.measureText(cand).width <= maxW || !cur) {
          cur = cand;
        } else {
          lines.push({ text: cur, start: curStart, end: curStart + cur.length });
          curStart += cur.length + 1;
          cur = word;
        }
      }
      lines.push({ text: cur, start: curStart, end: curStart + cur.length });
      start += chunk.length + 1;
    }
    return lines;
  }

  function layout(ctx, page, b) {
    var rowU = rowUnit(page), colS = colStep(page);
    var x = page.marginX + b.col * colS;
    var top = page.marginY + b.row * rowU;
    var align = b.align || 'left';
 var avail = Math.max(colS, contentWidth(page) - b.col * colS);
 var maxW = Math.min(Math.max(colS * 2, (b.widthCols || 20) * colS), avail);
 if (align !== 'left') maxW = avail;
 ctx.font = fontString(page, b);
 try { ctx.letterSpacing = (b.tracking || 0) + 'px'; } catch (e) {}
 var lines = wrap(ctx, typography(b.text), maxW);
 var adv = advance(page, b);
    var bo = baselineOffset(page, b);
    var wMax = 0;
    for (var i = 0; i < lines.length; i++) {
      var w = ctx.measureText(lines[i].text).width;
      if (w > wMax) wMax = w;
    }
    return {
      x: x, y: top, adv: adv, bo: bo, lines: lines, wrapW: maxW, align: align,
 textW: wMax,
 box: (function () {
  var bw = Math.max(22, Math.min(maxW, wMax)), bx = x;
  if (align === 'center') bx = x + (maxW - bw) / 2;
  else if (align === 'right') bx = x + maxW - bw;
  else if (align === 'justify') { bx = x; bw = maxW; }
  return { x: bx, y: top, w: bw, h: Math.max(adv, lines.length * adv) };
 })()
 };
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function bgGeometry(page) {
    var bg = page.bg || {};
    if (!bg.src || !bg.w || !bg.h) return null;
    var s = size(page), W = s.w, H = s.h;
    var rot = ((bg.rot || 0) % 360 + 360) % 360;
    var swap = rot === 90 || rot === 270;
    var ew = swap ? bg.h : bg.w;
    var eh = swap ? bg.w : bg.h;
    var scale = bg.scale || 1;
    var dw, dh;
    if (bg.fit === 'stretch') {
      var kx = W / ew, ky = H / eh;
      dw = bg.w * kx * scale; dh = bg.h * ky * scale;
    } else {
      var k = bg.fit === 'contain' ? Math.min(W / ew, H / eh) : Math.max(W / ew, H / eh);
      dw = bg.w * k * scale; dh = bg.h * k * scale;
    }
    return {
      cx: W / 2 + (bg.dx || 0), cy: H / 2 + (bg.dy || 0),
      dw: dw, dh: dh, rot: rot, iw: bg.w, ih: bg.h,
      k: dw / bg.w
    };
  }

  function imageToPage(page, nx, ny) {
    var g = bgGeometry(page);
    if (!g) return null;
    var px = (nx - 0.5) * g.dw, py = (ny - 0.5) * g.dh;
    var a = g.rot * Math.PI / 180;
    var rx = px * Math.cos(a) - py * Math.sin(a);
    var ry = px * Math.sin(a) + py * Math.cos(a);
    return { x: g.cx + rx, y: g.cy + ry, k: g.k };
  }

  function drawBg(ctx, page, W, H) {
    var img = images[page.bg.src];
    var g = bgGeometry(page);
    if (!img || !g) return;
    ctx.save();
    ctx.globalAlpha = page.bg.opacity == null ? 1 : page.bg.opacity;
    var f = '';
    if ((page.bg.brightness || 1) !== 1) f += 'brightness(' + page.bg.brightness + ') ';
    if ((page.bg.contrast || 1) !== 1) f += 'contrast(' + page.bg.contrast + ') ';
    if (f && 'filter' in ctx) ctx.filter = f.trim();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.rot * Math.PI / 180);
    ctx.drawImage(img, -g.dw / 2, -g.dh / 2, g.dw, g.dh);
    ctx.restore();
  }

  function drawRules(ctx, page, W, H) {
    var cell = page.cell, rowU = rowUnit(page);
    ctx.save();
    ctx.strokeStyle = page.ruleColor || '#9db4cc';
    ctx.lineWidth = page.ruleW || 1;
    ctx.globalAlpha = 0.9;
    var x, y;
    if (page.paper === 'grid' || page.paper === 'dots') {
      var startX = page.marginX - Math.ceil(page.marginX / cell) * cell;
      var startY = page.marginY - Math.ceil(page.marginY / rowU) * rowU;
      if (page.paper === 'grid') {
        ctx.beginPath();
        for (x = startX; x <= W; x += cell) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); }
        for (y = startY; y <= H; y += rowU) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
        ctx.stroke();
      } else {
        ctx.fillStyle = page.ruleColor || '#9db4cc';
        for (x = startX; x <= W; x += cell) {
          for (y = startY; y <= H; y += rowU) {
            ctx.beginPath(); ctx.arc(x, y, Math.max(0.9, cell * 0.045), 0, Math.PI * 2); ctx.fill();
          }
        }
      }
    } else if (page.paper === 'lined') {
      var startY2 = page.marginY - Math.ceil(page.marginY / rowU) * rowU;
      ctx.beginPath();
      for (y = startY2; y <= H; y += rowU) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
      ctx.stroke();
    }
    if (page.marginLine) {
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = '#e09a9a';
      ctx.beginPath();
      ctx.moveTo(Math.round(page.marginX - 11) + 0.5, 0);
      ctx.lineTo(Math.round(page.marginX - 11) + 0.5, H);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGuide(ctx, page, guide) {
    var s = size(page), rowU = rowUnit(page), colS = colStep(page);
    var y = page.marginY + guide.row * rowU;
    var x = page.marginX + guide.col * colS;
    ctx.save();
    ctx.fillStyle = 'rgba(45,109,166,.075)';
    ctx.fillRect(0, y, s.w, rowU);
    if (page.paper === 'grid' || page.paper === 'dots') ctx.fillRect(x, y, colS, rowU);
    ctx.strokeStyle = 'rgba(45,109,166,.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(s.w, Math.round(y) + 0.5);
    if (page.paper !== 'lined') { ctx.moveTo(Math.round(x) + 0.5, y); ctx.lineTo(Math.round(x) + 0.5, y + rowU); }
    ctx.stroke();
    ctx.restore();
  }

  function drawSelection(ctx, box) {
    ctx.save();
    ctx.strokeStyle = 'rgba(31,78,121,.85)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    roundRect(ctx, box.x - 3, box.y - 2, box.w + 6, Math.max(box.h, 8) + 4, 4);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(31,78,121,.85)';
    ctx.beginPath(); ctx.arc(box.x - 3, box.y - 2, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /* Рівномірні проміжки між словами для вирівнювання по ширині */
function justifySegs(ctx, text, x, w) {
 var parts = String(text).split(' ');
 if (parts.length < 2) return [{ t: text, x: x }];
 var widths = [], sum = 0, i;
 for (i = 0; i < parts.length; i++) { var wd = ctx.measureText(parts[i]).width; widths.push(wd); sum += wd; }
 var gap = (w - sum) / (parts.length - 1);
 if (!(gap > 0)) return [{ t: text, x: x }];
 var segs = [], cx = x;
 for (i = 0; i < parts.length; i++) { segs.push({ t: parts[i], x: cx }); cx += widths[i] + gap; }
 return segs;
}

/* Один рядок тексту з підтримкою вирівнювання по ширині */
function paintLine(ctx, text, tx, y, al, L, li, sw, hand) {
 var lineW = ctx.measureText(text).width;
 var stretch = al === 'justify' && li < L.lines.length - 1;
 var startX = L.x;
 if (al === 'center') startX = L.x + (L.wrapW - lineW) / 2;
 else if (al === 'right') startX = L.x + L.wrapW - lineW;
 ctx.textAlign = 'left';
 if (hand) { paintHand(ctx, text, startX, y, sw, hand, stretch ? L.wrapW : lineW, stretch); return; }
 if (stretch) {
  var segs = justifySegs(ctx, text, L.x, L.wrapW);
  for (var i = 0; i < segs.length; i++) {
   ctx.fillText(segs[i].t, segs[i].x, y);
   if (sw > 0) ctx.strokeText(segs[i].t, segs[i].x, y);
  }
  return;
 }
 ctx.fillText(text, startX, y);
 if (sw > 0) ctx.strokeText(text, startX, y);
}

/* Літери по одній: зв’язки між ними й людська нерівність */
function paintHand(ctx, text, startX, y, sw, hand, targetW, stretch) {
 var chars = Array.from(String(text));
 var widths = [], natural = 0, spaces = 0, i;
 var inks = [];
 for (i = 0; i < chars.length; i++) {
  var mb = ctx.measureText(chars[i]);
  var wd = mb.width;
  widths.push(wd);
  inks.push({ l: mb.actualBoundingBoxLeft || 0, r: mb.actualBoundingBoxRight || wd });
  natural += wd;
  if (chars[i] === ' ') spaces++;
 }
 var extra = 0, k = 1;
 if (stretch) {
  if (targetW > natural + 0.5 && spaces > 0) extra = (targetW - natural) / spaces;
 } else if (natural > 0 && targetW > 0) {
  k = targetW / natural;
 }
 ctx.strokeStyle = ctx.fillStyle;
 ctx.textAlign = 'left';
 ctx.lineJoin = 'round';
 ctx.lineCap = 'round';
 // рядок теж «пливе» — не ідеально рівний, як від руки
 var lseed = (hand.seed + (hand.line || 0) * 104729) | 0;
 var lineDy = (rnd(lseed + 211) - 0.5) * hand.size * 0.05 * hand.live;
 var yy = y + lineDy;
 var cx = startX, prevEnd = null, prevCh = '';
 for (i = 0; i < chars.length; i++) {
  var ch = chars[i], w = widths[i];
  var seed = (hand.seed + i * 7919 + (hand.line || 0) * 104729) | 0;
  if (ch === ' ') { cx += w * k + extra + (rnd(seed + 173) - 0.5) * hand.size * 0.14 * hand.live; prevEnd = null; prevCh = ' '; continue; }
  var jx = (rnd(seed) - 0.5) * hand.size * 0.05 * hand.live;
  var jy = (rnd(seed + 31) - 0.5) * hand.size * 0.1 * hand.live;
  var rot = (rnd(seed + 67) - 0.5) * 0.09 * hand.live;
  var sy = 1 + (rnd(seed + 101) - 0.5) * 0.06 * hand.live;
  var gx = cx + jx;
  var inkL = gx - inks[i].l * k, inkR = gx + inks[i].r * k;
  if (prevEnd && hand.link && isHandLetter(prevCh) && isHandLetter(ch)) {
   var gap = inkL - prevEnd.inkR;
   if (gap > hand.size * 0.015 && gap < hand.size * 1.1) {
    var x0 = prevEnd.inkR - hand.size * 0.01, y0 = y + prevEnd.jy - hand.size * 0.035;
    var x1 = inkL + hand.size * 0.01, y1 = y + jy - hand.size * 0.035;
    var mx = (x0 + x1) / 2, my = Math.min(y0, y1) - hand.size * (0.07 + 0.04 * rnd(seed + 7));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(mx, my, x1, y1);
    ctx.lineWidth = Math.max(0.6, hand.size * 0.04 + sw * 0.6);
    ctx.stroke();
    ctx.restore();
   }
  }
  ctx.save();
  ctx.translate(gx, yy + jy);
  ctx.rotate(rot);
  ctx.scale(k, sy);
  ctx.fillText(ch, 0, 0);
  if (sw > 0) { ctx.lineWidth = sw; ctx.strokeText(ch, 0, 0); }
  ctx.restore();
  prevEnd = { inkR: inkR, jy: jy };
  prevCh = ch;
  cx += w * k;
 }
}

function draw(ctx, page, opts) {
    opts = opts || {};
    var s = size(page), W = s.w, H = s.h;
    ctx.save();
    ctx.fillStyle = page.paperColor || '#fffdf8';
    ctx.fillRect(0, 0, W, H);
    if (page.bg && page.bg.src) drawBg(ctx, page, W, H);
    if (page.showRules !== false && (!page.bg.src || page.rulesOverBg)) drawRules(ctx, page, W, H);
    if (opts.guide) drawGuide(ctx, page, opts.guide);
 if (NB.ink) NB.ink.draw(ctx, page);

    var boxes = [];
    for (var i = 0; i < page.blocks.length; i++) {
      var b = page.blocks[i];
      var L = layout(ctx, page, b);
      ctx.save();
      ctx.font = fontString(page, b);
      try { ctx.letterSpacing = (b.tracking || 0) + 'px'; } catch (e) {}
      ctx.fillStyle = b.color || '#1f3a6e';
      ctx.globalAlpha = b.opacity == null ? 1 : b.opacity;
      var al = b.align || 'left';

      ctx.textAlign = al;
      ctx.textBaseline = 'alphabetic';
      var tx = L.x;
      if (al === 'center') tx = L.x + L.wrapW / 2;
      else if (al === 'right') tx = L.x + L.wrapW;
      var sw = b.stroke || 0;
      if (sw > 0) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = sw;
        ctx.strokeStyle = ctx.fillStyle;
      }
      var handInfo = (HAND.link && NB.fonts.isCursive(b.font))
        ? { link: true, live: HAND.live, size: b.size, seed: hashStr(b.id || ''), line: 0 }
        : null;
      for (var li = 0; li < L.lines.length; li++) {
        if (handInfo) handInfo.line = li;
        paintLine(ctx, L.lines[li].text, tx, L.y + L.bo + li * L.adv, al, L, li, sw, handInfo);
      }
      ctx.restore();
      boxes.push({
        id: b.id, x: L.x - 3, y: L.y - 2, w: L.box.w + 6, h: L.box.h + 4,
        adv: L.adv, bo: L.bo, wrapW: L.wrapW, textW: L.textW, lines: L.lines
      });
    }

    if (opts.selectedId) {
      for (var bi = 0; bi < boxes.length; bi++) {
        if (boxes[bi].id === opts.selectedId) { drawSelection(ctx, boxes[bi]); break; }
      }
    }
    ctx.restore();
    return boxes;
  }

  function loadImage(src) {
    if (images[src]) return Promise.resolve(images[src]);
    if (loading[src]) return loading[src];
    loading[src] = new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { images[src] = img; resolve(img); };
      img.onerror = function () { reject(new Error('Не вдалося відкрити зображення')); };
      img.src = src;
    });
    return loading[src];
  }

  function renderToCanvas(page, scale) {
    var s = size(page);
    var cv = document.createElement('canvas');
    cv.width = Math.round(s.w * scale);
    cv.height = Math.round(s.h * scale);
    var ctx = cv.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    draw(ctx, page, {});
    return cv;
  }

  NB.render = {
    SIZES: SIZES, MM: MM, size: size, rowUnit: rowUnit, colStep: colStep,
    contentWidth: contentWidth, fontString: fontString, layout: layout,
    draw: draw, loadImage: loadImage, image: function (s) { return images[s]; },
    bgGeometry: bgGeometry, imageToPage: imageToPage, renderToCanvas: renderToCanvas,
    pxToMm: pxToMm, mm: mm, typography: typography, wrap: wrap, advance: advance, baselineOffset: baselineOffset, setHand: setHand, hand: handCfg
  };
})(window.NB);
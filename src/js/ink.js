/* Зошит — рукописні схеми: фізичні фігури, перо й гумка */
window.NB = window.NB || {};
(function (NB) {
'use strict';

/* Кожна фігура: label — підпис, icon — svg для палітри, rot — символ повертається за напрямком,
   ratio — висота символу щодо довжини, txt — літера всередині (амперметр, вольтметр). */
var SHAPES = {
  arrow:     { label: 'Стрілка',     icon: '<path d="M3 19 L17 5 M10 5 H17 V12"/>' },
  line:      { label: 'Лінія',       icon: '<path d="M3 19 L20 4"/>' },
  dashed:    { label: 'Пунктир',     icon: '<path d="M3 12 H7 M10 12 H14 M17 12 H21"/>' },
  axes:      { label: 'Осі',         icon: '<path d="M4 3 V19 H20 M15 3 H20 V8"/>' },
  rect:      { label: 'Рамка',       icon: '<rect x="4" y="6" width="16" height="12" rx="1"/>' },
  circle:    { label: 'Коло',        icon: '<circle cx="12" cy="12" r="7.5"/>' },
  lens:      { label: 'Лінза',       icon: '<path d="M12 3 Q18 12 12 21 Q6 12 12 3 Z"/>' },
  resistor:  { label: 'Резистор',    rot: 1, ratio: 0.36, icon: '<path d="M2 12 H5 L7 7 L10 17 L13 7 L16 17 L18 12 H22"/>' },
  battery:   { label: 'Батарея',     rot: 1, ratio: 0.46, icon: '<path d="M2 12 H8 M9 5 V19 M12 9 V15 M13 12 H22"/>' },
  capacitor: { label: 'Конденсатор', rot: 1, ratio: 0.44, icon: '<path d="M2 12 H9 M9 5 V19 M13 5 V19 M13 12 H22"/>' },
  lamp:      { label: 'Лампа',       rot: 1, ratio: 0.62, icon: '<circle cx="12" cy="12" r="5.5"/><path d="M2 12 H6.5 M17.5 12 H22 M8 8 L16 16 M16 8 L8 16"/>' },
  switch:    { label: 'Вимикач',     rot: 1, ratio: 0.5,  icon: '<path d="M2 14 H7 L16 7 M16 14 H22"/><circle cx="7" cy="14" r="1.4"/><circle cx="16" cy="14" r="1.4"/>' },
  ammeter:   { label: 'Амперметр',   rot: 1, ratio: 0.66, txt: 'A', icon: '<circle cx="12" cy="12" r="7.5"/><text x="12" y="16" text-anchor="middle">A</text>' },
  voltmeter: { label: 'Вольтметр',   rot: 1, ratio: 0.66, txt: 'V', icon: '<circle cx="12" cy="12" r="7.5"/><text x="12" y="16" text-anchor="middle">V</text>' },
  coil:      { label: 'Котушка',     rot: 1, ratio: 0.5,  icon: '<path d="M2 14 H4 M4 14 Q6 6 8 14 Q10 6 12 14 Q14 6 16 14 Q18 6 20 14 H22"/>' },
  diode:     { label: 'Діод',        rot: 1, ratio: 0.54, icon: '<path d="M2 12 H9 M9 6 L16 12 L9 18 Z M16 6 V18 M16 12 H22"/>' },
  spring:    { label: 'Пружина',     rot: 1, ratio: 0.62, icon: '<path d="M2 12 H4 L6 6 L9 18 L12 6 L15 18 L18 6 L20 12 H22"/>' }
};

var SHARP = { resistor: 1, battery: 1, capacitor: 1, switch: 1, diode: 1, spring: 1, rect: 1 };

var DEFAULT_LEN = { arrow: 160, line: 150, dashed: 150, axes: 140, rect: 160, circle: 120, lens: 90,
  resistor: 130, battery: 110, capacitor: 110, lamp: 110, switch: 110, ammeter: 100, voltmeter: 100,
  coil: 140, diode: 100, spring: 140 };

/* детермінований «шум руки» */
function rnd(seed) {
  var n = (seed * 1664525 + 1013904223) | 0;
  n ^= n >>> 13; n = Math.imul(n, 1274126177); n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
function live() {
  try { var h = NB.render.hand(); return Math.max(0, Math.min(1, h.live)); } catch (e) { return 0.4; }
}

/* ---------- геометрія ---------- */

function ellipsePts(cx, cy, rx, ry, seed) {
  var n = 54, s0 = (seed || 7) | 0;
 var ph = rnd(s0 + 1) * Math.PI * 2;
 var a0 = rnd(s0 + 2) * Math.PI * 2, tilt = (rnd(s0 + 3) - 0.5) * 0.18;
 var ca = Math.cos(tilt), sa = Math.sin(tilt);
 var pts = [];
  for (var i = 0; i <= n; i++) {
  var u = i / n, a = a0 + u * (Math.PI * 2 + 0.26);
  var wob = 1 + 0.022 * Math.sin(3 * a + ph) + 0.009 * Math.sin(7 * a + ph * 2);
  var tail = u > 0.88 ? 1 + (u - 0.88) * 0.3 : 1;
  var ex = Math.cos(a) * rx * wob * tail, ey = Math.sin(a) * ry * wob * tail;
  pts.push([cx + ex * ca - ey * sa, cy + ex * sa + ey * ca]);
 }
  return pts;
}
function quadPts(p0, c, p1, n) {
  var pts = [];
  for (var i = 0; i <= n; i++) {
    var t = i / n, u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return pts;
}
function headPts(x1, y1, x2, y2, size) {
  var a = Math.atan2(y2 - y1, x2 - x1), sp = 0.42;
  return [[x2 - size * Math.cos(a - sp), y2 - size * Math.sin(a - sp)], [x2, y2],
          [x2 - size * Math.cos(a + sp), y2 - size * Math.sin(a + sp)]];
}

/* Фігури, що малюються вздовж осі A→B (можна ставити вертикально) */
function localShape(kind, L, h) {
  var paths = [], dots = [], texts = [];
  var a, b, i, list;
  if (kind === 'resistor' || kind === 'spring') {
    var big = kind === 'spring';
    a = L * (big ? 0.12 : 0.18); b = L * (big ? 0.88 : 0.82);
    var amp = h * 0.52, n = big ? 7 : 6;
    list = [[0, 0], [a, 0]];
    for (i = 1; i < n; i++) list.push([a + (b - a) * i / n, (i % 2 ? -amp : amp)]);
    list.push([b, 0], [L, 0]);
    paths.push(list);
  } else if (kind === 'battery') {
    paths.push([[0, 0], [L * 0.4, 0]], [[L * 0.62, 0], [L, 0]]);
    paths.push([[L * 0.4, -h * 0.6], [L * 0.4, h * 0.6]], [[L * 0.62, -h * 0.34], [L * 0.62, h * 0.34]]);
  } else if (kind === 'capacitor') {
    paths.push([[0, 0], [L * 0.45, 0]], [[L * 0.55, 0], [L, 0]]);
    paths.push([[L * 0.45, -h * 0.52], [L * 0.45, h * 0.52]], [[L * 0.55, -h * 0.52], [L * 0.55, h * 0.52]]);
  } else if (kind === 'lamp' || kind === 'ammeter' || kind === 'voltmeter') {
    var r = Math.min(h * 0.55, L * 0.3);
    var cx = L / 2;
    paths.push([[0, 0], [cx - r, 0]], [[cx + r, 0], [L, 0]], ellipsePts(cx, 0, r, r, (L * 17 + h * 11) | 0));
    if (kind === 'lamp') {
      var q = r * 0.62;
      paths.push([[cx - q, -q], [cx + q, q]], [[cx + q, -q], [cx - q, q]]);
    } else {
      texts.push([cx, 0, r * 1.05, kind === 'ammeter' ? 'A' : 'V']);
    }
  } else if (kind === 'switch') {
    var c1 = L * 0.32, c2 = L * 0.68;
    paths.push([[0, 0], [c1, 0]], [[c2, 0], [L, 0]], [[c1, 0], [c2, -h * 0.55]]);
    dots.push([c1, 0, 1.5], [c2, 0, 1.5]);
  } else if (kind === 'coil') {
    a = L * 0.16; b = L * 0.84;
    var w = (b - a) / 4, ampC = h * 0.44;
    list = [[0, 0], [a, 0]];
    for (var k = 0; k < 4; k++) {
      for (i = 1; i <= 8; i++) { var u = i / 8; list.push([a + (k + u) * w, -Math.sin(Math.PI * u) * ampC]); }
    }
    list.push([b, 0], [L, 0]);
    paths.push(list);
  } else if (kind === 'diode') {
    var d1 = L * 0.42, d2 = L * 0.58;
    paths.push([[0, 0], [d1, 0]], [[d2, 0], [L, 0]]);
    paths.push([[d1, -h * 0.5], [d1, h * 0.5], [d2, 0], [d1, -h * 0.5]]);
    paths.push([[d2, -h * 0.5], [d2, h * 0.5]]);
  } else {
    paths.push([[0, 0], [L, 0]]);
  }
  return { paths: paths, dots: dots, texts: texts };
}

/* Фігури, прив’язані до екрана: рамка, коло, осі, стрілка тощо */
function screenShape(kind, x1, y1, x2, y2) {
  var paths = [], dots = [], texts = [];
  var bx = Math.min(x1, x2), by = Math.min(y1, y2);
  var w = Math.abs(x2 - x1) || 1, h = Math.abs(y2 - y1) || 1;
  var cx = bx + w / 2, cy = by + h / 2;
  var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy) || 1;
  if (kind === 'rect') {
    paths.push([[bx, by], [bx + w, by], [bx + w, by + h], [bx, by + h], [bx, by]]);
  } else if (kind === 'circle') {
    paths.push(ellipsePts(cx, cy, w / 2, h / 2, (Math.abs(x1) * 19 + Math.abs(y1) * 31 + Math.abs(x2) * 7 + Math.abs(y2) * 13) | 0));
  } else if (kind === 'axes') {
    var hx = x2, hy = y1, vy = y2;
    paths.push([[x1, y1], [hx, hy]], [[x1, y1], [x1, vy]]);
    paths.push(headPts(x1, y1, hx, hy, Math.min(18, Math.max(7, Math.abs(hx - x1) * 0.16))));
    paths.push(headPts(x1, y1, x1, vy, Math.min(18, Math.max(7, Math.abs(vy - y1) * 0.16))));
  } else if (kind === 'lens') {
    var top = [cx, by], bot = [cx, by + h];
    paths.push(quadPts(top, [bx, cy + (y1 < y2 ? -h * 0.1 : h * 0.1)], bot, 18));
    paths.push(quadPts(bot, [bx + w, cy], top, 18));
  } else if (kind === 'arrow') {
    paths.push([[x1, y1], [x2, y2]]);
    paths.push(headPts(x1, y1, x2, y2, Math.min(20, Math.max(7, L * 0.17))));
  } else {
    paths.push([[x1, y1], [x2, y2]]);
  }
  return { paths: paths, dots: dots, texts: texts, dash: kind === 'dashed' ? [7, 5] : null };
}

/* Повна геометрія штриха в координатах сторінки */
function geom(st) {
  var out = { paths: [], dots: [], texts: [], dash: null };
  if (!st) return out;
  if (st.t === 'p') { if (st.pts && st.pts.length >= 2) out.paths.push(st.pts); return out; }
  var kind = SHAPES[st.k] ? st.k : 'line';
  var def = SHAPES[kind];
 out.sharp = !!SHARP[kind];
  var x1 = num(st.x1), y1 = num(st.y1), x2 = num(st.x2), y2 = num(st.y2);
  var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);
  if (L < 0.6) return out;
  if (def.rot) {
    var h = Math.max(13, Math.min(84, L * (def.ratio || 0.4)));
    var ca = dx / L, sa = dy / L;
    var g = localShape(kind, L, h);
    var T = function (p) { return [x1 + p[0] * ca - p[1] * sa, y1 + p[0] * sa + p[1] * ca]; };
    var i, j, path;
    for (i = 0; i < g.paths.length; i++) {
      path = [];
      for (j = 0; j < g.paths[i].length; j++) { var q = T(g.paths[i][j]); path.push(q[0], q[1]); }
      out.paths.push(path);
    }
    for (i = 0; i < g.dots.length; i++) { var dq = T(g.dots[i]); out.dots.push([dq[0], dq[1], g.dots[i][2]]); }
    for (i = 0; i < g.texts.length; i++) {
      var tq = T(g.texts[i]);
      out.texts.push({ x: tq[0], y: tq[1], size: g.texts[i][2], text: g.texts[i][3], angle: Math.atan2(dy, dx) });
    }
  } else {
    var s = screenShape(kind, x1, y1, x2, y2);
    out.paths = s.paths.map(function (path) {
 var flat = [];
 for (var pi = 0; pi < path.length; pi++) flat.push(path[pi][0], path[pi][1]);
 return flat;
 });
 out.dots = s.dots; out.texts = []; out.dash = s.dash || null;
  }
  return out;
}

/* ---------- малювання ---------- */

function jitter(pts, seed, amp) {
  var out = new Array(pts.length), n = pts.length / 2;
 var ph = rnd(seed + 3) * Math.PI * 2;
 var bow = amp * (0.7 + rnd(seed + 5) * 0.9);
 var wave = 1 + (rnd(seed + 9) * 2.2 | 0);
  for (var i = 0; i < n; i++) {
    var jx = (rnd(seed + i * 131) - 0.5) * amp;
    var jy = (rnd(seed + i * 197 + 17) - 0.5) * amp;
    var t = n > 1 ? i / (n - 1) : 0;
 var pv = i > 0 ? i - 1 : 0, nx = i < n - 1 ? i + 1 : n - 1;
 var tx = pts[nx * 2] - pts[pv * 2], ty = pts[nx * 2 + 1] - pts[pv * 2 + 1];
 var len = Math.sqrt(tx * tx + ty * ty) || 1;
 var off = Math.sin(t * Math.PI * wave + ph) * bow * Math.sin(Math.PI * t);
 out[i * 2] = pts[i * 2] + jx - ty / len * off;
    out[i * 2 + 1] = pts[i * 2 + 1] + jy + tx / len * off;
  }
  return out;
}

/* штрих «з натиском»: ширина трохи гуляє вздовж лінії, як у ручки */
function inkTrace(ctx, pts, sharp, w, seed) {
 var n = pts.length;
 if (n < 4) {
  if (n === 2) { ctx.beginPath(); ctx.arc(pts[0], pts[1], 0.8, 0, Math.PI * 2); ctx.fill(); }
  return;
 }
 var ph = rnd(seed + 41) * Math.PI * 2;
 for (var i = 0; i < n - 2; i += 12) {
  var end = Math.min(n, i + 16);
  ctx.beginPath();
  ctx.moveTo(pts[i], pts[i + 1]);
  var j;
  if (end - i > 6 && !sharp) {
   for (j = i + 2; j < end - 2; j += 2) {
    ctx.quadraticCurveTo(pts[j], pts[j + 1], (pts[j] + pts[j + 2]) / 2, (pts[j + 1] + pts[j + 3]) / 2);
   }
  } else {
   for (j = i + 2; j < end; j += 2) ctx.lineTo(pts[j], pts[j + 1]);
  }
  ctx.lineTo(pts[end - 2], pts[end - 1]);
  var k = 0.8 + 0.2 * (0.5 + 0.5 * Math.sin(ph + i * 0.09)) + 0.05 * rnd(seed + i * 29);
  if (i === 0) k *= 0.84;
  if (end >= n) k *= 0.88;
  ctx.lineWidth = Math.max(0.5, w * k);
  ctx.stroke();
  if (end >= n) break;
 }
}

function trace(ctx, pts, dash, sharp) {
  if (!pts || pts.length < 4) {
    if (pts && pts.length === 2) { ctx.beginPath(); ctx.arc(pts[0], pts[1], 0.8, 0, Math.PI * 2); ctx.fill(); }
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  var i;
  if (pts.length > 6 && !sharp) {
    for (i = 2; i < pts.length - 2; i += 2) {
      ctx.quadraticCurveTo(pts[i], pts[i + 1], (pts[i] + pts[i + 2]) / 2, (pts[i + 1] + pts[i + 3]) / 2);
    }
  } else {
    for (i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  }
  ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
  if (dash) ctx.setLineDash(dash);
  ctx.stroke();
  if (dash) ctx.setLineDash([]);
}

function drawText(ctx, t, color) {
  var f = {};
  try { f = (t.font && NB.fonts.get(t.font)) || {}; } catch (e) {}
  var fam = f.family || f.id || 'Caveat';
  ctx.save();
  ctx.translate(t.x, t.y);
  if (t.angle) ctx.rotate(t.angle);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '400 ' + Math.max(8, t.size) + 'px "' + fam + '", "Segoe Script", "Segoe Print", cursive';
  try { ctx.letterSpacing = '0px'; } catch (e) {}
  ctx.fillText(t.text, 0, 0);
  ctx.restore();
}

/* легкий нахил усієї фігури — як коли її ставлять від руки */
function handShape(g, st) {
 var x1 = num(st.x1), y1 = num(st.y1), x2 = num(st.x2), y2 = num(st.y2);
 var rs = (Math.abs(x1) * 17 + Math.abs(y1) * 31 + Math.abs(x2) * 7 + Math.abs(y2) * 13) | 0;
 var ang = (rnd(rs + 3) - 0.5) * 0.05;
 if (Math.abs(ang) < 0.004) return;
 var cr = Math.cos(ang), sr = Math.sin(ang), mx = (x1 + x2) / 2, my = (y1 + y2) / 2, i, j, vx, vy;
 for (i = 0; i < g.paths.length; i++) {
  var pa = g.paths[i];
  for (j = 0; j + 1 < pa.length; j += 2) {
   vx = pa[j] - mx; vy = pa[j + 1] - my;
   pa[j] = mx + vx * cr - vy * sr;
   pa[j + 1] = my + vx * sr + vy * cr;
  }
 }
 for (i = 0; i < g.dots.length; i++) {
  vx = g.dots[i][0] - mx; vy = g.dots[i][1] - my;
  g.dots[i][0] = mx + vx * cr - vy * sr;
  g.dots[i][1] = my + vx * sr + vy * cr;
 }
 for (i = 0; i < g.texts.length; i++) g.texts[i].angle += ang;
}

function drawStroke(ctx, st) {
  if (!st) return;
  var g = geom(st);
  if (!g.paths.length && !g.texts.length) return;
  if (st.t === 'f') handShape(g, st);
 var seed = (st.s || 1) | 0;
  var w = Math.max(0.7, num(st.w) || 2);
  var color = st.c || '#1f3a6e';
  var hand = live();
  var amp = st.t === 'p'
  ? (0.25 + hand * 0.7) * (0.5 + w * 0.12) + 0.1
  : (1.35 + hand * 2.0) * (0.55 + w * 0.1) + 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  try { ctx.letterSpacing = '0px'; } catch (e) {}
  var i, jp;
  for (i = 0; i < g.paths.length; i++) {
    if (!g.paths[i] || g.paths[i].length < 2) continue;
    jp = jitter(g.paths[i], seed + i * 977, amp);
    ctx.lineWidth = w;
 if (g.dash) trace(ctx, jp, g.dash, g.sharp); else inkTrace(ctx, jp, g.sharp, w, seed + i * 977);
    if (st.t === 'f' && w >= 1.2) {
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = Math.max(0.6, w * 0.75);
      var jp2 = jitter(g.paths[i], seed + i * 977 + 53, amp * 1.5);
 if (g.dash) trace(ctx, jp2, g.dash, g.sharp); else inkTrace(ctx, jp2, g.sharp, Math.max(0.6, w * 0.72), seed + i * 977 + 53);
      ctx.globalAlpha = 1;
      ctx.lineWidth = w;
    }
  }
  for (i = 0; i < g.dots.length; i++) {
    ctx.beginPath();
    ctx.arc(g.dots[i][0], g.dots[i][1], Math.max(0.9, g.dots[i][2]), 0, Math.PI * 2);
    ctx.fill();
  }
  for (i = 0; i < g.texts.length; i++) drawText(ctx, g.texts[i], color);
  ctx.restore();
}

function draw(ctx, page) {
  var arr = page && page.ink;
  if (!arr || !arr.length) return;
  ctx.save();
  for (var i = 0; i < arr.length; i++) drawStroke(ctx, arr[i]);
  ctx.restore();
}

/* ---------- влучання гумки ---------- */

function distSeg(px, py, x1, y1, x2, y2) {
  var dx = x2 - x1, dy = y2 - y1;
  var len = dx * dx + dy * dy;
  var t = len > 0 ? ((px - x1) * dx + (py - y1) * dy) / len : 0;
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  var qx = x1 + dx * t - px, qy = y1 + dy * t - py;
  return Math.sqrt(qx * qx + qy * qy);
}

function hit(st, x, y, r) {
  var lim = (r || 7) + Math.max(1, num(st.w) || 2) * 0.5;
  var g = geom(st), i, j, p;
  for (i = 0; i < g.paths.length; i++) {
    p = g.paths[i];
    if (p.length === 2 && Math.abs(p[0] - x) < lim && Math.abs(p[1] - y) < lim) return true;
    for (j = 0; j + 3 < p.length; j += 2) {
      if (distSeg(x, y, p[j], p[j + 1], p[j + 2], p[j + 3]) <= lim) return true;
    }
  }
  for (i = 0; i < g.dots.length; i++) {
    var dx = g.dots[i][0] - x, dy = g.dots[i][1] - y;
    if (Math.sqrt(dx * dx + dy * dy) <= lim + g.dots[i][2]) return true;
  }
  return false;
}

NB.ink = {
  SHAPES: SHAPES,
  defaultLen: function (kind) { return DEFAULT_LEN[kind] || 130; },
  geometry: geom,
  draw: draw,
  drawStroke: drawStroke,
  hit: hit
};
})(window.NB);

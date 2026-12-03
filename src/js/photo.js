/* Аналіз фото: колір пасти, нахил, товщина, зв’язність, лінійки */
window.NB = window.NB || {};
(function (NB) {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function percentile(arr, p) {
    var hist = new Uint32Array(256), i, total = arr.length;
    for (i = 0; i < total; i++) hist[arr[i]]++;
    var goal = total * p, acc = 0;
    for (i = 0; i < 256; i++) { acc += hist[i]; if (acc >= goal) return i; }
    return 255;
  }

  function otsu(hist, total) {
    var sum = 0, i;
    for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, thr = 128;
    for (i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      var wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between >= best) { best = between; thr = i; }
    }
    return thr;
  }

 function hsv2rgb(h, s, v) {
 var c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
 var r = 0, g = 0, b = 0, i = Math.floor(h / 60) % 6;
 if (i === 0) { r = c; g = x; } else if (i === 1) { r = x; g = c; }
 else if (i === 2) { g = c; b = x; } else if (i === 3) { g = x; b = c; }
 else if (i === 4) { r = x; b = c; } else { r = c; b = x; }
 return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
 }

 function hue(r, g, b) {
 var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
 if (!d) return 0;
 var h;
 if (mx === r) h = ((g - b) / d) % 6;
 else if (mx === g) h = (b - r) / d + 2;
 else h = (r - g) / d + 4;
 h *= 60;
 return h < 0 ? h + 360 : h;
 }

  function toHex(r, g, b) {
    function h(v) { v = clamp(Math.round(v), 0, 255).toString(16); return v.length < 2 ? '0' + v : v; }
    return '#' + h(r) + h(g) + h(b);
  }

  /* скільки темних пікселів лишається поза лінійками — тобто власне письма */
function textInkRatio(gray, w, h, rules) {
 var i, j, a, b, x, y;
 if (!rules || !rules.lines || !rules.lines.positions) return null;
 var paper = percentile(gray, 0.9);
 var darkThr = Math.max(60, paper - 9);
 var lineOff = Math.max((rules.lines.thickness || 2) + 2, Math.round((rules.lines.spacing || 30) * 0.25));
 var yMask = new Uint8Array(h), xMask = new Uint8Array(w);
 var lp = rules.lines.positions;
 for (i = 0; i < lp.length; i++) {
 a = Math.max(0, Math.round(lp[i]) - lineOff); b = Math.min(h - 1, Math.round(lp[i]) + lineOff);
 for (j = a; j <= b; j++) yMask[j] = 1;
 }
 if (rules.cols && rules.cols.positions) {
 var cp = rules.cols.positions;
 var colOff = (rules.cols.thickness || 2) + 2;
 for (i = 0; i < cp.length; i++) {
 a = Math.max(0, Math.round(cp[i]) - colOff); b = Math.min(w - 1, Math.round(cp[i]) + colOff);
 for (j = a; j <= b; j++) xMask[j] = 1;
 }
 }
 var c = 0;
 for (y = 0; y < h; y++) {
 for (x = 0; x < w; x++) {
 if (gray[y * w + x] < darkThr && !yMask[y] && !xMask[x]) c++;
 }
 }
 return c / (w * h);
}

/* вертикальна лінія поля (зазвичай рожева) — за нею починається письмо */
function detectMargin(gray, w, h) {
 var paper = percentile(gray, 0.9);
 var thr = Math.max(54, paper - 18);
 var x0 = Math.max(2, Math.round(w * 0.04)), x1 = Math.max(x0 + 2, Math.round(w * 0.34));
 var best = -1, bestC = 0;
 function colCount(x) {
 var c = 0;
 for (var y = 0; y < h; y += 2) if (gray[y * w + x] < thr) c++;
 return c;
 }
 for (var x = x0; x <= x1; x++) {
 var c = colCount(x);
 if (c > bestC) { bestC = c; best = x; }
 }
 if (best < 0) return null;
 if (bestC < (h / 2) * 0.55) return null;
 var nb = Math.max(bestC * 0.6, 1);
 if (best - 6 >= 0 && colCount(best - 6) > nb) return null;
 if (best + 6 < w && colCount(best + 6) > nb) return null;
 return { x: best / w };
}

function detectRules(gray, w, h) {
    var i, x, y;
    var paper = percentile(gray, 0.9);
    var darkThr = paper - 9;
    if (darkThr < 60) darkThr = 60;

    function scan(len, other, get) {
      var frac = new Float32Array(len);
      for (var a = 0; a < len; a++) {
        var c = 0;
        for (var b = 0; b < other; b += 2) if (get(a, b) < darkThr) c++;
        frac[a] = c / (other / 2);
      }
      var groups = [], cur = null;
      for (var k = 0; k < len; k++) {
        if (frac[k] > 0.52) {
          if (!cur) cur = { a: k, b: k, sum: 0, n: 0 };
          cur.b = k; cur.sum += k * frac[k]; cur.n += frac[k];
        } else if (cur) {
          groups.push({ pos: cur.sum / cur.n, thickness: cur.b - cur.a + 1 });
          cur = null;
        }
      }
      if (cur) groups.push({ pos: cur.sum / cur.n, thickness: cur.b - cur.a + 1 });
      return groups;
    }

    var rows = scan(h, w, function (a, b) { return gray[a * w + b]; });
    var cols = scan(w, h, function (a, b) { return gray[b * w + a]; });

    function summarise(groups) {
      if (groups.length < 4) return null;
      var gaps = [];
      for (var i = 1; i < groups.length; i++) gaps.push(groups[i].pos - groups[i - 1].pos);
      gaps.sort(function (a, b) { return a - b; });
      var median = gaps[Math.floor(gaps.length / 2)];
      if (!(median > 10 && median < 110)) return null;
      var good = gaps.filter(function (g) { return Math.abs(g - median) < median * 0.22; });
      if (good.length < Math.max(2, gaps.length * 0.5)) return null;
      return { count: groups.length, spacing: median, first: groups[0].pos, last: groups[groups.length - 1].pos, thickness: groups[0].thickness, positions: groups.map(function (g) { return g.pos; }) };
    }

    return { lines: summarise(rows), cols: summarise(cols), paper: paper };
  }

  function rulesToMask(rules, w, h) {
 var m = new Uint8Array(w * h);
 if (!rules) return m;
 var pad = 2;
 function paintLines(group, horizontal) {
 if (!group) return;
 var thick = Math.max(3, group.thickness + pad);
 for (var k = 0; k < group.positions.length; k++) {
 var c = Math.round(group.positions[k]);
 var a = Math.max(0, Math.round(c - thick)), b = Math.min(horizontal ? h : w, Math.round(c + thick));
 for (var i = a; i <= b; i++) {
 if (horizontal) for (var x = 0; x < w; x++) m[i * w + x] = 1;
 else for (var y = 0; y < h; y++) m[y * w + i] = 1;
 }
 }
 }
 paintLines(rules.lines, true);
 paintLines(rules.cols, false);
 return m;
}

function estimateSlant(mask, w, bbox) {
 var bw = bbox.x1 - bbox.x0 + 1;
 var bh = bbox.y1 - bbox.y0 + 1;
 var best = 0, bestScore = -1, bestWidth = 0;
 for (var deg = -22; deg <= 24; deg += 1) {
 var t = Math.tan(deg * Math.PI / 180);
 var span = Math.ceil(bw + bh * Math.abs(t)) + 4;
 var bins = new Float32Array(span);
 var off = Math.ceil(bh * Math.abs(t)) + 2;
 for (var y = bbox.y0; y <= bbox.y1; y += 2) {
 var shift = (y - bbox.y0) * t;
 var row = y * w;
 for (var x = bbox.x0; x <= bbox.x1; x++) {
 if (mask[row + x]) bins[(x - bbox.x0 - shift + off) | 0] += 1;
 }
 }
 var sum = 0, count = 0;
 for (var i = 0; i < bins.length; i++) { if (bins[i]) { sum += bins[i] * bins[i]; count++; } }
 // нормуємо на «ширину» профілю, щоб великий кут не вигравав за рахунок більшої кількості бінів
 var total = 0;
 for (var j = 0; j < bins.length; j++) total += bins[j];
 var score = total ? sum / (total * total) : 0;
 if (score > bestScore) { bestScore = score; best = deg; bestWidth = count; }
 }
 return best;
}

function analyse(img) {
    var maxSide = 900;
    var scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    var w = Math.max(8, Math.round((img.naturalWidth || img.width) * scale));
    var h = Math.max(8, Math.round((img.naturalHeight || img.height) * scale));
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    var data = ctx.getImageData(0, 0, w, h).data;

    var gray = new Uint8ClampedArray(w * h);
    var hist = new Uint32Array(256);
    for (var i = 0, p = 0; i < data.length; i += 4, p++) {
      var g = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) | 0;
      gray[p] = g; hist[g]++;
    }
    var paper = percentile(gray, 0.9);
    var thr = Math.min(otsu(hist, w * h), paper - 16);
    thr = clamp(thr, 24, 225);

    var result = {
 width: w, height: h, paper: paper, threshold: thr,
 inkRatio: 0, ok: false,
 color: '#1f3a6e', slant: 6, weight: 1.6, cursive: 0.5, spacing: 1,
 bodyHeight: 0, ink: { x0: 0, y0: 0, x1: 0, y1: 0 },
 rules: null, preview: null, scale: 1
 };

 // лінійки сторінки: рахуємо ДО аналізу письма, щоб виключити їх зі штрихів
 result.rules = detectRules(gray, w, h);
 result.margin = detectMargin(gray, w, h);
 // 1) лінійки та клітинки прибираємо за довгими серіями: справжній штрих рідко
 // простягається на третину аркуша, а лінія — на всю ширину
 var mask = new Uint8Array(w * h);
 for (var my = 0; my < h; my++) {
 for (var mx = 0; mx < w; mx++) if (gray[my * w + mx] < thr) mask[my * w + mx] = 1;
 }
 // лінію відрізняємо від штриха не довжиною, а ТОНКІСТЮ: суцільна серія понад
 // чверть аркуша, де стовпчик/рядок майже скрізь завтовшки 1–3 пікселі
 function thickV(x, y) {
 var up = 0, dn = 0, yy = y;
 while (yy >= 0 && mask[yy * w + x]) { up++; yy--; }
 yy = y + 1;
 while (yy < h && mask[yy * w + x]) { dn++; yy++; }
 return up + dn;
 }
 function thickH(x, y) {
 var lf = 0, rt = 0, xx = x;
 while (xx >= 0 && mask[y * w + xx]) { lf++; xx--; }
 xx = x + 1;
 while (xx < w && mask[y * w + xx]) { rt++; xx++; }
 return lf + rt;
 }
 var limX = Math.max(30, w * 0.3), limY = Math.max(30, h * 0.3);

 for (var ry4 = 0; ry4 < h; ry4++) {
 var runS = -1;
 for (var rx4 = 0; rx4 <= w; rx4++) {
 var on = rx4 < w && mask[ry4 * w + rx4];
 if (on) { if (runS < 0) runS = rx4; }
 else if (runS >= 0) {
 var len = rx4 - runS;
 if (len >= limX) {
 var thin = 0, total = 0;
 for (var kx = runS; kx < rx4; kx += 2) { total++; if (thickV(kx, ry4) <= 4) thin++; }
 if (total && thin / total > 0.8) {
 for (var kx2 = runS; kx2 < rx4; kx2++) mask[ry4 * w + kx2] = 0;
 }
 }
 runS = -1;
 }
 }
 }

 for (var cx4 = 0; cx4 < w; cx4++) {
 var runV = -1;
 for (var cy4 = 0; cy4 <= h; cy4++) {
 var on2 = cy4 < h && mask[cy4 * w + cx4];
 if (on2) { if (runV < 0) runV = cy4; }
 else if (runV >= 0) {
 var len2 = cy4 - runV;
 if (len2 >= limY) {
 var thin2 = 0, total2 = 0;
 for (var ky = runV; ky < cy4; ky += 2) { total2++; if (thickH(cx4, ky) <= 4) thin2++; }
 if (total2 && thin2 / total2 > 0.8) {
 for (var ky2 = runV; ky2 < cy4; ky2++) mask[ky2 * w + cx4] = 0;
 }
 }
 runV = -1;
 }
 }
 }

 // 2) bbox і прибирання поодиноких крапок
 var x0 = w, y0 = h, x1 = -1, y1 = -1, ink = 0;
 for (var fy = 1; fy < h - 1; fy++) {
 for (var fx = 1; fx < w - 1; fx++) {
 var fidx = fy * w + fx;
 if (!mask[fidx]) continue;
 var n1 = mask[fidx - 1], n2 = mask[fidx + 1], n3 = mask[fidx - w], n4 = mask[fidx + w],
 n5 = mask[fidx - w - 1], n6 = mask[fidx - w + 1], n7 = mask[fidx + w - 1], n8 = mask[fidx + w + 1];
 if (!(n1 || n2 || n3 || n4 || n5 || n6 || n7 || n8)) continue;
 ink++;
 if (fx < x0) x0 = fx; if (fx > x1) x1 = fx;
 if (fy < y0) y0 = fy; if (fy > y1) y1 = fy;
 }
 }

 result.inkRatio = ink / (w * h);
 result.ok = ink > 60 && x1 >= 0;
 if (!result.ok) {
 // навіть на чистому папері шукаємо лінійку — щоб узяти його фоном сторінки
 try { result.rules = detectRules(gray, w, h); } catch (e) { result.rules = null; }
 var RR = result.rules;
 result.norm = {
 lineSpacing: RR && RR.lines ? RR.lines.spacing / h : null,
 firstLine: RR && RR.lines ? RR.lines.first / h : null,
 colSpacing: RR && RR.cols ? RR.cols.spacing / w : null,
 firstCol: RR && RR.cols ? RR.cols.first / w : null,
 marginX: result.margin ? result.margin.x : null,
 body: 0
 };
 return result;
 }

 // прибираємо рамку сканера
 x0 = Math.min(w - 1, x0 + 1); y0 = Math.min(h - 1, y0 + 1);
 x1 = Math.max(0, x1 - 1); y1 = Math.max(0, y1 - 1);
 result.ink = { x0: x0, y0: y0, x1: x1, y1: y1 };

 // смуги письма: ряди зі штрихами, трохи згладжені, з порогом від максимуму
 var bandInk = new Float32Array(h);
 for (var by = y0; by <= y1; by++) {
 var bc = 0;
 for (var bx = x0; bx <= x1; bx++) bc += mask[by * w + bx];
 bandInk[by] = bc;
 }
 var bandSmooth = new Float32Array(h);
 for (var sy2 = y0; sy2 <= y1; sy2++) {
 var acc = 0;
 for (var dy = -2; dy <= 2; dy++) { var pv = sy2 + dy; if (pv >= y0 && pv <= y1) acc += bandInk[pv]; }
 bandSmooth[sy2] = acc / 5;
 }
 var globalMax = 0;
 for (var gm = y0; gm <= y1; gm++) if (bandSmooth[gm] > globalMax) globalMax = bandSmooth[gm];
 var bandThr = Math.max(1, globalMax * 0.12);
 var bands = [], curBand = null;
 for (var ry2 = y0; ry2 <= y1; ry2++) {
 if (bandSmooth[ry2] > bandThr) { if (!curBand) curBand = { y0: ry2, y1: ry2, peak: 0 }; curBand.y1 = ry2; if (bandSmooth[ry2] > curBand.peak) curBand.peak = bandSmooth[ry2]; }
 else if (curBand) { bands.push(curBand); curBand = null; }
 }
 if (curBand) bands.push(curBand);

 // «тіло» літер (без виносних): середнє по смугах, де воно схоже на рядок тексту
 var bodies = [];
 bands.forEach(function (band) {
 if (band.peak < globalMax * 0.18) return;
 var bt = -1, bb = -1;
 for (var yy = band.y0; yy <= band.y1; yy++) {
 if (bandSmooth[yy] > band.peak * 0.45) { if (bt < 0) bt = yy; bb = yy; }
 }
 if (bt < 0) { bt = band.y0; bb = band.y1; }
 var hgt = bb - bt + 1;
 if (hgt >= 3 && hgt <= h * 0.22) bodies.push(hgt);
 });
 bodies.sort(function (a, b) { return a - b; });
 var bodyH = bodies.length ? bodies[Math.floor(bodies.length / 2)] : Math.max(6, (y1 - y0 + 1) / Math.max(1, bands.length));
 result.bodyHeight = bodyH;

 // нахил находимо в межах автів письменника, а не всього аркуша
 var firstBand = bands[0] || { y0: y0, y1: y1 };
 var lastBand = bands[Math.min(bands.length - 1, 1)] || firstBand;
 // у малюванні додатний кут — нахил праворуч, тому знак обертаємо
 result.slant = -estimateSlant(mask, w, { x0: x0, y0: firstBand.y0, x1: x1, y1: lastBand.y1 });

 // товщина штриха: нижній квартиль довжин горизонтальних серій
 var runs = [];
 for (var ryy = y0; ryy <= y1; ryy += 2) {
 var run = 0;
 for (var rxx = x0; rxx <= x1 + 1; rxx++) {
 if (rxx <= x1 && mask[ryy * w + rxx]) run++;
 else if (run) { runs.push(run); run = 0; }
 }
 }
 runs.sort(function (a, b) { return a - b; });
 var stroke = runs.length ? runs[Math.floor(runs.length * 0.2)] : 2;
 result.weight = clamp((stroke / bodyH) * 12, 0.6, 4);

 // зв’язність: скільки окремих серій перетинає рядок на одну «літеру» письма
 var letters = Math.max(3, (x1 - x0) / (bodyH * 0.95));
 var runAvg = 0, sampleRows = 0;
 for (var sy = y0; sy <= y1; sy += 2) {
 var tr = 0, prev = 0;
 for (var sx = x0; sx <= x1; sx++) {
 var v = mask[sy * w + sx];
 if (v && !prev) tr++;
 prev = v;
 }
 if (tr > 0) { runAvg += tr; sampleRows++; }
 }
 runAvg = sampleRows ? runAvg / sampleRows : letters;
 result.cursive = clamp(1.25 - runAvg / letters, 0, 1);
 result.spacing = clamp(0.72 + result.cursive * 0.42, 0.8, 1.2);

 var pR = 0, pG = 0, pB = 0, pN = 0;
 for (var py2 = 0; py2 < h; py2 += 2) {
 for (var px2 = 0; px2 < w; px2 += 2) {
 var pid = py2 * w + px2;
 if (gray[pid] < paper - 8) continue;
 var pof = pid * 4;
 pR += data[pof]; pG += data[pof + 1]; pB += data[pof + 2]; pN++;
 }
 }
 if (!pN) { pR = pG = pB = 220; pN = 1; }
 pR /= pN; pG /= pN; pB /= pN;
 var wb = (pR + pG + pB) / 3;
 var kR = wb / Math.max(pR, 1), kG = wb / Math.max(pG, 1), kB = wb / Math.max(pB, 1);
 // колір пасти: беремо лише пікселі, які схожі на штрих — темні й поруч із
 // папером (у тіней усередині фото такої місцевої контрастності немає)
 var hx = 0, hy = 0, hw = 0, satSum = 0, lumSum = 0;
 var step = Math.max(1, Math.round(Math.max(w, h) / 700));
 for (var cy = y0; cy <= y1; cy += step) {
 for (var cx = x0; cx <= x1; cx += step) {
 var id2 = cy * w + cx;
 if (gray[id2] > paper - 45) continue;
 var bright = false;
 for (var ny = -2; ny <= 2 && !bright; ny++) {
 var yy2 = cy + ny;
 if (yy2 < 0 || yy2 >= h) continue;
 for (var nx = -2; nx <= 2; nx++) {
 var xx2 = cx + nx;
 if (xx2 < 0 || xx2 >= w) continue;
 if (gray[yy2 * w + xx2] > paper - 12) { bright = true; break; }
 }
 }
 if (!bright) continue;
 var off = id2 * 4;
 var pr = Math.min(255, data[off] * kR), pg = Math.min(255, data[off + 1] * kG), pb = Math.min(255, data[off + 2] * kB);
 var mx0 = Math.max(pr, pg, pb), mn0 = Math.min(pr, pg, pb);
 var sat0 = mx0 > 0 ? (mx0 - mn0) / mx0 : 0;
 var dark0 = Math.max(0.1, (paper - gray[id2]) / 255);
 lumSum += (0.299 * pr + 0.587 * pg + 0.114 * pb) * dark0;
 var ang = hue(pr, pg, pb) * Math.PI / 180;
 var wt = dark0 * (0.05 + sat0 * sat0 * 6);
 hx += Math.cos(ang) * wt; hy += Math.sin(ang) * wt; hw += wt;
 satSum += sat0 * wt;
 }
 }
 if (hw > 0) {
 var avgHue = Math.atan2(hy, hx) * 180 / Math.PI;
 if (avgHue < 0) avgHue += 360;
 var avgSat = clamp(satSum / hw, 0.22, 0.78);
 var penLum = clamp(lumSum / hw * 1.2, 48, 100);
 var rgbInk = hsv2rgb(avgHue, avgSat, penLum / 255 * 1.05);
 result.color = toHex(rgbInk[0], rgbInk[1], rgbInk[2]);
 }

 // лінійки сторінки
    result.rules = detectRules(gray, w, h);
    result.textRatio = textInkRatio(gray, w, h, result.rules);

    // прев’ю виділеного письма
    try {
      var pad = Math.round(bodyH * 0.6);
      var cx0 = Math.max(0, x0 - pad), cy0 = Math.max(0, bodyTop - pad * 2);
      var cw = Math.min(w - cx0, (x1 - x0) + pad * 2);
      var chh = Math.min(h - cy0, (bodyBot - bodyTop) + pad * 3);
      if (cw > 8 && chh > 8) {
        var pc = document.createElement('canvas');
        var pw = Math.min(320, cw);
        pc.width = pw; pc.height = Math.max(1, Math.round(chh * pw / cw));
        pc.getContext('2d').drawImage(cv, cx0, cy0, cw, chh, 0, 0, pc.width, pc.height);
        result.preview = pc.toDataURL('image/jpeg', 0.82);
      }
    } catch (e) { /* ignore */ }

    result.scale = 1 / scale;
    result.imageWidth = img.naturalWidth || img.width;
    result.imageHeight = img.naturalHeight || img.height;
    // нормалізовані координати (0..1) для калібрування сітки
    if (result.rules) {
      var R = result.rules;
      result.norm = {
        lineSpacing: R.lines ? R.lines.spacing / h : null,
        firstLine: R.lines ? R.lines.first / h : null,
        colSpacing: R.cols ? R.cols.spacing / w : null,
        firstCol: R.cols ? R.cols.first / w : null,
        marginX: result.margin ? result.margin.x : null,
        body: bodyH / h
      };
    } else {
      result.norm = { lineSpacing: null, firstLine: null, colSpacing: null, firstCol: null, marginX: result.margin ? result.margin.x : null, body: bodyH / h };
    }
    return result;
  }

  NB.photo = { analyse: analyse };
})(window.NB);
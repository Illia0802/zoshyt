/* Каталог шрифтів + завантаження власних */
window.NB = window.NB || {};
(function (NB) {
  'use strict';

  var FALLBACK = '"Segoe Script", "Segoe Print", "Ink Free", "Comic Sans MS", cursive';

  // style: print | cursive | script | brush | display
  var BUILTIN = [
 { id: 'Caveat', name: 'Caveat', hint: 'звичайний рукопис', slant: 8, weight: 1.5, style: 'cursive', spacing: 0.95 },
 { id: 'Marck Script', name: 'Marck Script', hint: 'каліграфічний курсив', slant: 13, weight: 1.35, style: 'cursive', spacing: 0.92 },
 { id: 'Прописи', name: 'Прописи', family: 'Marck Script', hint: 'шкільний курсив', slant: 15, weight: 1.5, style: 'cursive', spacing: 0.95, school: true, oblique: true, favourite: true },
 { id: 'Bad Script', name: 'Bad Script', hint: 'тонкий шкільний курсив', slant: 6, weight: 0.95, style: 'cursive', spacing: 1.0, school: true },
    { id: 'Neucha',          name: 'Neucha',        hint: 'шкільний друкований',  slant: 1,  weight: 1.7, style: 'print',    spacing: 1.12 },
    { id: 'Pangolin',        name: 'Pangolin',      hint: 'округлий друкований',  slant: 1,  weight: 2.0, style: 'print',    spacing: 1.05 },
    { id: 'Balsamiq Sans',   name: 'Balsamiq',      hint: 'розкутий друк',        slant: 0,  weight: 2.2, style: 'print',    spacing: 1.0 },
    { id: 'M PLUS Rounded 1c', name: 'M PLUS Rounded', hint: 'акуратний округлий', slant: 0, weight: 1.9, style: 'print',    spacing: 1.0 },
    { id: 'Amatic SC',       name: 'Amatic',        hint: 'вузькі рукописні',     slant: 0,  weight: 1.0, style: 'print',    spacing: 0.88 },
    { id: 'Pacifico',        name: 'Pacifico',      hint: 'невимушений скрипт',   slant: 9,  weight: 3.0, style: 'script',   spacing: 0.95 },
    { id: 'Comforter',       name: 'Comforter',     hint: 'пензель',              slant: 12, weight: 2.6, style: 'brush',    spacing: 0.95 },
    { id: 'Lobster',         name: 'Lobster',       hint: 'жирний скрипт',        slant: 5,  weight: 3.4, style: 'script',   spacing: 0.9 },
    { id: 'Yeseva One',      name: 'Yeseva',        hint: 'елегантний',           slant: 0,  weight: 2.4, style: 'display',  spacing: 1.0 },
    { id: 'Segoe Script',    name: 'Segoe Script',  hint: 'системний рукопис',    slant: 12, weight: 1.6, style: 'cursive',  spacing: 1.0, system: true },
    { id: 'Segoe Print',     name: 'Segoe Print',   hint: 'системний друкований', slant: 3,  weight: 2.0, style: 'print',    spacing: 1.05, system: true },
    { id: 'Ink Free',        name: 'Ink Free',      hint: 'системний олівець',    slant: 6,  weight: 1.2, style: 'cursive',  spacing: 1.0, system: true },
    { id: 'Bradley Hand',    name: 'Bradley Hand',  hint: 'системний (macOS)',    slant: 5,  weight: 1.6, style: 'print',    spacing: 1.02, system: true },
    { id: 'Comic Sans MS',   name: 'Comic Sans',    hint: 'системний округлий',   slant: 0,  weight: 2.1, style: 'print',    spacing: 1.0, system: true }
  ];

  var uploaded = [];
  var loaded = Object.create(null);

  function stack(family) {
    return '"' + family + '", ' + FALLBACK;
  }

  function list() {
    return BUILTIN.concat(uploaded);
  }

  function get(id) {
    return list().filter(function (f) { return f.id === id; })[0] || list()[0];
  }

  function loadOne(entry) {
    if (!entry || loaded[entry.id]) return Promise.resolve();
    loaded[entry.id] = true;
    var spec = '400 16px ' + JSON.stringify(entry.family || entry.id);
    var p = (document.fonts && document.fonts.load) ? document.fonts.load(spec, 'Життя 12') : Promise.resolve();
    return Promise.resolve(p).catch(function () {}).then(function () {
      return document.fonts.load('700 16px ' + JSON.stringify(entry.family || entry.id), 'Жи').catch(function () {});
    });
  }

  function ensure(list_) {
    var ids = list_ || [];
    return Promise.all(ids.map(function (id) { return loadOne(get(id)); }));
  }

  function registerUploaded(name, dataUrl, extra) {
    var family = name;
    var face = new FontFace(family, 'url(' + dataUrl + ')');
    return face.load().then(function (f) {
      document.fonts.add(f);
      var entry = {
        id: family, name: name, family: family, hint: 'ваш шрифт',
        slant: 0, weight: 1.8, style: 'print', spacing: 1,
        custom: true, dataUrl: dataUrl
      };
      if (extra) { for (var k in extra) entry[k] = extra[k]; }
      var existing = uploaded.filter(function (u) { return u.id === family; })[0];
      if (!existing) uploaded.push(entry);
      loaded[family] = true;
      return entry;
    });
  }

  function registerMy(entry) {
  if (!entry || !entry.id) return null;
  var e = {
    id: entry.id, name: entry.name || entry.id, family: entry.family || entry.baseFont || entry.id,
    hint: entry.hint || 'з фото', slant: entry.slant || 0, weight: entry.weight || 1.6,
    style: entry.style || 'cursive', spacing: entry.spacing || 1,
    my: true, baseFont: entry.baseFont || null
  };
  var i = -1;
  for (var k = 0; k < uploaded.length; k++) if (uploaded[k].id === e.id) { i = k; break; }
  if (i >= 0) uploaded[i] = e; else uploaded.push(e);
  loaded[e.id] = true;
  return e;
}

function addFromPhoto(m, baseId) {
  var ranked = rank(m);
  var base = baseId ? get(baseId) : (ranked[0] ? ranked[0].font : get('Caveat'));
 // шкільне письмо — це нахилений злитий курсив: беремо за основу «Прописи»
 if (m && (m.cursive || 0) >= 0.85 && get('Прописи')) base = get('Прописи');
  var name = 'Мій почерк';
  var n = 2;
  while (list().some(function (f) { return f.id === name; })) name = 'Мій почерк ' + n++;
  return registerMy({
    id: name, name: name, family: base.family || base.id,
    hint: 'з фото · ' + base.name, baseFont: base.id,
    slant: m && m.slant || 0, weight: m && m.weight || 1.6,
    style: base.style || 'cursive', spacing: base.spacing || 1
  });
}

function addFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(reader.error || new Error('Не вдалося прочитати файл')); };
      reader.onload = function () {
        var dataUrl = String(reader.result);
        var base = file.name.replace(/\.[^.]+$/, '').replace(/[^\wА-Яа-яІіЇїЄєҐґ]+/g, ' ').trim() || 'Мій шрифт';
        var name = base;
        var n = 2;
        while (list().some(function (f) { return f.id === name; })) { name = base + ' ' + n++; }
        registerUploaded(name, dataUrl).then(resolve, reject);
      };
      reader.readAsDataURL(file);
    });
  }

  function score(entry, m) {
    var s = 0;
    s += Math.abs((entry.slant || 0) - (m.slant || 0)) * 0.55;
    s += Math.abs((entry.weight || 1.8) - (m.weight || 1.8)) * 7.5;
    var want = m.cursive > 0.62 ? 'cursive' : (m.cursive < 0.34 ? 'print' : 'any');
    if (want !== 'any') {
      var eCurs = entry.style === 'cursive' || entry.style === 'script' || entry.style === 'brush';
      var expectCurs = want === 'cursive';
      if (eCurs !== expectCurs) s += 9;
      if (entry.style === 'display') s += 4;
    } else if (entry.style === 'display') {
      s += 3;
    }
    s += Math.abs((entry.spacing || 1) - (m.spacing || 1)) * 4;
 if (entry.system) s += 2.5;
 if ((m.cursive || 0) > 0.8 && (m.weight || 9) < 1.7 && entry.school) s -= 1.6;
    if ((m.cursive || 0) > 0.85 && entry.favourite) s -= 12;
    return s;
  }

  function rank(m) {
    return list()
      .filter(function (f) { return !f.system || isSystemAvailable(f); })
      .map(function (f) { return { font: f, s: score(f, m) }; })
      .sort(function (a, b) { return a.s - b.s; })
      .slice(0, 3)
      .map(function (r, i) {
        return { font: r.font, match: Math.max(52, Math.round(96 - r.s * 2.4 - i * 3)) };
      });
  }

  var sysCache = Object.create(null);
  function isSystemAvailable(entry) {
    if (!(entry.id in sysCache)) {
      try {
        sysCache[entry.id] = document.fonts ? document.fonts.check('16px "' + entry.id + '"') : false;
      } catch (e) { sysCache[entry.id] = false; }
    }
    return sysCache[entry.id];
  }

  /* Чи це рукописний курсив, у якому літери зливаються в одне письмо */
  function isCursive(id) {
    var f = get(id);
    return !!(f && f.style === 'cursive');
  }

  NB.fonts = {
    list: list, get: get, stack: stack, ensure: ensure, isCursive: isCursive,
    addFile: addFile, registerUploaded: registerUploaded, registerMy: registerMy, addFromPhoto: addFromPhoto, rank: rank,
    isSystemAvailable: isSystemAvailable
  };
})(window.NB);
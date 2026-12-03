/* Аішка — локальна помічниця з письма: розуміє команди українською і перетворює їх на дії зі сторінками. */
(function (window) {
  'use strict';
  var NB = window.NB = window.NB || {};
  var ai = NB.ai || (NB.ai = {});

/* Схоже на готовий текст для дослівного запису (а не команду/питання) */
function looksLikeDictation(msg) {
 var t = String(msg == null ? '' : msg).trim();
 if (!t) return false;
 var body = t.replace(/^(будь\s+ласка,?\s*)?(напиши|запиши|перепиши|впиши|додай|заповни|перенеси|скопіюй|вставити|встав|надрукуй|пиши)\b[^:\n]*[:\n]\s*/i, '');
 if (body !== t) t = body.trim();
 var mc = t.match(/^(?:напиши|напишіть|запиши|запишіть|перепиши|впиши|додай|заповни|заповніть|перенеси|скопіюй|надрукуй|встав|пиши|продиктуй|занотуй)\b([\s\S]*)$/i);
 if (mc) {
  var tail = mc[1], colon2 = tail.indexOf(':');
  if (colon2 >= 0 && tail.slice(colon2 + 1).trim().length >= 100) return true;
 }
 if (t.length > 260) return true;
 if (/\n\s*\n/.test(t)) return true;
 var lines = t.split(/\n/).filter(function (x) { return x.trim(); });
 if (lines.length >= 4 && t.length > 160) return true;
 if (/:\s*\S[\s\S]{110,}$/.test(t)) return true;
 return false;
}

  var mcanvas = null, mctx = null;
  function ctx2d() {
    if (!mctx) { mcanvas = document.createElement('canvas'); mctx = mcanvas.getContext('2d'); }
    return mctx;
  }

  var COLORS = [
    { keys: ['син', 'блакитн'], hex: '#1f3a6e', name: 'синій' },
    { keys: ['чорн'], hex: '#16181d', name: 'чорний' },
    { keys: ['червон'], hex: '#b0342b', name: 'червоний' },
    { keys: ['зелен'], hex: '#1d6b4f', name: 'зелений' },
    { keys: ['фіолет', 'бузков', 'лілов'], hex: '#5b4b8a', name: 'фіолетовий' },
    { keys: ['жовт', 'золот'], hex: '#b8860b', name: 'золотий' },
    { keys: ['сір', 'графіт'], hex: '#6d6d6d', name: 'сірий' },
    { keys: ['помаранч', 'оранж'], hex: '#c2621a', name: 'помаранчевий' },
    { keys: ['бірюз'], hex: '#0f6b6b', name: 'бірюзовий' }
  ];

  var PAGE_WORDS = ['перш', 'друг', 'трет', 'четверт', "п'ят", 'шост', 'сьом', 'восьм', "дев'ят", 'десят'];

  var HELP = [
    'Я вмію те саме, що й ви, і трохи більше:',
    '• Писати під диктовку — просто надішліть текст, і я розставлю його по рядках; як не влазить, відкрию нову сторінку.',
    '• Заголовки — «заголовок: Домашня робота» (по центру, крупніше).',
    '• Стиль — «зроби крупніше», «товстіше», «колір синій», «по центру», «шрифт Прописи», «курсив».',
    '• Сторінки — «нова сторінка в клітинку», «перейди на сторінку 2», «видали сторінку 3».',
    '• Написи — «перемісти на 2 рядки вниз», «продублюй», «видали останній».',
    '• Рядки — Alt+клік по рядку робить його окремим написом; кнопка «Розбити на рядки» ділить весь абзац.',
    '• Вирівнювання — «по центру», «праворуч», «по ширині».',
    '• Лапки й тире — самі стають рукописними: « » → „ “, довге тире — коротке.',
    '• Історія — «скасуй», «поверни».',
    '• Експорт — «збережи png», «надрукуй», «збережи проєкт».',
    '• Питання — «скільки сторінок?», «що на сторінці 2?».',
    'Тексти я не вигадую — пишу те, що ви продиктуєте. Якщо треба змінити вигляд — скажіть, наприклад: «колір синій» або «зроби крупніше».'
  ].join('\n');

  var INTRO = 'Я Аішка — помічниця з письма. Ви диктуєте — я пишу на сторінках вашим почерком: розставляю рядки, переношу слова, відкриваю нові аркуші. Можу ще змінювати шрифт, пасту, товщину, рухати й прибирати написи. Скажіть «допомога» — покажу все.';

  var CHIPS = ['Що ти вмієш?', 'Скільки сторінок?', 'Нова сторінка', 'Колір синій', 'Скасуй'];

  function low(s) { return String(s == null ? '' : s).toLowerCase().replace(/[’ʼ`]/g, "'"); }
  function any(s, words) { for (var i = 0; i < words.length; i++) if (s.indexOf(words[i]) >= 0) return true; return false; }
  function clean(t) { return String(t || '').replace(/^[\s:,.\-—–«»"'`]+/, '').replace(/[\s]+$/, ''); }
  function short(t, n) { var s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function plural(n, one, few, many) {
    var n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  function findFont(name, fonts) {
    var n = low(name).trim();
    if (!n) return null;
    var list = fonts || [];
    var i;
    for (i = 0; i < list.length; i++) if (low(list[i].id) === n || low(list[i].name) === n) return list[i];
    for (i = 0; i < list.length; i++) {
      var f = list[i];
      if (low(f.id).indexOf(n) >= 0 || low(f.name).indexOf(n) >= 0 || n.indexOf(low(f.name)) >= 0) return f;
    }
    var alias = [
      [['пропис', 'шкільн', 'зошит'], 'Прописи'],
      [['каліграф', 'красив'], 'Marck Script'],
      [['друкован', 'рівн'], 'Neucha'],
      [['тонк', 'легк'], 'Bad Script'],
      [['весел', 'дитяч'], 'Pangolin'],
      [['акуратн', 'прост'], 'Balsamiq Sans'],
      [['казков'], 'Comforter'],
      [['недбал', 'швидк'], 'Caveat']
    ];
    for (i = 0; i < alias.length; i++) {
      if (any(n, alias[i][0])) {
        for (var j = 0; j < list.length; j++) if (list[j].id === alias[i][1]) return list[j];
      }
    }
    if (any(n, ['мій', 'власн', 'свій'])) {
      for (i = 0; i < list.length; i++) if (list[i].my || list[i].custom) return list[i];
    }
    return null;
  }

  function findColor(s) {
    for (var i = 0; i < COLORS.length; i++) if (any(s, COLORS[i].keys)) return COLORS[i];
    return null;
  }

  function pageRef(work) {
    var m = work.match(/(?:на\s+)?(?:сторін[^\s\d]*|сторін[^\s\d]*|аркуш[^\s\d]*)\s*(?:№\s*)?(\d+)/i);
    if (!m) m = work.match(/(?:на\s+)?(\d+)\s*(?:-?[^\s\d]{0,3})?\s*(?:сторін[^\s\d]*|сторін[^\s\d]*|аркуш[^\s\d]*)/i);
    var n = null, start = -1, end = -1;
    if (m) { n = parseInt(m[1], 10); start = m.index; end = m.index + m[0].length; }
    else {
      var w = work.match(/(?:на\s+)?(\S+)\s+(?:сторін[^\s\d]*|сторін[^\s\d]*|аркуш[^\s\d]*)/i);
      if (w) {
        var idx = -1;
        for (var i = 0; i < PAGE_WORDS.length; i++) if (low(w[1]).indexOf(PAGE_WORDS[i]) === 0) { idx = i; break; }
        if (idx >= 0) { n = idx + 1; start = w.index; end = w.index + w[0].length; }
      }
    }
    if (n == null || n < 1) return null;
    return { n: n, work: (work.slice(0, start) + ' ' + work.slice(end)).replace(/[ \t]{2,}/g, ' ') };
  }

  function rowRef(work) {
    var m = work.match(/ряд(?:ок|ку|ка|ки)?\s*(?:№\s*)?(\d+)/i) || work.match(/(\d+)\s*(?:-?[^\s\d]{0,3})?\s*рядк/i);
    if (!m) return null;
    var n = parseInt(m[1], 10);
    if (!(n >= 1)) return null;
    return { n: n, work: (work.slice(0, m.index) + ' ' + work.slice(m.index + m[0].length)).replace(/[ \t]{2,}/g, ' ') };
  }

  function extractAfter(orig, keys) {
    var l = low(orig), best = -1, len = 0, i;
    for (i = 0; i < keys.length; i++) {
      var at = l.indexOf(keys[i]);
      if (at >= 0 && (best < 0 || at < best)) { best = at; len = keys[i].length; }
    }
    if (best < 0) return '';
    var rest = orig.slice(best + len);
    var q = rest.match(/«([\s\S]*?)»/) || rest.match(/“([\s\S]*?)”/) || rest.match(/"([\s\S]*?)"/);
    if (q) return clean(q[1]);
    rest = rest.replace(/^[\s:,.\-—–]*/, '');
    rest = rest.replace(/^(мені|мене|будь\s+ласка|таке|такий|таку|текст|усе|все)\s+/i, '');
    return clean(rest);
  }

  function maxRows(page) {
    var rowU = NB.render.rowUnit(page);
    var sz = NB.render.size(page);
 return Math.max(1, Math.floor((sz.h - page.marginY - rowU * 0.9) / rowU));
  }

  function fullCols(page) {
    return Math.max(4, Math.floor(NB.render.contentWidth(page) / NB.render.colStep(page)));
  }

  function blockRows(page, text, st) {
    var probe = {
      id: 'probe', row: 0, col: 0, text: text,
      font: st.font, size: st.size, bold: st.bold, italic: st.italic,
      align: st.align, widthCols: st.widthCols, lineGap: st.lineGap,
      tracking: st.tracking || 0, stroke: st.stroke || 0, color: st.color, opacity: 1
    };
    var L = NB.render.layout(ctx2d(), page, probe);
    return Math.max(1, Math.ceil((L.lines.length * L.adv) / NB.render.rowUnit(page)));
  }

  function firstFreeRow(page) {
    var rowU = NB.render.rowUnit(page), max = 0;
    (page.blocks || []).forEach(function (b) {
      var L = NB.render.layout(ctx2d(), page, b);
      var r = b.row + Math.ceil((L.lines.length * L.adv) / rowU);
      if (r > max) max = r;
    });
    return max;
  }

  function describePage(p, idx) {
    var n = (p.blocks || []).length;
    var head = 'Сторінка ' + (idx + 1) + (p.bg && p.bg.src ? ' (з фото)' : '') + ': ';
    if (!n) return head + 'порожня.';
    var parts = [];
    for (var i = 0; i < Math.min(3, n); i++) parts.push('«' + short(p.blocks[i].text, 38) + '»');
    return head + n + ' ' + plural(n, 'напис', 'написи', 'написів') + ' — ' + parts.join(', ') + (n > 3 ? ' та інші.' : '.');
  }

  function describeDoc(doc) {
    var pages = doc.pages || [];
    var blocks = 0;
    pages.forEach(function (p) { blocks += (p.blocks || []).length; });
    return 'У зошиті ' + pages.length + ' ' + plural(pages.length, 'сторінка', 'сторінки', 'сторінок') +
      ' і ' + blocks + ' ' + plural(blocks, 'напис', 'написи', 'написів') + '. Зараз відкрита ' + (doc.active + 1) + '-та.';
  }

  function pageClone(src) {
 return {
  id: 'virt', paper: src.paper, size: src.size, w: NB.render.size(src).w, h: NB.render.size(src).h,
  cell: src.cell, line: src.line, marginX: src.marginX, marginY: src.marginY,
  marginRight: src.marginRight, showRules: src.showRules, bg: { src: null }, blocks: []
 };
}

/* Розкладка диктовки: кожен абзац — окремий напис, рівно по рядках і в межах полів. */
function planText(doc, text, opts) {
 var pages = (doc.pages || []).slice();
 var d = doc.defaults || {};
 var o = opts || {};
 var plan = [];
 if (!pages.length) return plan;
 var lastIdx = pages.length - 1;
 var pageIdx = o.page ? Math.max(0, Math.min(o.page - 1, lastIdx)) : Math.max(0, Math.min(doc.active || 0, lastIdx));

 function pageAt(i) {
  while (pages.length <= i) pages.push(pageClone(pages[pages.length - 1]));
  return pages[i];
 }

 var page = pageAt(pageIdx);
 var last = (page.blocks && page.blocks.length) ? page.blocks[page.blocks.length - 1] : null;
 var base = {
  font: o.font || (last && last.font) || d.font || 'Caveat',
  size: o.size || (last && last.size) || d.size || 26,
  color: o.color || (last && last.color) || d.color || '#1f3a6e',
  bold: false, italic: !!d.italic,
  align: 'left',
  lineGap: (last && last.lineGap) || d.lineGap || 1,
  tracking: 0,
  stroke: last ? (last.stroke || 0) : (d.stroke == null ? 0 : d.stroke),
  opacity: 1,
  widthCols: fullCols(page)
 };
 var paras = String(text || '').split(/\n{2,}/).map(function (t) {
  return t.replace(/^\s+/, '').replace(/\s+$/, '');
 }).filter(function (t) { return t.length > 0; });
 if (!paras.length) return plan;

 var row = o.row != null ? Math.max(0, o.row - 1) : firstFreeRow(page);
 var lastPage = pageIdx;
 function freshPage() {
  pageIdx++;
  plan.push({ op: 'newPage', at: pageIdx, from: pageIdx - 1 });
  pageAt(pageIdx);
  row = 0;
 }
 if (row >= maxRows(page)) freshPage();

 paras.forEach(function (para) {
  var isHead = !!o.heading || /^#\s?/.test(para);
  var body = isHead ? para.replace(/^#\s?/, '') : para;
  if (NB.render && NB.render.typography) body = NB.render.typography(body);
  var st = Object.assign({}, base);
  if (isHead) { st.size = Math.round(base.size * 1.32); st.bold = true; st.align = 'center'; }
  var pg = pageAt(pageIdx);
  var probe = {
   id: 'probe', row: 0, col: 0, text: body,
   font: st.font, size: st.size, bold: st.bold, italic: st.italic,
   align: st.align, widthCols: st.widthCols, lineGap: st.lineGap,
   tracking: st.tracking || 0, stroke: st.stroke || 0, color: st.color, opacity: 1
  };
  var L = NB.render.layout(ctx2d(), pg, probe);
  var lines = L.lines.map(function (l) { return l.text; });
  var rowU = NB.render.rowUnit(pg);
  var adv = L.adv || rowU;
  var perPage = maxRows(pg);
  var take = Math.max(1, Math.min(perPage, Math.floor(perPage * rowU / Math.max(1, adv))));
  var first = true;
  for (var i = 0; i < lines.length; i += take) {
   var chunk = lines.slice(i, i + take).join('\n');
   var cLines = Math.min(take, lines.length - i);
   var rows = Math.max(1, Math.ceil(cLines * adv / rowU));
   if (row + rows > maxRows(pages[pageIdx])) freshPage();
   plan.push({ op: 'write', page: pageIdx, row: row, col: 0, text: chunk, style: st, heading: isHead && first });
   lastPage = pageIdx;
   first = false;
   row += rows + 1;
  }
 });
 plan.push({ op: 'focus', page: lastPage });
 return plan;
}

function styleFrom(s, fonts) {
    var props = {}, said = [], hit = false;
    var m;
    var c = findColor(s);
    var wantsColor = any(s, ['колір', 'кольор', 'паст', 'чорнил', 'барв', 'писати', 'пиши']);
    if (c && (wantsColor || s.trim().split(/\s+/).length <= 3)) {
      props.color = c.hex; said.push('колір ' + c.name); hit = true;
    }
    m = s.match(/розмір\w*\s*(\d+)/);
    if (m) { props.size = Math.max(8, parseInt(m[1], 10)); said.push('розмір ' + props.size + ' px'); hit = true; }
    else if (any(s, ['більш', 'крупніш', 'збільш', 'побільш'])) { props.sizeMul = 1.15; said.push('трохи більший розмір'); hit = true; }
    else if (any(s, ['менш', 'дрібніш', 'зменш', 'поменш'])) { props.sizeMul = 0.87; said.push('трохи менший розмір'); hit = true; }
    m = s.match(/товщин\w*\s*([\d.,]+)/);
    if (m) { props.stroke = Math.max(0, parseFloat(String(m[1]).replace(',', '.'))); said.push('товщина ' + props.stroke); hit = true; }
    else if (any(s, ['товщ', 'жирніш', 'жирніше', 'натиск'])) { props.strokeDelta = 0.35; said.push('товща паста'); hit = true; }
    else if (any(s, ['тонш', 'тонше', 'легш', 'легше'])) { props.strokeDelta = -0.35; said.push('тонша паста'); hit = true; }
    if (any(s, ['по центр', 'центру', 'посередин'])) { props.align = 'center'; said.push('по центру'); hit = true; }
    else if (any(s, ['зліва', 'ліворуч', 'ліво', 'вліво'])) { props.align = 'left'; said.push('зліва'); hit = true; }
    else if (any(s, ['справа', 'праворуч', 'право', 'вправо'])) { props.align = 'right'; said.push('справа'); hit = true; }
    else if (any(s, ['по ширині', 'на всю ширину', 'розтягни'])) { props.align = 'justify'; said.push('по ширині'); hit = true; }
    if (any(s, ['курсив', 'похил'])) {
      props.italic = !any(s, ['без курсиву', 'прибери курсив', 'без похилу', 'рівно']);
      said.push(props.italic ? 'курсив' : 'без курсиву'); hit = true;
    }
    if (any(s, ['жирн'])) {
      props.bold = !any(s, ['без жирн', 'прибери жирн', 'не жирн']);
      said.push(props.bold ? 'жирніше' : 'без жирного'); hit = true;
    }
    if (any(s, ['шрифт', 'почерк'])) {
      var f = findFont(s, fonts);
      if (f) { props.font = f.id; said.push('шрифт «' + f.name + '»'); hit = true; }
    }
    if (!hit) return null;
    return { hit: true, props: props, said: 'Оновлюю: ' + said.join(', ') + '.' };
  }

  function rawAfter(orig, keys) {
    var l = low(orig), best = -1, len = 0, i;
    for (i = 0; i < keys.length; i++) {
      var at = l.indexOf(keys[i]);
      if (at >= 0 && (best < 0 || at < best)) { best = at; len = keys[i].length; }
    }
    if (best < 0) return '';
    return orig.slice(best + len);
  }

  var WRITE_KEYS = ['напиши', 'напишіть', 'написати', 'запиши', 'запишіть', 'записати', 'надрукуй', 'внеси', 'перепиши', 'перепишіть', 'продиктуй', 'впиши', 'додай текст', 'занотуй', 'відтвори', 'заповни', 'заповніть', 'заповнюй', 'скопіюй як текст'];

  function parse(msg, ctx) {
    var orig = String(msg == null ? '' : msg).replace(/\s+$/, '');
    if (!orig.trim()) return { say: 'Напишіть, що зробити — я поруч.' };
    var doc = ctx || {};
    var pages = doc.pages || [];
    var fonts = doc.fonts || [];
    var s = ' ' + low(orig) + ' ';

    if (any(s, ['що ти вмієш', 'що вмієш', 'що можеш', 'допомо', 'команд', 'як користуватись', 'help'])) return { say: HELP };
    if (any(s, ['хто ти', 'як тебе звати', 'ти хто'])) return { say: INTRO };
    if (/^\s*(привіт|вітаю|доброго дня|добрий день|хай|здоров)\w*[!.,\s]*$/.test(s)) return { say: 'Вітаю! Готова писати — надиктуйте текст або скажіть, що змінити на сторінці.' };
    if (any(s, ['дякую', 'спасибі']) && orig.length < 40) return { say: 'Завжди рада. Пишіть, як буде потреба.' };

    var work = orig;
 var cmdish = orig.trim().split(/\s+/).length <= 14 && !/\n{2,}/.test(orig);
 var pr = cmdish ? pageRef(work) : null;
 var pageNum = pr ? pr.n : null;
 if (pr) work = pr.work;
 var rr = cmdish ? rowRef(work) : null;
 var rowNum = rr ? rr.n : null;
 if (rr) work = rr.work;
    var w = ' ' + low(work) + ' ';
 var wlLow = low(work).trim();
 var words = wlLow ? wlLow.split(/\s+/).length : 0;
 var explicit = /^(напиши|напишіть|запиши|запишіть|надрукуй|внеси|впиши|продиктуй|занотуй|перепиши|перепишіть|заповни|заповніть|заповнюй)\b/.test(wlLow);
 var shortCmd = words <= 14 && !/\n{2,}/.test(work);

    if (!explicit && any(s, ['скасуй', 'відміни', 'відкат', 'undo'])) return { say: 'Скасовую останню дію.', plan: [{ op: 'undo' }] };
    if (!explicit && any(s, ['поверни', 'redo'])) return { say: 'Повертаю скасоване.', plan: [{ op: 'redo' }] };

    if (!explicit && any(s, ['збережи', 'зберегти', 'експорт', 'скачай', 'завантаж', 'надрукуй', 'друк', 'pdf'])) {
      if (any(s, ['pdf', 'друк'])) return { say: 'Відкриваю вікно друку — там можна зберегти PDF.', plan: [{ op: 'export', kind: 'pdf' }] };
      if (any(s, ['json', 'проєкт', 'проект'])) return { say: 'Зберігаю проєкт файлом .json.', plan: [{ op: 'export', kind: 'json' }] };
      if (any(s, ['png', 'картинк', 'зображенн', 'малюнок'])) return { say: 'Зберігаю сторінку як PNG.', plan: [{ op: 'export', kind: 'png' }] };
    }

    if (!explicit && shortCmd && any(w, ['скільки сторінок', 'скільки аркушів', 'скільки написів', 'скільки в мене'])) return { say: describeDoc(doc) };
    if (!explicit && shortCmd && any(s, ['що на сторінці', 'що написано', 'прочитай', 'перекажи', 'що там', 'що на аркуші'])) {
      var idx = pageNum ? pageNum - 1 : doc.active;
      var pg = pages[idx];
      if (!pg) return { say: 'Такої сторінки немає — у зошиті ' + pages.length + '.' };
      return { say: describePage(pg, idx) };
    }

    if (!explicit && words <= 8 && any(w, ['живіш', 'природніш', 'нерівніш', 'не так ідеально', 'як від руки', 'людяніш'])) {
      return { say: 'Додаю письму живості — не ідеально рівно, як від руки.', plan: [{ op: 'hand', live: 0.78 }] };
    }

    if (!explicit && words <= 8 && any(w, ['рівніш', 'ідеальн', 'акуратн', 'каліграф', 'чекпурн']) &&
      any(w, ['письм', 'почерк', 'рівн', 'зроби', 'зробити', 'пиши'])) {
      return { say: 'Роблю письмо рівнішим.', plan: [{ op: 'hand', live: 0.22 }] };
    }

    if (!explicit && words <= 8 && any(w, ['сторінк', 'аркуш']) && any(w, ['стил', 'фото', 'почерк'])) {
      if (!doc.photoStyle) return { say: 'Спершу натисніть 📷 біля поля вводу й дайте фото сторінки з бажаним стилем — далі я зроблю таку сторінку.' };
      return { say: 'Роблю сторінку в стилі фото.', plan: [{ op: 'newStyledPage' }] };
    }

    if (!explicit && shortCmd && any(w, ['нова сторінк', 'нову сторінк', 'додай сторінк', 'новий аркуш', 'додай аркуш', 'наступна сторінка', 'наступну сторінку', 'ще сторінку'])) {
      var paper = any(w, ['клітин', 'клет']) ? 'grid' : (any(w, ['лінійн', 'лінійк']) ? 'lined' : null);
      return {
        say: paper === 'grid' ? 'Додаю сторінку в клітинку.' : (paper === 'lined' ? 'Додаю сторінку в лінійку.' : 'Додаю нову сторінку.'),
        plan: [{ op: 'newPage', paper: paper, at: pages.length, activate: true }]
      };
    }

    if (!explicit && shortCmd && any(w, ['перейд', 'відкрий', 'покажи', 'переключ', 'йди на'])) {
      if (pageNum) {
        if (pageNum > pages.length) return { say: 'У зошиті лише ' + pages.length + ' ' + plural(pages.length, 'сторінка', 'сторінки', 'сторінок') + '.' };
        return { say: 'Відкриваю сторінку ' + pageNum + '.', plan: [{ op: 'goto', page: pageNum }] };
      }
      if (any(w, ['сторінк', 'аркуш'])) return { say: 'Скажіть номер, наприклад: «перейди на сторінку 2».' };
    }

    if (!explicit && shortCmd && any(w, ['видали', 'прибери', 'стерти', 'стеріти', 'позбудься'])) {
      if (pageNum || any(w, ['сторінк', 'аркуш'])) {
        var del = pageNum || (any(w, ['останн', 'цю']) ? doc.active + 1 : null);
        if (!del) return { say: 'Яку сторінку прибрати? Скажіть номер.' };
        if (pages.length === 1) return { say: 'Має лишитися хоча б одна сторінка.' };
        return { say: 'Прибираю сторінку ' + del + '.', plan: [{ op: 'deletePage', page: del }] };
      }
      if (any(w, ['все', 'всі написи', 'усе', 'всю сторінку'])) return { say: 'Прибираю всі написи зі сторінки.', plan: [{ op: 'clearPage' }] };
      return { say: 'Прибираю напис.', plan: [{ op: 'delete', target: any(w, ['виділен', 'вибране', 'цей']) ? 'selection' : 'last' }] };
    }

    if (!explicit && shortCmd && any(w, ['продублюй', 'дублюй', 'скопіюй', 'копіюй'])) {
      return { say: 'Дублюю напис.', plan: [{ op: 'duplicate', target: any(w, ['виділен', 'вибране', 'цей']) ? 'selection' : 'last' }] };
    }

    if (!explicit && shortCmd && any(w, ['розбий', 'розділи', 'розбити', 'поділи'])) {
      if (any(w, ['рядк', 'строчк', 'абзац', 'стовпчик'])) return { say: 'Розбиваю абзац на окремі рядки.', plan: [{ op: 'splitLines', target: any(w, ['виділен', 'вибране', 'цей']) ? 'selection' : 'last' }] };
    }

    if (!explicit && shortCmd && any(w, ['перемісти', 'пересунути', 'зсунути', 'опусти', 'підніми'])) {
      var mv = { op: 'move', target: any(w, ['виділен', 'вибране', 'цей']) ? 'selection' : 'last', rows: 0, cols: 0 };
      var mr = w.match(/(\d+)\s*(?:-?[^\s\d]{0,3})?\s*рядк/);
      var step = mr ? Math.max(1, parseInt(mr[1], 10)) : 1;
      mv.rows = any(w, ['вгору', 'вище', 'нагору', 'підніми']) ? -step : step;
      if (any(w, ['вправо', 'праворуч', 'направо'])) mv.cols = step;
      if (any(w, ['вліво', 'ліворуч', 'наліво'])) mv.cols = -step;
      return { say: 'Пересуваю напис.', plan: [mv] };
    }

    if (any(w, ['заголовок', 'заголовком', 'назву'])) {
      var ht = extractAfter(work, ['заголовок', 'заголовком', 'назву']);
      if (!ht) return { say: 'Який заголовок? Наприклад: «заголовок: Домашня робота».' };
      return { say: 'Пишу заголовок по центру.', plan: planText(doc, ht, { heading: true, page: pageNum, row: rowNum }) };
    }

    if (any(w, WRITE_KEYS)) {
      var raw = rawAfter(work, WRITE_KEYS);
      var txt = clean(raw).replace(/^(?:на\s+)?\d+\s*сторін\w*\s*[:,\-–—]\s*/i, '')
        .replace(/^(?:на\s+)?(?:сторін\w*|аркуш\w*)\s*\d+\s*[:,\-–—]\s*/i, '')
        .replace(/^(?:на\s+)?(?:всій|цілій|цілому)\s+(?:сторін\w*|аркуш\w*)\s*[:,\-–—]\s*/i, '')
        .replace(/^(?:на\s+)?\d+\s*сторін\w*\s+/i, '');
      var extra = null;
      var colon = txt.indexOf(':');
      if (colon > 0 && colon < 40) {
        var head = txt.slice(0, colon);
        var sf = styleFrom(head, fonts);
        if (sf) { extra = sf.props; txt = clean(txt.slice(colon + 1)); }
      }
      if (!txt) return { say: 'Що саме написати? Надішліть текст одним повідомленням — і я розкладу його по рядках.' };
      if (/^(мені\s+)?(казк|вірш|лист|твір|оповіданн|історі|пісн|жарт|анекдот|привітанн|текст про|розповідь)/.test(low(txt)) && txt.length < 60) {
        return { say: 'Я не вигадую тексти — я охайно пишу те, що ви надиктуєте. Надішліть слова, і я розставлю їх по рядках.' };
      }
      var o = { page: pageNum, row: rowNum, heading: any(low(txt), ['#']) };
      if (extra) { if (extra.color) o.color = extra.color; if (extra.font) o.font = extra.font; }
      var plan = planText(doc, txt, o);
      if (!plan || !plan.length) return { say: 'Не розібрала текст. Спробуйте ще раз.' };
      var cnt = plan.filter(function (x) { return x.op === 'write'; }).length;
      var addPages = plan.filter(function (x) { return x.op === 'newPage'; }).length;
      var first = plan.filter(function (x) { return x.op === 'write'; })[0];
      var said = 'Пишу ' + (cnt > 1 ? cnt + ' ' + plural(cnt, 'абзац', 'абзаци', 'абзаців') : 'текст');
      if (first) said += ' на сторінку ' + (first.page + 1);
      if (addPages) said += ' — і додаю ' + addPages + ' ' + plural(addPages, 'нову сторінку', 'нові сторінки', 'нових сторінок');
      return { say: said + '.', plan: plan };
    }

    var sty = styleFrom(w, fonts);
    if (sty) {
      var target = 'selection';
      if (any(w, ['весь зошит', 'всі сторінки', 'увесь зошит'])) target = 'all';
      else if (any(w, ['всю сторінку', 'усю сторінку', 'весь текст', 'всі написи', 'все на сторінці'])) target = 'page';
      else if (any(w, ['останній', 'останнє'])) target = 'last';
      if (!doc.selected && target === 'selection') target = 'page';
      return { say: sty.said, plan: [{ op: 'style', target: target, props: sty.props }] };
    }

    if (/\?\s*$/.test(orig)) {
      return { say: 'Я не маю власної думки, зате добре пишу. Скажіть «допомога» — покажу, що вмію, або просто надиктуйте текст.' };
    }

    var dictText = orig.replace(/\s+$/, '');
 var dictWords = dictText.trim() ? dictText.trim().split(/\s+/).length : 0;
 var dict = (dictWords >= 4 || /[.!?…]$/.test(dictText)) ? planText(doc, dictText, {}) : null;
    if (dict && dict.length > 1) return { say: 'Записую.', plan: dict };
    return { say: 'Не зрозуміла. Скажіть «допомога» — покажу команди, або просто надиктуйте текст, і я його запишу.' };
  }

  /* ---------- розумна модель (Google Gemini) ---------- */

var KEY_DEFAULT = '';  /* без вбудованого ключа: кожен вставляє свій у ⚙ Аішки */
var MODEL_DEFAULT = 'gemini-3.5-flash-lite';
var MODEL_CHAIN = ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-3.5-flash'];
var KEY_STORE = 'zoshyt:ai:key';
var MODEL_STORE = 'zoshyt:ai:model';

function storeGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
function storeSet(k, v) { try { if (v == null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch (e) {} }

ai.defaultKey = KEY_DEFAULT;
ai.key = function (v) {
 if (v === undefined) { var got = storeGet(KEY_STORE); var k = got === null ? KEY_DEFAULT : String(got).trim(); return k === 'undefined' || k === 'null' ? '' : k; }
 storeSet(KEY_STORE, String(v == null ? '' : v).trim());
 return ai.key();
};
ai.model = function (v) {
 if (v === undefined) { var got = storeGet(MODEL_STORE); return (got && String(got).trim()) || MODEL_DEFAULT; }
 storeSet(MODEL_STORE, String(v == null ? '' : v).trim() || MODEL_DEFAULT);
 return ai.model();
};
ai.online = function () { return !!ai.key(); };

var SYSTEM = [
 'Ти — Аішка, помічниця в застосунку «Зошит»: рукописний текст на сторінках зошита.',
 'Ти пишеш на сторінках замість користувача і відповідаєш на питання про зошит.',
 'Відповідай ЛИШЕ JSON-об’єктом {"reply":"…","ops":[…]} — без markdown і без тексту поза JSON.',
 '',
 'Операції:',
 'write — {"op":"write","text":"…","heading":false,"page":2}. Абзаци розділяй \\n\\n. Розкладку по рядках, переноси й нові сторінки робить застосунок: не додавай відступів і порожніх рядків.',
 'style — {"op":"style","target":"selection|page|all","props":{…}}, props: color ("#1f3a6e"), size (24), stroke (0 — тонке перо, 0.8 — фломастер), font ("Прописи"), align ("left|center|right|justify"), bold, italic, opacity, lineGap.',
 'newPage — {"op":"newPage","paper":"grid|lined|dots|blank"}',
 'goto — {"op":"goto","page":2}',
 'deletePage — {"op":"deletePage","page":3}',
 'move — {"op":"move","target":"selection|last","rows":2,"cols":0}',
 'duplicate — {"op":"duplicate","target":"last"}',
 'splitLines — {"op":"splitLines","target":"selection|last"} — розбити абзац на окремі рядки, щоб правити кожен рядок окремо.',
'newStyledPage — {"op":"newStyledPage"} — додати ще одну сторінку в стилі завантаженого фото (папір і письмо).',
'hand — {"op":"hand","live":0.75} — «живість» почерку: 0 — рівно, 1 — дуже нерівно, як від руки.',
 'delete — {"op":"delete","target":"selection|last"}',
 'undo / redo — {"op":"undo"}, {"op":"redo"}',
 'export — {"op":"export","kind":"png|pdf|json"}',
 'focus — {"op":"focus","page":2} — відкрити сторінку, де щось написано.',
 '',
 'Правила:',
 '1. Пиши рівно те, що продиктував користувач — дослівно, символ у символ. Не скорочуй, не переписуй, не переставляй слова, не викидай речення й не додавай своїх. Якщо текст не вміщається на сторінку — пиши його далі на наступних сторінках, доки не закінчиться.',
 '1а. Виняток — пряме прохання скласти текст («придумай», «напиши казку», «продовж»): тоді склади сам, але не довше 120 слів.',
 '1б. Не питай підтвердження й не пропонуй варіанти, якщо користувач дав готовий текст або чітку команду.',
 '2. Питання про зміст зошита — відповідай за станом нижче; не вигадуй сторінок і написів.',
 '3. reply — одне коротке речення українською, від першої особи («Написала…», «Відкриваю…»). Не згадуй, що ти модель чи ШІ.',
 '4. Якщо дія не потрібна (питання, привітання, подяка) — ops: [].',
 '5. Якщо команда зрозуміла — не питай підтвердження, просто зроби.',
 '6. Ніколи не виводь числа рядків і координати — лише текст.'
].join('\n');

function brief(ctx) {
 var c = ctx || {};
 var pages = c.pages || (c.doc && c.doc.pages) || [];
 var active = typeof c.active === 'number' ? c.active : (c.doc && c.doc.active) || 0;
 var out = [];
 out.push('Стан зошита: сторінок ' + pages.length + ', відкрита ' + (active + 1) + '-та.');
 if (c.hand) out.push('Живість письма: ' + Math.round((c.hand.live == null ? 0.4 : c.hand.live) * 100) + '%.');
 if (c.photoStyle) out.push('Стиль із фото: ' + (c.photoStyle.title || 'завантажено') + (c.photoStyle.paperMode === 'photo' ? ' (фон — папір із фото)' : ' (чистий папір, письмо за зразком)') + '.');
 var p = pages[active];
 if (p) {
  out.push('Папір: ' + (p.paper || 'lined') + ', ' + Math.round(p.w) + '×' + Math.round(p.h) + ' px, рядків на сторінці ' + maxRows(p) + ', ширина рядка ' + fullCols(p) + ' клітинок.');
  var bs = (p.blocks || []).slice(0, 8).map(function (b, i) { return (i + 1) + ') «' + short(b.text, 40) + '»'; });
  out.push('Написи на відкритій сторінці: ' + (bs.length ? bs.join('; ') : 'немає') + '.');
 }
 var names = [];
 (c.fonts || []).forEach(function (f) { var n = typeof f === 'string' ? f : f.name; if (n && names.indexOf(n) < 0) names.push(n); });
 if (names.length) out.push('Шрифти: ' + names.slice(0, 26).join(', ') + '.');
 out.push('Кольори: ' + COLORS.map(function (x) { return x.name + ' ' + x.hex; }).join(', ') + '.');
 return out.join('\n');
}

function parseJSON(raw) {
 var t = String(raw || '').trim();
 if (t.charAt(0) === '`') t = t.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '');
 try { return JSON.parse(t); } catch (e) {}
 var a = t.indexOf('{'), b = t.lastIndexOf('}');
 if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e2) {} }
 return { reply: t.slice(0, 400), ops: [] };
}

function callModel(model, body, key) {
 var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
 var ctrl = window.AbortController ? new window.AbortController() : null;
 var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 30000) : null;
 return window.fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
  body: JSON.stringify(body),
  signal: ctrl ? ctrl.signal : undefined
 }).then(function (r) {
  if (timer) clearTimeout(timer);
  return r.text().then(function (t) {
   if (!r.ok) {
    var err = new Error('HTTP ' + r.status + ': ' + t.slice(0, 160));
    err.status = r.status;
    throw err;
   }
   var data = JSON.parse(t);
   var cand = (data.candidates || [])[0] || {};
   var parts = (cand.content && cand.content.parts) || [];
   var out = parts.map(function (x) { return x.text || ''; }).join('').trim();
   if (!out) throw new Error('порожня відповідь');
   var res = parseJSON(out);
   return { reply: String(res.reply || '').trim(), ops: Array.isArray(res.ops) ? res.ops : [] };
  });
 }, function (e) { if (timer) clearTimeout(timer); throw e; });
}

/* Запитати модель: Promise<{reply, ops}>. Перебирає доступні моделі, якщо обрана зайнята. */
ai.ask = function (msg, ctx) {
 var key = ai.key();
 if (!key) return Promise.reject(new Error('немає ключа'));
 var body = {
  systemInstruction: { parts: [{ text: SYSTEM }] },
  contents: [{ role: 'user', parts: [{ text: brief(ctx) + '\n\nПовідомлення: ' + String(msg == null ? '' : msg).slice(0, 4000) }] }],
  generationConfig: { temperature: 0.5, maxOutputTokens: 2048, responseMimeType: 'application/json' }
 };
 var chain = [ai.model()];
 for (var i = 0; i < MODEL_CHAIN.length; i++) if (chain.indexOf(MODEL_CHAIN[i]) < 0) chain.push(MODEL_CHAIN[i]);
 var at = 0, lastErr = null;
 function next() {
  if (at >= chain.length) return Promise.reject(lastErr || new Error('немає моделі'));
  var m = chain[at++];
  return callModel(m, body, key).catch(function (e) {
   lastErr = e;
   if (e && (e.status === 404 || e.status === 503 || e.status === 429)) return next();
   throw e;
  });
 }
 return next();
};

ai.brief = brief;

ai.help = HELP;
  ai.intro = INTRO;
  ai.chips = CHIPS;
  ai.parse = parse;
  ai.planText = planText;
ai.looksLikeDictation = looksLikeDictation;
  ai.describePage = describePage;
  ai.describeDoc = describeDoc;
  ai.findFont = findFont;
  ai.colors = COLORS;
ai.system = SYSTEM;
})(window);


/* Збирає один самодостатній index.html із src/ */
const fs = require('fs');
const http = require('http');
const path = require('path');
const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');

let html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => {
  const css = fs.readFileSync(path.join(SRC, href), 'utf8');
  return '<style>\n' + css + '\n</style>';
});

html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const js = fs.readFileSync(path.join(SRC, src), 'utf8').split('</script').join('<\\/script');
  return '<script>\n' + js + '\n</script>';
});

fs.writeFileSync(path.join(ROOT, 'index.html'), html);

// статичні файли застосунку (PWA): манифест, service worker, іконки
const PWA = path.join(SRC, 'pwa');
fs.mkdirSync(path.join(ROOT, '_preview'), { recursive: true });
fs.readdirSync(PWA).forEach((f) => {
 fs.copyFileSync(path.join(PWA, f), path.join(ROOT, f));
 fs.copyFileSync(path.join(PWA, f), path.join(ROOT, '_preview', f));
});

// полегшена копія для попереднього перегляду в застосунку (без вбудованих шрифтів)
const fonts = fs.readFileSync(path.join(SRC, 'assets/fonts.css'), 'utf8');
const light = html.replace(fonts, '/* шрифти підвантажуються окремим файлом у повній версії */');
fs.mkdirSync(path.join(ROOT, '_preview'), { recursive: true });
fs.writeFileSync(path.join(ROOT, '_preview/index.html'), light);

const kb = (s) => Math.round(s.length / 1024) + ' KB';
console.log('index.html', kb(html), '| _preview/index.html', kb(light));
// власний сервер без сторонніх модулів — для перевірки у браузері
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/') u = '/index.html';
  const file = path.join(ROOT, u);
  fs.readFile(file, (e, d) => {
    if (e) { r.writeHead(404); r.end('nf'); return; }
    const type = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream';
    r.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    r.end(d);
  });
});
if (process.env.SERVE) srv.listen(Number(process.env.SERVE), '127.0.0.1', () => console.log('serve ' + process.env.SERVE));
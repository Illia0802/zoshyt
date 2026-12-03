/* Копіює зібраний односторінковий застосунок у теку пакета */
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve('..');
const WEB = path.resolve('web');
const FILES = ['index.html', 'manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

fs.rmSync(WEB, { recursive: true, force: true });
fs.mkdirSync(WEB, { recursive: true });
for (const f of FILES) {
  const from = path.join(SRC, f);
  if (!fs.existsSync(from)) throw new Error('немає ' + from);
  fs.copyFileSync(from, path.join(WEB, f));
}
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
if (html.indexOf('NB.app') < 0) throw new Error('index.html не схожий на збірку');
console.log('web: index.html ' + Math.round(html.length / 1024) + ' KB, файлів ' + FILES.length);

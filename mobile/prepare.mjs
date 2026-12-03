/* Копіює зібраний односторінковий застосунок в www/ і додає міст Capacitor */
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const SRC = path.resolve('..');
const WWW = path.resolve('www');
const FILES = ['index.html', 'manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
for (const f of FILES) {
  const from = path.join(SRC, f);
  if (!fs.existsSync(from)) throw new Error('немає ' + from);
  fs.copyFileSync(from, path.join(WWW, f));
}

const htmlFile = path.join(WWW, 'index.html');
let html = fs.readFileSync(htmlFile, 'utf8');
if (html.indexOf('NB.app') < 0) throw new Error('index.html не схожий на збірку');
if (html.indexOf('native.js') >= 0) throw new Error('native.js уже вставлено');
html = html.replace('</body>', '<script src="native.js"></script>\n</body>');
fs.writeFileSync(htmlFile, html);

await build({
  entryPoints: [path.join(path.resolve('.'), 'native-entry.js')],
  bundle: true,
  format: 'iife',
  target: 'chrome80',
  minify: true,
  outfile: path.join(WWW, 'native.js'),
  logLevel: 'warning'
});
const nativeSize = fs.statSync(path.join(WWW, 'native.js')).size;
console.log('www: index.html ' + Math.round(html.length / 1024) + ' KB, native.js ' + Math.round(nativeSize / 1024) + ' KB');

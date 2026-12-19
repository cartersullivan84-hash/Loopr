// Makes the web export work from any folder and inside sandboxed frames.
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];

const guard = `<script>
// Inside a sandboxed frame, changing the address can throw; the app keeps working without it.
for (const k of ['pushState', 'replaceState']) {
  const orig = history[k].bind(history);
  history[k] = (...a) => { try { orig(...a); } catch (e) {} };
}
try { localStorage.getItem('x'); } catch (e) {
  const m = new Map();
  Object.defineProperty(window, 'localStorage', { value: { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear() } });
}
</script>`;

let html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
html = html
  .replace(/(src|href)="\/(?!\/)/g, '$1="./')
  .replace('<title>', '<meta name="claude:search" content="Loopr golfer app preview: book a caddie at a public golf course, pick a tee time, see the price, then tip and rate your caddie. Black and white mobile app layout, Uber-style. Demo mode with sample data."><title>')
  .replace('</head>', guard + '</head>');
fs.writeFileSync(path.join(dir, 'index.html'), html);

const jsDir = path.join(dir, '_expo/static/js/web');
for (const f of fs.readdirSync(jsDir)) {
  const p = path.join(jsDir, f);
  // Inline icons as data: URIs so they load even where the host blocks the page's own image files.
  const js = fs.readFileSync(p, 'utf8').replace(/"\/(assets\/node_modules\/[^"]+\.png)"/g, (m, rel) => {
    const file = path.join(dir, rel);
    return fs.existsSync(file) ? JSON.stringify('data:image/png;base64,' + fs.readFileSync(file).toString('base64')) : m;
  });
  fs.writeFileSync(p, js);
}
// Hosts may reserve names starting with _, so ship the single bundle as app.js beside index.html.
const bundles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'));
if (bundles.length === 1) {
  fs.renameSync(path.join(jsDir, bundles[0]), path.join(dir, 'app.js'));
  fs.rmSync(path.join(dir, '_expo'), { recursive: true });
  fs.rmSync(path.join(dir, 'assets'), { recursive: true, force: true });
  const h = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/\.\/_expo\/static\/js\/web\/[^"]+\.js/, './app.js');
  fs.writeFileSync(path.join(dir, 'index.html'), h);
}
console.log('preview ready in', dir);

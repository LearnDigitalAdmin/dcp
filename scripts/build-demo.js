/* Builds ONE self-contained file (demo/dcp-skiza-demo.html): css, js and the emblem are inlined; backend = local simulation. */
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '..', 'web', 'public'), rd = f => fs.readFileSync(path.join(pub, f), 'utf8');
require('child_process').execFileSync('node', [path.join(__dirname, 'sync-shared.js')], { stdio: 'inherit' });
let html = rd('index.html');
const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(pub, 'assets/brand/dcp-logo.png')).toString('base64');
html = html.replace(/<link rel="(manifest|icon)"[^>]*>\n?/g, '').replace(/<link rel="stylesheet" href="css\/app\.css[^"]*">/, () => `<style>${rd('css/app.css')}</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  src = src.split('?')[0]; // cache-busting version is only for hosting
  if (src.includes('firebase.js')) return '';
  let js = rd(src);
  if (src === 'js/config.js') js = js.replace("mode: 'live'", "mode: 'demo'").replace("logo: 'assets/brand/dcp-logo.png'", `logo: '${logo}'`);
  return `<script>/* ${src} */\n${js.replace(/<\/script/gi, '<\\/script')}</script>`;
});
html = html.replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${logo}">`);
fs.mkdirSync(path.join(__dirname, '..', 'demo'), { recursive: true });
const out = path.join(__dirname, '..', 'demo', 'dcp-skiza-demo.html'); fs.writeFileSync(out, html);
console.log('demo built', (html.length / 1024).toFixed(0) + ' KB');

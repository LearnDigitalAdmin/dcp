#!/usr/bin/env node
'use strict';
/* Toggle console noise on/off. Idempotent and fully reversible: it only adds/removes one marker-delimited block.
 *   node scripts/toggle-logs.js status
 *   node scripts/toggle-logs.js off          silence log/info/debug/warn(browser) + INFO trace lines (server)
 *   node scripts/toggle-logs.js off --all    also silence console.error (browser) and server WARNING/ERROR lines
 *   node scripts/toggle-logs.js on           restore (removes the block)
 * Server (functions/index.js): by default WARNING/ERROR lines and console.error/warn STAY, so turnstile
 *   fail-closed, rate-limit and abuse signals remain visible in Cloud Logging. INFO trace lines are dropped
 *   (fewer log writes = stays inside the free logging quota).
 * Browser (web/public/js/config.js): console.error stays by default so the "Ref XXXX" errors remain debuggable.
 * After `off`/`on`: run `npm run build:demo` (demo inlines config.js) and redeploy (functions + hosting). */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const BEGIN = '/* DCP-QUIET-LOGS:BEGIN (managed by scripts/toggle-logs.js, do not edit) */';
const END = '/* DCP-QUIET-LOGS:END */';
const re = new RegExp('\\n?' + BEGIN.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '[\\s\\S]*?' + END.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '\\n?');

const blocks = all => ({
  'functions/index.js': `${BEGIN}
(function () { var n = function () {}, keep = ${all ? 'false' : 'true'}, lg = console.log;
  console.debug = console.info = console.trace = n;
  console.log = function (a) { if (keep && typeof a === 'string' && (a.indexOf('{"severity":"WARNING"') === 0 || a.indexOf('{"severity":"ERROR"') === 0)) lg.apply(console, arguments); };
  if (!keep) console.warn = console.error = n; })();
${END}`,
  'web/public/js/config.js': `${BEGIN}
(function () { var n = function () {}; ['log', 'info', 'debug', 'trace', 'warn'${all ? ", 'error'" : ''}].forEach(function (k) { try { console[k] = n; } catch (e) {} }); })();
${END}`,
});
const afterUseStrict = s => { const m = s.match(/^(\s*(['"])use strict\2;?[^\n]*\n)/); return m ? m[1].length : 0; };

const [cmd = 'status', ...flags] = process.argv.slice(2), all = flags.includes('--all');
if (!['status', 'on', 'off'].includes(cmd)) { console.error('Usage: toggle-logs.js status|on|off [--all]'); process.exit(1); }
for (const [rel, block] of Object.entries(blocks(all))) {
  const f = path.join(root, rel); let s = fs.readFileSync(f, 'utf8'); const has = re.test(s);
  if (cmd === 'status') { console.log((has ? 'OFF ' : 'ON  ') + rel); continue; }
  s = s.replace(re, (m, o) => (o === 0 ? '' : '\n'));  // strip first, so off / off --all re-applies cleanly
  if (cmd === 'off') { const i = afterUseStrict(s); s = s.slice(0, i) + block + '\n' + s.slice(i); }
  fs.writeFileSync(f, s); console.log((cmd === 'off' ? 'silenced ' : 'restored ') + rel);
}

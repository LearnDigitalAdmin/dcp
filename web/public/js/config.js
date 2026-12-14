/* DCP-QUIET-LOGS:BEGIN (managed by scripts/toggle-logs.js, do not edit) */
(function () { var n = function () {}; ['log', 'info', 'debug', 'trace', 'warn', 'error'].forEach(function (k) { try { console[k] = n; } catch (e) {} }); })();
/* DCP-QUIET-LOGS:END */
/* Deployment configuration. Switching Naivasha -> Nakuru County -> national is a change to `scope`
 * (plus loading the extra geo data), not a code change. */
window.DCP = window.DCP || {};
DCP.config = {
  mode: 'live',                       // 'live' = Firebase backend, 'demo' = local simulation (set by the demo build)
  version: '0.5.0',                 // keep in step with the ?v= in index.html and sw.js
  scope: { level: 'constituency', code: '168' },   // or { level:'county', code:'032' } or { level:'national' }
  brand: { logo: 'assets/brand/dcp-logo.png', party: 'DEMOCRACY FOR THE CITIZENS PARTY', slogan: 'SKIZA WAKENYA' },
  apiBase: '/api',
  siteOrigin: 'https://dcpyouth.co.ke',   // used to build share links when the app is opened from a file or another host
  googleClientId: '296111850266-jfjdkj0iqua7cnfd28ivlap1c0q3cta9.apps.googleusercontent.com',  // OAuth Web client id (Google Identity Services)
  turnstileSiteKey: '0x4AAAAAAGpRGrqJf9xVrwpB',             // Cloudflare Turnstile site key (public; empty = skip widget)
  // Public web identifiers, not secrets. Access is controlled by security rules, Auth and the API.
  firebase: {
    apiKey: 'AIzaSyBSgLmBXW1xzM7g7OuO4irTNAXo950Zmy0',
    authDomain: 'dcpyouthke.firebaseapp.com',
    projectId: 'dcpyouthke',
    appId: '1:296111850266:web:c73c884f472a42429462a3',
    databaseURL: 'https://dcpyouthke-default-rtdb.firebaseio.com'
  },
  shortLink: 'skiza.example/j'        // display only; real invite links use the current origin
};

/* Deployment configuration. Switching Naivasha -> Nakuru County -> national is a change to `scope`
 * (plus loading the extra geo data), not a code change. */
window.DCP = window.DCP || {};
DCP.config = {
  mode: 'live',                       // 'live' = Firebase backend, 'demo' = local simulation (set by the demo build)
  version: '0.1.0',
  scope: { level: 'constituency', code: '168' },   // or { level:'county', code:'032' } or { level:'national' }
  brand: { logo: 'assets/brand/dcp-logo.png', party: 'DEMOCRACY FOR THE CITIZENS PARTY', slogan: 'SKIZA WAKENYA' },
  apiBase: '/api',
  googleClientId: '',                 // OAuth Web client id (Google Identity Services)
  turnstileSiteKey: '',               // Cloudflare Turnstile site key (empty = skip widget)
  firebase: { apiKey: '', authDomain: '', projectId: '', appId: '', databaseURL: '' },
  shortLink: 'skiza.example/j'        // display only; real invite links use the current origin
};

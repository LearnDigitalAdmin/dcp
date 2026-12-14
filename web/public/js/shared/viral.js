/* Share-link rules: ONE source for server (validation) and browser (link and message building). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.viral = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  const CHANNELS = { wa: 'WhatsApp', fb: 'Facebook', x: 'X', tg: 'Telegram', cp: 'Copied link', nv: 'Phone share', sm: 'SMS' };
  const REF_RE = /^[A-Z0-9]{4,8}$/, DEV_RE = /^[a-f0-9]{16}$/, PID_RE = /^[a-f0-9]{16}$/;
  const cleanRef = s => { const v = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); return REF_RE.test(v) ? v : ''; };
  const cleanCh = s => (Object.prototype.hasOwnProperty.call(CHANNELS, s) ? s : '');
  const cleanDev = s => (DEV_RE.test(String(s || '')) ? String(s) : '');
  /** https://site/s/<pid>?r=<refcode>&c=<channel>: the /s/ page carries the preview tags; people are then sent to the app. */
  const shareUrl = (origin, pid, rc, ch) => `${origin.replace(/\/+$/, '')}/s/${pid}${rc || ch ? '?' : ''}${[rc ? 'r=' + rc : '', ch ? 'c=' + ch : ''].filter(Boolean).join('&')}`;
  const shareText = (title, scope) => `📊 ${title}\nVote in 10 seconds and see how ${scope} is thinking 👇`;
  const intent = (ch, url, text) => {
    const u = encodeURIComponent(url), t = encodeURIComponent(text);
    return ({ wa: `https://wa.me/?text=${encodeURIComponent(text + '\n' + url)}`, fb: `https://www.facebook.com/sharer/sharer.php?u=${u}`, x: `https://twitter.com/intent/tweet?text=${t}&url=${u}`, tg: `https://t.me/share/url?url=${u}&text=${t}`, sm: `sms:?&body=${encodeURIComponent(text + ' ' + url)}` })[ch] || '';
  };
  return { CHANNELS, REF_RE, DEV_RE, PID_RE, cleanRef, cleanCh, cleanDev, shareUrl, shareText, intent };
});

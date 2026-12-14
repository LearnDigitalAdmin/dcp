/* /s/<pollId>?r=<ref>&c=<channel>  ->  the app's poll page, keeping the sharer's code and channel. */
(function () {
  var m = location.pathname.match(/^\/s\/([a-f0-9]{16})\/?$/), q = new URLSearchParams(location.search);
  var r = (q.get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8), c = (q.get('c') || '').replace(/[^a-z]/g, '').slice(0, 2);
  location.replace('/#/p?id=' + (m ? m[1] : '') + (r ? '&ref=' + r : '') + (c ? '&c=' + c : ''));
})();

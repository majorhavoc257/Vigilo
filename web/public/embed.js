/*! Vigilo status embed. Usage:
 *  <script src="https://uptime.example.com/embed.js" data-style="card|list|pill" data-theme="auto|light|dark" async></script>
 *  Optional: data-target="#element-id" to render into an existing element, data-monitors="1,4,7" to limit monitors.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;
  var base = new URL(script.src).origin;
  var style = script.dataset.style || 'card';
  var theme = script.dataset.theme || 'auto';
  var only = (script.dataset.monitors || '').split(',').map(Number).filter(Boolean);
  var host = script.dataset.target ? document.querySelector(script.dataset.target) : null;
  if (!host) {
    host = document.createElement('div');
    script.parentNode.insertBefore(host, script);
  }
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  var css =
    ':host{all:initial}' +
    '.v{--bg:#fff;--b:#e3e4e8;--t:#1d1e21;--m:#6a6e76;--s2:#f0f1f3;--up:#1f9d55;--down:#d4403a;--pend:#c98a00;--unk:#9a9ea6;' +
    "font:13px/1.4 'Segoe UI Variable Text','Segoe UI',system-ui,-apple-system,sans-serif;color:var(--t)}" +
    '.v.dark{--bg:#212328;--b:#33363d;--t:#e7e8ea;--m:#989ca5;--s2:#272a30;--up:#3cc47a;--down:#f0605a;--pend:#e3a72f;--unk:#6a6e76}' +
    '.card{background:var(--bg);border:1px solid var(--b);border-radius:12px;overflow:hidden;max-width:560px}' +
    '.head{display:flex;align-items:center;gap:10px;padding:12px 14px;font-weight:600;font-size:14px;border-bottom:1px solid var(--b)}' +
    '.row{display:flex;align-items:center;gap:9px;padding:8px 14px;border-top:1px solid var(--b)}.row:first-of-type{border-top:0}' +
    '.dot{width:9px;height:9px;border-radius:50%;flex:none;background:var(--unk)}.up{background:var(--up)}.down{background:var(--down)}.pending,.degraded{background:var(--pend)}' +
    '.sp{flex:1}.m{color:var(--m);font-size:12px}.name{font-weight:600}' +
    '.bars{display:flex;gap:2px;height:22px;padding:0 14px 10px}.bars i{flex:1;border-radius:2px;background:var(--s2)}' +
    '.bars i.up{background:var(--up)}.bars i.down{background:var(--down)}.bars i.pending{background:var(--pend)}' +
    '.foot{padding:8px 14px;border-top:1px solid var(--b);font-size:11.5px;color:var(--m);display:flex}' +
    'a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}' +
    '.pill{display:inline-flex;align-items:center;gap:7px;padding:5px 12px;border-radius:999px;background:var(--bg);border:1px solid var(--b);font-weight:500}';

  var LABEL = { up: 'All systems operational', degraded: 'Some services are having problems', down: 'Major outage', unknown: 'Status unknown' };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var dayCls = function (v) { return v === null ? '' : v >= 99.5 ? 'up' : v >= 95 ? 'pending' : 'down'; };

  function render(d) {
    var dark = theme === 'dark' || (theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    var mons = [];
    d.groups.forEach(function (g) { g.monitors.forEach(function (m) { if (!only.length || only.indexOf(m.id) >= 0) mons.push(m); }); });
    var html = '<style>' + css + '</style><div class="v' + (dark ? ' dark' : '') + '">';
    if (style === 'pill') {
      html += '<a class="pill" href="' + base + '/" target="_blank" rel="noopener"><span class="dot ' + d.overall + '"></span>' + esc(LABEL[d.overall]) + '</a>';
    } else {
      html += '<div class="card"><div class="head"><span class="dot ' + d.overall + '"></span><span class="sp">' + esc(LABEL[d.overall]) + '</span></div>';
      mons.forEach(function (m) {
        html += '<div class="row"><span class="dot ' + m.status + '"></span><span class="name sp">' + esc(m.name) + '</span>' +
          '<span class="m">' + (m.uptime90d === null ? '' : m.uptime90d.toFixed(2) + '%') + '</span></div>';
        if (style === 'list') {
          html += '<div class="bars">' + m.days.map(function (v) { return '<i class="' + dayCls(v) + '"></i>'; }).join('') + '</div>';
        }
      });
      html += '<div class="foot"><a class="sp" href="' + base + '/" target="_blank" rel="noopener">' + esc(d.title) + '</a><span>Vigilo</span></div></div>';
    }
    root.innerHTML = html + '</div>';
  }

  function load() {
    fetch(base + '/api/v1/public/status')
      .then(function (r) { return r.json(); })
      .then(render)
      .catch(function () {});
  }
  load();
  setInterval(load, 60000);
})();

// app.js — router, state, fetch helpers

export const $  = (sel, root=document) => root.querySelector(sel);
export const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));

const COMPACT = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
export const fmt = {
  int:   n => (n ?? 0).toLocaleString(),
  compact: n => COMPACT.format(n ?? 0),
  usd:   n => n == null ? '—' : '$' + Number(n).toFixed(2),
  usd4:  n => n == null ? '—' : '$' + Number(n).toFixed(4),
  pct:   n => n == null ? '—' : (n * 100).toFixed(0) + '%',
  short: (s, n=80) => s == null ? '' : (s.length > n ? s.slice(0, n - 1) + '…' : s),
  htmlSafe: s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  modelClass: m => {
    const s = (m || '').toLowerCase();
    if (s.includes('fable') || s.includes('mythos')) return 'fable';
    if (s.includes('opus'))   return 'opus';
    if (s.includes('sonnet')) return 'sonnet';
    if (s.includes('haiku'))  return 'haiku';
    return '';
  },
  modelShort: m => (m || '').replace('claude-', ''),
  ts: t => (t || '').slice(0, 16).replace('T', ' '),
};

// Every GET a page makes while it renders is remembered with a fingerprint of its answer. A live refresh
// asks the same URLs again and redraws only if an answer differs (see checkAndRefresh). Keys that change on
// every call without the data changing (time windows, ages) are left out of the fingerprint.
const VOLATILE = new Set(['since', 'until', 'now', 'age_days', 'generated_at', 'ts']);
const fingerprint = text => {
  try { return JSON.stringify(JSON.parse(text, (k, v) => VOLATILE.has(k) ? undefined : v)); } catch { return text; }
};
let seen = new Map(), primed = null, recording = false;

// fetch() for pages: same Response bits (ok, status, json, text), plus the bookkeeping above.
export async function trackedFetch(url, opts) {
  const get = !opts || !opts.method || opts.method === 'GET';
  let ok = true, status = 200, text;
  if (get && primed && primed.has(url)) { text = primed.get(url); primed.delete(url); }
  else { const r = await fetch(url, opts); ok = r.ok; status = r.status;
    text = typeof r.text === 'function' ? await r.text() : await r.json().then(JSON.stringify, () => ''); }
  if (get && ok && recording) seen.set(url, fingerprint(text));
  return { ok, status, text: async () => text, json: async () => JSON.parse(text) };
}

export async function api(path, opts) {
  const r = await trackedFetch(path, opts);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.json();
}

export const state = { plan: 'api', pricing: null, hold: false };

const ROUTES = {
  '/overview': () => import('/web/routes/overview.js'),
  '/prompts':  () => import('/web/routes/prompts.js'),
  '/sessions': () => import('/web/routes/sessions.js'),
  '/recent':  () => import('/web/routes/recent.js'),
  '/agents':   () => import('/web/routes/agents.js'),
  '/activity': () => import('/web/routes/activity.js'),
  '/compare':  () => import('/web/routes/compare.js'),
  '/projects': () => import('/web/routes/projects.js'),
  '/skills':   () => import('/web/routes/skills.js'),
  '/costs':    () => import('/web/routes/costs.js'),
  '/cache':    () => import('/web/routes/cache.js'),
  '/compactions': () => import('/web/routes/compactions.js'),
  '/tips':     () => import('/web/routes/tips.js'),
  '/settings': () => import('/web/routes/settings.js'),
};

function buildTopbar() {
  const wrap = document.createElement('header');
  wrap.className = 'topbar';
  wrap.innerHTML = `
    <div class="brand">Token Dashboard</div>
    <nav>
      ${Object.keys(ROUTES).map(p => `<a href="#${p}" data-route="${p}">${p.slice(1)}</a>`).join('')}
    </nav>
    <div class="spacer"></div>
    <span class="pill live" id="live-pill" hidden></span>
    <span id="compare-slot"></span>
    <span class="pill" id="plan-pill">api</span>
    <span class="pill muted" title="Cmd/Ctrl+B blurs sensitive text">⌘B blur</span>
  `;
  document.body.prepend(wrap);
  import('/web/whatif.js').then(m => m.mountCompareSelector(wrap.querySelector('#compare-slot'))).catch(() => {});
}

function setActiveTab(routeKey) {
  $$('header.topbar nav a').forEach(a => a.classList.toggle('active', a.dataset.route === routeKey));
}

async function render(soft = false) {
  const hash = location.hash.replace(/^#/, '') || '/overview';
  const path = hash.split('?')[0];
  let key = path;
  if (path.startsWith('/sessions/')) key = '/sessions';
  if (path.startsWith('/costs/')) key = '/costs';
  setActiveTab(key);
  const loader = ROUTES[key] || ROUTES['/overview'];
  const mod = await loader();
  // The old page stays up, dimmed, until the route has its data and swaps in its own markup: no blank screen.
  const app = $('#app'), y = window.scrollY;
  if (!soft) app.classList.add('loading');
  globalThis.__tdSoft = soft;
  seen = new Map();
  recording = true;
  try {
    await mod.default(app);
  } catch (e) {
    $('#app').innerHTML = `<div class="card"><h2>Error</h2><pre>${fmt.htmlSafe(String(e.stack || e))}</pre></div>`;
  } finally {
    globalThis.__tdSoft = false;
    recording = false;
    app.classList.remove('loading');
    if (soft) window.scrollTo(0, y);
  }
}

// Live refresh when a scan finds new messages. Scans can fire every half minute while agents work, so a refresh
// waits for a quiet moment: not while the tab is hidden, not within IDLE_MS of your last click or key (it would
// collapse the row you are reading), not while a page holds it (state.hold), and never two at once.
const IDLE_MS = 15000, REFRESH_MS = 3000;
let lastInput = Date.now(), refreshTimer = null, refreshing = false;
['click', 'keydown', 'wheel'].forEach(ev => window.addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true }));

export function refreshSoon() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(async () => {
    const wait = IDLE_MS - (Date.now() - lastInput);
    if (document.hidden || state.hold || refreshing || wait > 0) return refreshSoon.later(Math.max(wait, REFRESH_MS));
    refreshing = true;
    try { await checkAndRefresh(); } finally { refreshing = false; }
  }, REFRESH_MS);
}

function setLive(text, ms = 0) {
  const el = $('#live-pill');
  if (!el) return;
  el.textContent = text;
  el.hidden = !text;
  clearTimeout(setLive.t);
  if (text && ms) setLive.t = setTimeout(() => setLive(''), ms);
}

// Ask again for what the page showed; redraw only when an answer changed. The status pill says what is happening.
export async function checkAndRefresh() {
  const urls = [...seen.keys()], hash = location.hash;
  if (!urls.length) return;
  setLive('checking…');
  try {
    const texts = await Promise.all(urls.map(u => fetch(u).then(r => r.ok ? r.text() : null).catch(() => null)));
    if (texts.some(t => t == null) || location.hash !== hash) return;       // a failing call or a navigation: leave it
    if (!urls.some((u, i) => fingerprint(texts[i]) !== seen.get(u))) return;  // nothing changed: no redraw
    primed = new Map(urls.map((u, i) => [u, texts[i]]));
    setLive('updating…');
    await render(true);
    setLive('updated ' + new Date().toTimeString().slice(0, 8), 6000);
    return;
  } finally {
    primed = null;
    if ($('#live-pill') && $('#live-pill').textContent.endsWith('…')) setLive('');
  }
}
refreshSoon.later = ms => { clearTimeout(refreshTimer); refreshTimer = setTimeout(refreshSoon, ms); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSoon(); });

async function firstRun() {
  if (localStorage.getItem('td.plan-set')) return;
  const plans = Object.entries(state.pricing.plans);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <h2>Welcome — pick your plan</h2>
      <p>This sets how costs are displayed. Change it later in Settings.</p>
      <select id="firstplan" style="width:100%">
        ${plans.map(([k,v]) => `<option value="${k}">${v.label}${v.monthly ? ` — $${v.monthly}/mo` : ''}</option>`).join('')}
      </select>
      <div class="actions">
        <div class="spacer"></div>
        <button class="primary" id="firstsave">Continue</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  await new Promise(res => $('#firstsave', overlay).addEventListener('click', async () => {
    const plan = $('#firstplan', overlay).value;
    await fetch('/api/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }) });
    localStorage.setItem('td.plan-set', '1');
    overlay.remove();
    res();
  }));
  state.plan = (await api('/api/plan')).plan;
}

function showScanProgress(st) {
  let el = document.getElementById('scan-banner');
  if (!st || !st.running) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'scan-banner';
    el.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:50;padding:8px 14px;' +
      'background:#1b2330;color:#cdd6e0;border:1px solid #2c3a4d;border-radius:6px;font-size:13px';
    document.body.appendChild(el);
  }
  el.textContent = `Indexing ${st.files_done}/${st.files_total} files…`;
}

async function boot() {
  buildTopbar();
  const planResp = await api('/api/plan');
  state.plan = planResp.plan;
  state.pricing = planResp.pricing;
  $('#plan-pill').textContent = state.plan;

  await firstRun();

  window.addEventListener('hashchange', render);
  await render();

  // Privacy blur (Cmd+B / Ctrl+B)
  window.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      document.body.classList.toggle('privacy-on');
    }
  });

  api('/api/scan/status').then(showScanProgress).catch(() => {});

  // SSE diff stream
  try {
    const es = new EventSource('/api/stream');
    es.onmessage = ev => {
      try {
        const evt = JSON.parse(ev.data);
        if (evt.type === 'scan') refreshSoon();
        if (evt.type === 'scan_progress') showScanProgress(evt);
        if (evt.type === 'scan_progress' && !evt.running) refreshSoon();
      } catch {}
    };
  } catch {}
}

boot();

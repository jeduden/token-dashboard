// Drives app.js's live refresh under a stubbed DOM: how many times does the page redraw when the data
// is unchanged, changes only in a volatile key, or really changes? Prints JSON.
// Usage: node refresh_probe.mjs /abs/path/to/web /abs/path/to/scratch-dir
import fs from 'node:fs';
import path from 'node:path';
const [webDir, tmp] = process.argv.slice(2);
const out = path.join(tmp, 'web');
fs.mkdirSync(path.join(out, 'routes'), { recursive: true });
for (const f of ['app.js', 'whatif.js', 'routes/settings.js']) {
  const src = fs.readFileSync(path.join(webDir, f), 'utf8').replaceAll("'/web/", "'file://" + out + '/');
  fs.writeFileSync(path.join(out, f.replace(/\.js$/, '.mjs')), src.replaceAll('.js\'', '.mjs\''));
}
const stub = () => new Proxy(function () {}, {
  get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : stub()),
  apply: () => stub(), construct: () => stub(), set: () => true,
});
let draws = 0, live = [];
const app = { classList: { add() {}, remove() {} }, querySelector: () => null, querySelectorAll: () => [],
  set innerHTML(v) { draws++; }, get innerHTML() { return ''; } };
const pill = { hidden: true, set textContent(v) { live.push(v); }, get textContent() { return live[live.length - 1] || ''; } };
globalThis.document = { ...stub(), querySelector: sel => sel === '#app' ? app : sel === '#live-pill' ? pill : stub(),
  querySelectorAll: () => [], createElement: () => stub(), addEventListener() {}, body: stub(), hidden: false };
globalThis.window = { addEventListener() {}, scrollY: 0, scrollTo() {} };
globalThis.location = { hash: '#/settings' };
globalThis.localStorage = { getItem: () => '1', setItem() {} };
globalThis.EventSource = function () {};
process.on('unhandledRejection', () => {});

let plan = { plan: 'api', pricing: { plans: { api: { label: 'API' } }, models: {} }, generated_at: 1 };
const targets = { vendors: [], classes: [], sources: {} };
const calls = [];
globalThis.fetch = url => {
  calls.push(url);
  const body = url.startsWith('/api/plan') ? plan : url.startsWith('/api/pricing/targets') ? targets : {};
  const text = JSON.stringify(body);
  return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(text), json: () => Promise.resolve(JSON.parse(text)) });
};

const app_ = await import('file://' + out + '/app.mjs');
await new Promise(r => setTimeout(r, 300));          // boot() renders the settings route once
const result = { firstDraws: draws };

draws = 0; live = [];
await app_.checkAndRefresh();                         // same data
result.unchanged = { draws, live: [...live] };

draws = 0; live = [];
plan = { ...plan, generated_at: 2, since: 'later' }; // only volatile keys differ
await app_.checkAndRefresh();
result.volatileOnly = { draws, live: [...live] };

draws = 0; live = [];
plan = { ...plan, plan: 'max' };                     // a real change
await app_.checkAndRefresh();
result.changed = { draws, live: [...live] };

draws = 0; live = [];
await app_.checkAndRefresh();                         // and quiet again afterwards
result.after = { draws };
console.log(JSON.stringify(result));
process.exit(0);

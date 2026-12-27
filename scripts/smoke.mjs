// Smoke test: opens each view in headless Chrome at phone (390px) and desktop (1280px) width (screenshots with --shots),
// and fails on console errors, page overflow, routing mistakes, or a GoatCounter beacon that carries coalition data.
// Beacons: against production every beacon is checked (and never sent); on any other host none may be sent at all.
// Zero installs: drives Chrome over the DevTools protocol with Node's built-in WebSocket.
// Headers: local runs send netlify.toml's headers, so the CSP is enforced; remote runs check the served header matches.
// Usage: node scripts/smoke.mjs [baseUrl] [options]   (default: serves ./site on a local port; options below, #37)
// --light (a deploy, #37): every file in site/ served byte for byte, every netlify.toml header, and the views at phone
// width in both languages, so a production run still checks every beacon. The full suite runs locally before the draft.
// Bounded (#27): every CDP call times out (SMOKE_STEP_MS, default 15s) with the step's name, an overall watchdog
// (SMOKE_WATCHDOG_MS, default 20 min) ends a stuck run, and Chrome (its own process group) is killed on any exit.
// Leftover smoke Chromes (--user-data-dir=…/smoke-chrome-<owner pid>-*) are killed before a run when their owning run has
// ended, so runs can overlap (--mode=all runs the three modes at once, each with its own server, Chrome and folder).
// Progress is written synchronously, and to smoke/progress.log. SMOKE_SIMULATE_HANG=1 forces a CDP call that never answers.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, statSync, writeSync, appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadData, PRESIDENT_HE, PRESIDENT_EN } from './lib.mjs';
import { sleep, waitFor as waitFor_, serve as serve_, siteHeaders, launchChrome, pageClient, SETTLE_JS } from './browser.mjs';
import { redLineOwners, recommendationRows, sourceReply, groupRedLines, contextFor, presets, serializeState, parseState, ballotOrder, completions, parseLocation, stateKeysIn, selected, locationFor, closestTo, redLinesCrossed, dependence, neededCount, majorityMargin, investiture, coalitionGroups, analyze, peripheryClashes, pairSummary, matrixCell, addImpact, seatsByPosition, powerIndices, sameRoles, METHOD_ANCHORS, filterPromises, PROMISE_LABELS, PROMISES_PAGE, promiseOrder } from '../site/js/compat.js';
import { PROD_HOST } from '../site/js/stats.js';
// The correction address (#69): from the site's own constant, pinned in test/links.test.mjs.
import { CONTACT_EMAIL } from '../site/js/links.js';
import { S } from '../site/js/strings.js';
import { S as EN } from '../site/js/strings.en.js';
// The promise tracker's module (#74) merges its Hebrew strings into S.promises on import. app.js merges the English ones
// only for an English page: here both are merged, so EN.promises reads as that page does.
import { localizePromises } from '../site/js/promises.js';
import { SECTION_REF } from '../site/js/html.js';
import { P as PROMISES_EN } from '../site/js/strings.promises.en.js';
Object.assign(EN.promises, PROMISES_EN);

// A scenario's source line in one language: "מקורות: <outlet>, <d.m> · <person> ב<outlet>, <d.m> · הכחשת <party>: …" (#34).
function wantSourceLine(T, sc, lc) {
  const line = (x) => {
    const reply = sourceReply(x);
    return `${reply ? T.presets.replyBy[reply.kind](lc.byId.get(reply.party).name) : ''}${x.by ? T.presets.personIn(x.by, x.outlet) : ''}${x.outlet}, ${T.presets.shortDate(x.date)}`;
  };
  return `${T.presets.sourcesLabel(sc.sources.length)} ${sc.sources.map((x) => (T === S ? x : { ...x, ...x.en })).map(line).join(' · ')}`;
}

// smoke/<mode>/ for a local run, smoke/remote/ for a remote one (set once the options are read).
const SMOKE = join(ROOT, 'smoke');
let OUT = SMOKE;
const SIZES = [{ tag: 'm', width: 390, height: 844, mobile: true, dpr: 2 }, { tag: 'd', width: 1280, height: 900, mobile: false, dpr: 1 }];
const members_in_url = (qs) => /[?&]m=/.test(qs);
// A URL suffix split like a location; legacy links carry the state in the query, current ones in the fragment.
const splitSuffix = (suffix) => { const i = suffix.indexOf('#'); return i < 0 ? { search: suffix, hash: '' } : { search: suffix.slice(0, i), hash: suffix.slice(i) }; };
const isLegacy = (suffix) => stateKeysIn(splitSuffix(suffix).search);
// The state params a suffix carries: the fragment's, or a legacy query's when the fragment has none.
const stateParams = (suffix) => { const { search, hash } = splitSuffix(suffix); const f = hash.split('?')[1] ?? ''; return new URLSearchParams(stateKeysIn(f) ? f : search); };
const STEP_MS = Number(process.env.SMOKE_STEP_MS ?? 15000);
const WATCHDOG_MS = Number(process.env.SMOKE_WATCHDOG_MS ?? 20 * 60 * 1000);
// The case being run; timeouts and the watchdog name it.
let current = '';
// Everything (progress, results, every error) goes to smoke/<mode>/smoke.log; stdout gets the summary lines only.
let LOG = join(OUT, 'smoke.log');
const toLog = (text) => { try { appendFileSync(LOG, text + '\n'); } catch { /* the run's folder is not created yet */ } };
const write = (fd, line) => { writeSync(fd, line + '\n'); toLog(line); };
const log = (line) => write(1, line);
const logErr = (line) => write(2, line);
const step = (name) => { current = name; toLog(`… ${name}`); };

// Browser helpers (scripts/browser.mjs, shared with readme-media.mjs): timeouts name the current case, the server
// applies the tested mode to meta.json.
const where = () => current;
const waitFor = (fn, ms = 10000) => waitFor_(fn, ms, where);
const serve = () => serve_(MODES[MODE]);

// Options (#37). --mode: which data mode to test (all: the three in parallel); a local run serves site/ with meta.json's mode overridden, so no
// scratch copies are needed (a remote run tests the deployed mode). --only: a comma-separated list of SECTIONS.
// --shots: save screenshots (otherwise only a failing first-load legal check saves one).
const SECTIONS = ['views', 'legal', 'narrow', 'headers', 'files', 'interaction', 'closest', 'cells', 'fragment', 'entry', 'gov', 'en-views', 'en-interaction',
  'pair', 'tasks', 'undo', 'layout', 'promises', 'promises-en', 'party-sheet', 'fit', 'nobreak', 'recs', 'load'];
const LIGHT_SECTIONS = ['files', 'headers', 'entry', 'gov', 'views', 'en-views', 'promises', 'promises-en'];
const MODES = { results: { mode: 'results' }, polls: { mode: 'polls', showSeats: true }, hidden: { mode: 'polls', showSeats: false } };
const args = process.argv.slice(2);
const opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const base = args.find((a) => !a.startsWith('--'));
const usage = (msg) => { logErr(`✗ ${msg}\n  usage: node scripts/smoke.mjs [baseUrl] [--mode=${Object.keys(MODES).join('|')}|all] [--only=<section,…> | --light] [--shots]\n  sections: ${SECTIONS.join(', ')}`); process.exit(2); };
for (const a of args.filter((x) => x.startsWith('--'))) if (!/^--(mode|only)=.|^--(shots|light)$/.test(a)) usage(`unknown option ${a}`);
const dataMeta = loadData().meta;
const dataMode = dataMeta.mode === 'results' ? 'results' : dataMeta.showSeats === false ? 'hidden' : 'polls';
const MODE = opt('mode') ?? dataMode;
if (!MODES[MODE] && MODE !== 'all') usage(`unknown mode "${MODE}"`);
if (base && MODE !== dataMode) usage(`a remote run tests the deployed mode (${dataMode}), not --mode=${MODE}`);
const SHOTS = args.includes('--shots');
const LIGHT = args.includes('--light');
// --light with --only: some of the light sections (a deploy checked in parts, under the host's request limit).
if (LIGHT && opt('only')?.split(',').some((s) => !LIGHT_SECTIONS.includes(s))) usage(`--light runs only its own sections: ${LIGHT_SECTIONS.join(', ')}`);
const ONLY = new Set(opt('only')?.split(',') ?? (LIGHT ? LIGHT_SECTIONS : SECTIONS));
// The view sections run at phone width only in a light run.
const VIEW_SIZES = LIGHT ? [SIZES[0]] : SIZES;
for (const s of ONLY) if (!SECTIONS.includes(s)) usage(`unknown section "${s}"`);
OUT = join(SMOKE, base ? 'remote' : MODE);
LOG = join(OUT, 'smoke.log');
const rel = (p) => p.slice(ROOT.length + 1);

// --mode=all: one child run per mode, at the same time. Each prints its own errors and rerun command; this prints a line
// per mode and passes those on.
if (MODE === 'all') {
  // Everything from earlier runs, except the output of the checks that run before this one (axe.mjs, lighthouse.mjs) and
  // the step timings (timings.mjs).
  const KEEP = new Set(['axe', 'lighthouse', 'timings.log']);
  for (const f of existsSync(SMOKE) ? readdirSync(SMOKE) : []) if (!KEEP.has(f)) rmSync(join(SMOKE, f), { recursive: true, force: true });
  const rest = args.filter((a) => !a.startsWith('--mode='));
  const kids = [];
  const runs = Object.keys(MODES).map((m) => new Promise((resolve) => {
    const t = Date.now();
    const p = spawn(process.execPath, [process.argv[1], `--mode=${m}`, ...rest], { stdio: ['ignore', 'pipe', 'pipe'] });
    kids.push(p);
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => resolve({ m, ok: code === 0, out, err, s: Math.round((Date.now() - t) / 1000) }));
  }));
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { for (const p of kids) p.kill('SIGTERM'); });
  const done = await Promise.all(runs);
  for (const r of done) {
    const timing = r.out.split('\n').map((l) => l.trim()).find((l) => l.startsWith(`${r.m}: `)) ?? `${r.m}: ${r.s}s`;
    writeSync(r.ok ? 1 : 2, `${r.ok ? '✓' : '✗'} ${timing}\n${r.ok ? '' : r.err}`);
  }
  process.exit(done.every((r) => r.ok) ? 0 : 1);
}

const { parties, topics, meta, results } = loadData();
Object.assign(meta, MODES[MODE]);
const ctx = contextFor({ meta, parties, topics, positions: [], results });
// Results mode: official CEC seats, introduced by the results status line. Polls mode: poll averages, introduced by the
// legally required sentence, and hidden entirely with showSeats=false.
const RESULTS = meta.mode === 'results';
const SEATS_HIDDEN = !RESULTS && meta.showSeats === false;
const passedIds = ctx.parties.filter((p) => ctx.passed(p.id)).map((p) => p.id);
const pr = presets(ctx);
const coalitionQs = serializeState(ctx, { base: null, ...pr.coalition });
// The government in office (#57, scenarios.json): results mode only. Bare `/` opens it there, so the build view's own
// checks load `#build` in results mode (HOME); in polls and hidden modes bare `/` is still the build view and stays bare.
const GOV_DATA = loadData().scenarios?.government ?? null;
const GOV = RESULTS ? GOV_DATA : null;
const govState = (g) => ({ base: null, members: g.members, supporters: g.supporters ?? [], abstainers: g.abstainers ?? [] });
const HOME = GOV ? '#build' : '';
// The snapshot's red-line line (#14) as each language should render it, from contexts that carry the positions.
const posCtx = Object.fromEntries(['he', 'en'].map((l) => [l, contextFor({ meta, parties, topics, positions: loadData().positions, results }, l)]));
function redLinesText(lng, members) {
  const c = posCtx[lng];
  const T = lng === 'he' ? S : EN;
  const r = redLinesCrossed(c, members);
  const list = groupRedLines(c, r).map((g) => `${c.topics.find((t) => t.id === g.topicId).short}: ${g.partyIds.map((id) => c.byId.get(id).name).join(', ')}`).join(' · ');
  return r.length ? `🚩 ${T.results.redLinesCrossed(r.length, list)}` : T.results.noRedLinesCrossed;
}
// The results card, scoped: the header (one line when all are members; else the members, then the parties outside the
// coalition, each in the neutral marker with its role in text), the snapshot (members-only title, the counts label only
// with outside parties, the red-line line right after the counts, then the separate outside block), and the same marker
// in the supporters/abstainers card and the seats card rows. Members never get the marker.
// The method page's data download (#18): both links resolve from the page (same origin, under the CSP) to the files in
// site/download/, byte for byte in size, with the position note and the CC BY 4.0 notice in the page's language.
const DOWNLOAD_JS = `(async () => { const s = document.querySelector('#download'); if (!s) return null;
  const links = [...s.querySelectorAll('a[data-download]')];
  const files = await Promise.all(links.map(async (a) => { const r = await fetch(a.href); return { f: a.dataset.download, href: a.getAttribute('href'), download: a.hasAttribute('download'),
    status: r.status, type: r.headers.get('content-type'), size: (await r.arrayBuffer()).byteLength }; }));
  return { files, license: s.querySelector('a[rel~="license"]')?.href ?? null, text: s.innerText.replace(/\\s+/g, ' ').trim() }; })()`;
// #17: the method page's a-priori power section. Results mode: the label, both references (DOI links), the results
// source line before the table, every faction in the site's party order with its seats and both indices to one decimal.
// Polls mode, with seats shown or hidden: no section at all.
const POWER_JS = `(() => { const s = document.querySelector('#power'); if (!s) return null; const table = s.querySelector('table');
  const src = s.querySelector('.seat-src');
  return { label: s.querySelector('.power-label')?.innerText.trim(), refs: [...s.querySelectorAll('a[href^="https://doi.org/"]')].map((a) => a.getAttribute('href')),
    srcFirst: Boolean(src && table && (src.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)),
    rows: [...(table?.querySelectorAll('tbody tr') ?? [])].map((tr) => [...tr.children].map((c) => c.innerText.trim())) }; })()`;
// An element's text from textContent, whitespace collapsed and trimmed (null when it is missing). innerText skips what
// is not rendered, so it reads '' inside a closed <details>: read text there with this, never innerText. Page side, embed
// it in a snippet (`const t = ${TEXT_FN};`); from a section, text(sel).
const TEXT_FN = "(e) => e ? e.textContent.replace(/\\s+/g, ' ').trim() : null";
// Text escaped twice shows its entities (&quot; in the joint-lists rule, broken by bidi(), 9.11.2026). textContent, so
// text inside closed <details> is checked too.
const ENTITY_JS = `(() => { const m = document.body.textContent.match(/&(?:quot|amp|lt|gt|#39|#x?[0-9a-f]+);/i); if (!m) return '';
  const t = document.body.textContent; return t.slice(Math.max(0, m.index - 30), m.index + 20).replace(/\\s+/g, ' '); })()`;
// Routes that stay in the fragment as written: the views, and the method page's in-page targets.
const ROUTE_TOKENS = ['build', 'results', 'method', ...METHOD_ANCHORS];
// The method page (progressive disclosure): five <details> groups, all closed on a plain #method. A deep link opens the
// target's group and scrolls the target into view; the rest stay closed. Checked before anything is opened by hand,
// since inside a closed group an element's rect is empty (top 0 would pass a position check). Results mode adds the
// promise tracker's group after the rules (#74): its labels rest on the government in office, so polls and hidden have none.
const METHOD_GROUPS = ['calc', 'rules', ...(RESULTS ? ['promises'] : []), 'data', 'changes', 'privacy-a11y'];
const methodLinkErrors = (target, height) => `(() => { const gs = [...document.querySelectorAll('#method details.mgroup')]; const out = [];
  if (gs.map((g) => g.id).join() !== ${JSON.stringify(METHOD_GROUPS.join())}) out.push('groups ' + gs.map((g) => g.id).join());
  if (gs.some((g) => g.querySelector(':scope > summary > h2') === null)) out.push('a group summary without its h2');
  const t = ${JSON.stringify(target)}; const el = t && document.getElementById(t); const g = el?.closest('details.mgroup');
  const open = gs.filter((x) => x.open).map((x) => x.id);
  if (!t && open.length) out.push('open on load: ' + open.join());
  if (t && !el) out.push('#' + t + ' is missing');
  if (el && g && (!g.open || open.length !== 1)) out.push('#' + t + ': expected only its group (' + g.id + ') open, open: ' + (open.join() || 'none'));
  if (el && !g && open.length) out.push('#' + t + ' is outside the groups, yet open: ' + open.join());
  if (el) { const r = el.getBoundingClientRect(); if (!r.height || r.top < 0 || r.top > ${height} - 120) out.push('#' + t + ' did not scroll into view (top ' + Math.round(r.top) + ', height ' + Math.round(r.height) + ')'); }
  return out.join('; '); })()`;
// Every group opened, so the content checks read the same text as before the groups (innerText skips closed <details>).
const OPEN_GROUPS_JS = "document.querySelectorAll('#method details.mgroup').forEach((d) => { d.open = true; }), true";
function powerErrors(lng, got) {
  if (!RESULTS) return got ? ['the power section must not appear in polls mode'] : [];
  if (!got) return ['the power section is missing'];
  const T = lng === 'he' ? S : EN;
  const errs = [];
  if (got.label !== T.power.label) errs.push(`label "${got.label}"`);
  if (got.refs.join(' ') !== 'https://doi.org/10.1287/moor.4.2.99 https://doi.org/10.2307/1951053') errs.push(`references ${got.refs}`);
  if (!got.srcFirst) errs.push('the results source line must come before the table');
  const want = powerIndices(posCtx[lng]).map((r) => [posCtx[lng].byId.get(r.partyId).name, String(r.seats), T.power.pct(r.banzhaf), T.power.pct(r.shapleyShubik)]);
  if (JSON.stringify(got.rows) !== JSON.stringify(want)) errs.push(`rows ${JSON.stringify(got.rows)}, expected ${JSON.stringify(want)}`);
  return errs;
}

function downloadErrors(lng, got) {
  const D = (lng === 'he' ? S : EN).method.download;
  if (!got) return ['the download section is missing'];
  const errs = [];
  const want = { csv: 'text/csv', json: 'application/json' };
  if (got.files.map((x) => x.f).join() !== 'csv,json') errs.push(`expected the CSV and JSON links, got ${got.files.map((x) => x.f).join() || 'none'}`);
  for (const x of got.files) {
    const local = join(ROOT, 'site', x.href);
    if (x.href !== `download/mi-im-mi-positions.${x.f}` || !x.download) errs.push(`${x.f}: link should be download/mi-im-mi-positions.${x.f} with the download attribute (${x.href})`);
    if (x.status !== 200 || !x.type?.startsWith(want[x.f])) errs.push(`${x.f}: HTTP ${x.status}, ${x.type}`);
    else if (!existsSync(local) || x.size !== statSync(local).size) errs.push(`${x.f}: ${x.size} bytes served, not the size of site/${x.href}`);
  }
  const norm = (v) => v.replace(/\u200E/g, '').replace(/\s+/g, ' ').trim();
  for (const t of [D.title, D.line(loadData().positions.length), D.positionNote, D.license]) if (!norm(got.text).includes(norm(t))) errs.push(`missing text: "${t}"`);
  if (got.license !== D.licenseUrl) errs.push(`the ${D.licenseName} link should go to ${D.licenseUrl} (${got.license})`);
  return errs;
}
// The method page's data changes (#19): every changelog.json entry, newest first, with its date and kind, and the exact
// line in the page's language (a placement from the party name and the two axis labels, a token as the party's name).
const CHANGES_JS = `(() => { const ul = document.querySelector('#changes-list'); return ul ? [...ul.children].map((li) => ({ kind: li.dataset.kind,
  date: li.querySelector('time')?.getAttribute('datetime'), text: li.innerText.replace(/\\s+/g, ' ').trim() })) : null; })()`;
function changesErrors(lng, got) {
  const T = lng === 'he' ? S : EN;
  const G = T.method.changes;
  const { parties, topics, changelog } = loadData();
  const L = (rec) => (lng === 'he' ? rec : { ...rec, ...rec.en });
  const pname = (id) => L(parties.find((p) => p.id === id)).name;
  const tp = (id) => L(topics.find((t) => t.id === id));
  const label = (t, v) => (v == null ? T.sheet.noPositionLabel : t.axis[String(v)]);
  if (!got?.length) return ['the changes list is missing or empty'];
  if (got.length !== changelog.entries.length) return [`expected ${changelog.entries.length} entries, got ${got.length}`];
  return changelog.entries.flatMap((e, i) => {
    const t = e.kind === 'placement' ? tp(e.topic) : null;
    const line = t ? G.placement(pname(e.party), t.name, label(t, e.from), label(t, e.to))
      : e[lng].replace(/\{(party|topic):([^}]*)\}/g, (_, k, id) => (k === 'party' ? pname(id) : tp(id).name));
    const want = `${T.fmtDate(e.date)} · ${G.kinds[e.kind]}: ${line}`.replace(/\s+/g, ' ');
    return got[i].date === e.date && got[i].kind === e.kind && got[i].text === want ? [] : [`entry ${i + 1}: expected "${want}", got "${got[i].text}"`];
  });
}
// The "updated" date in the footer and at the end of the method page: the newest changelog entry's, in the page's language.
const UPDATED_JS = `[document.querySelector('#footer .f-meta')?.textContent ?? '', document.querySelector('#method .method-end + p')?.textContent ?? '']`;
function updatedErrors(lng, [footer, method]) {
  const T = lng === 'he' ? S : EN;
  const d = T.fmtDate(loadData().changelog.entries[0].date);
  const wantFooter = `${T.updated(d)} · ${T.footer.notAdvice}`;
  return [...(footer === wantFooter ? [] : [`footer: expected "${wantFooter}", got "${footer}"`]),
    ...(method === T.method.updated(d) ? [] : [`method page: expected "${T.method.updated(d)}", got "${method}"`])];
}
const CARD_JS = `(() => { const h = document.querySelector('#results-coalition'); const t = (e) => e ? e.innerText.replace(/\\s+/g, ' ').trim() : null;
  const lines = [...h.querySelectorAll(':scope > .coalition-line')]; const o = document.querySelector('#results .overall');
  const bd = o?.querySelector('.breakdown'); const ob = o?.querySelector('.outside-block');
  const after = []; for (let e = bd?.nextElementSibling; e && after.length < 2; e = e.nextElementSibling) after.push(e.className);
  return { lines: lines.map((l) => l.classList.contains('coalition-outside') ? t(l.querySelector(':scope > .muted')) : t(l)),
    memberChips: lines[0]?.querySelectorAll('.outside').length ?? 0, chips: [...h.querySelectorAll('.outside')].map(t),
    chipsListed: h.querySelectorAll('.outside-list[role="list"] > li > .outside').length,
    perChips: [...document.querySelectorAll('#results .periphery .per-party .row-title .outside')].map(t),
    // textContent: the rows sit in the collapsed details.
    depChips: [...document.querySelectorAll('#results .seats-card li .outside')].map((e) => e.textContent.trim()),
    title: o && bd ? t(o.querySelector('h2')) : null, scope: document.querySelectorAll('.overall-scope').length,
    label: t(o?.querySelector('.breakdown-label')), labelBefore: !o?.querySelector('.breakdown-label') || o.querySelector('.breakdown-label').nextElementSibling === bd,
    after, block: ob ? { heading: t(ob.querySelector('h3')), link: t(ob.querySelector('[data-act="to-periphery"]')) } : null }; })()`;
const sortP = (c, ids) => [...ids].sort((a, b) => c.order.get(a) - c.order.get(b));
function cardErrors(lng, state, got) {
  const c = posCtx[lng];
  const T = lng === 'he' ? S : EN;
  const R = T.results;
  const nm = (id) => c.byId.get(id).name;
  const st = { ...state, members: sortP(c, state.members), supporters: sortP(c, state.supporters), abstainers: sortP(c, state.abstainers) };
  const { outside } = coalitionGroups(st);
  const side = outside.length > 0;
  // #H2: the base party carries what its star means; the others plain.
  const members = st.members.map((id) => (id === st.base ? R.baseTag(nm(id)) : nm(id))).join(' · ');
  const chips = outside.map((o) => R.outsideParty(nm(o.partyId), R.roleName[o.role]));
  const want = {
    lines: side ? [`${R.membersLabel(st.members.length)}: ${members}`, `${R.outsideLabel}:`] : [`${R.coalitionLabel}: ${members}`],
    memberChips: 0, chips, chipsListed: chips.length,
    perChips: st.members.length ? chips : [],
    depChips: SEATS_HIDDEN ? [] : dependence(c, st).filter((p) => p.role !== 'member').map((p) => nm(p.partyId)),
    scope: 0,
  };
  if (st.members.length >= 2) {
    Object.assign(want, {
      title: R.summaryTitleScoped(st.members.length), label: side ? R.breakdownLabel : null, labelBefore: true,
      // #H1: in results mode the "positions as of election eve" line sits right under the counts.
      after: RESULTS ? ['positions-asof', 'small redlines-line'] : side ? ['small redlines-line', 'outside-block'] : ['small redlines-line'],
      block: side ? { heading: R.outsideHeading, link: R.peripheryLink(peripheryClashes(c, st)) } : null,
    });
  }
  const out = [];
  for (const [k, v] of Object.entries(want)) {
    let g = /** @type {any} */ (got[k]);
    // The red-line line is muted when none is crossed; only its own class matters here.
    if (k === 'after') g = g.map((x) => (x.includes('redlines-line') ? 'small redlines-line' : x)).slice(0, /** @type {string[]} */ (v).length);
    if (JSON.stringify(g) !== JSON.stringify(v)) out.push(`results card ${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(g)}`);
  }
  return out;
}
// The share text, exactly: the members, then (only with outside parties) those parties with roles and their clashes.
function shareTextFor(lng, state) {
  const c = posCtx[lng];
  const T = lng === 'he' ? S : EN;
  const nm = (id) => c.byId.get(id).name;
  const st = { ...state, members: sortP(c, state.members), supporters: sortP(c, state.supporters), abstainers: sortP(c, state.abstainers) };
  return T.share.text(st.members.map((id) => `${id === st.base ? '★ ' : ''}${nm(id)}`).join(' + '), analyze(c, st).clashTopics, peripheryClashes(c, st),
    coalitionGroups(st).outside.map((o) => [nm(o.partyId), T.results.roleName[o.role]]));
}
const REDLINES_JS = "[...document.querySelectorAll('#results .overall .redlines-line')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).join('|')";
const oppositionQs = serializeState(ctx, { base: null, ...pr.opposition });

// name, url suffix, expected view after load. The coalition lives in the fragment: `#<view>?m=…`.
const at = (route, qs) => `#${route}${qs}`;
const cases = [
  // #57: results mode loads #build (bare `/` is the government's landing, checked in `gov`); polls and hidden stay bare.
  ['build-empty', HOME, 'build'],
  ['build-coalition', at('build', coalitionQs), 'build'],
  ['build-linked', '#build?m=zehut', 'build'],
  ['results-coalition', at('results', coalitionQs), 'results'],
  ['results-opposition', at('results', oppositionQs), 'results'],
  ['results-unity', at('results', serializeState(ctx, { base: null, ...pr.unity })), 'results'],
  ['results-opposition-arab', at('results', serializeState(ctx, { base: null, ...pr['opposition-arab'] })), 'results'],
  ['results-pair', '#results?m=together,democrats', 'results'],
  ['results-single', '#results?m=likud', 'results'],
  ['results-base-likud', at('results', serializeState(ctx, { base: 'likud', members: pr.coalition.members })), 'results'],
  ['results-low-coverage', '#results?m=shas,utj,zehut,likud', 'results'],
  // Roles: an old link with o= (outside support, now "תומכת", still in the query), and supporters plus abstainers.
  ['results-old-outside', '?m=yashar,together,democrats,yisrael-beiteinu&o=raam', 'results'],
  ['results-roles', '#results?m=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam,utj', 'results'],
  ['build-roles', '#build?m=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam,utj', 'build'],
  // Pivotal parties (#13): the media scenarios with an abstainer that matters (רע״ם) and with 3 of 5 members pivotal.
  ['results-scenario-arab', '#results?m=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam', 'results'],
  ['results-pivotal-partial', '#results?m=likud,yashar,together,religious-zionism,zehut', 'results'],
  // The compact seats line (#H1): above 61, exactly 61, short of 61, and the reference link with a base party.
  ...(RESULTS ? [
    ['results-65', '#results?m=likud,yashar,together,religious-zionism', 'results'],
    ['results-61', '#results?m=likud,yashar,together,zehut', 'results'],
    ['results-48', '#results?m=yashar,together,democrats,yisrael-beiteinu', 'results'],
    ['results-ref', '#results?b=together&m=likud,yashar,otzma-yehudit', 'results'],
  ] : []),
  ['method', '#method', 'method'],
  ['privacy', '#privacy', 'method'],
  ['accessibility', '#accessibility', 'method'],
  ['privacy-with-state', '#privacy?m=likud,yashar', 'method'],
  // A group from the table of contents, and (results mode) a section inside a group: each opens its group on first load.
  ['changes', '#changes', 'method'],
  ...(RESULTS ? [['power', '#power', 'method']] : []),
  // Links from before the move: the query is read, then moved to the fragment; other params (?s=wa) stay.
  ['legacy-results', coalitionQs, 'results'], // a shared link without a hash opens #results
  ['legacy-build', `${coalitionQs}#build`, 'build'],
  ['legacy-s-wa', `?s=wa&${coalitionQs.slice(1)}`, 'results'],
  ['legacy-below-threshold', '?m=likud,yashar,kalkalit#results', 'results'],
];

// Poll-derived text that must not appear anywhere when showSeats is off.
const POLL_TEXT = /מנדטים|מנ׳|סקר|על הסף|מתוך 61|\(61\+\)|≈\d/;
const leakIds = new RegExp(`[?&;]([bmoqa])=|${parties.map((p) => p.id).join('|')}`, 'i');
const legal = `ממוצע סקרים שפורסמו עד ${meta.pollsAsOf.split('-').reverse().join('.')}. הסקרים אינם עדכניים, ואין ללמוד מהם על דפוסי הצבעה או עמדות הציבור כיום.`;
// The line that must precede any seat number, and its element.
const SRC_TEXT = RESULTS ? meta.resultsStatus : legal;
const SRC_SEL = RESULTS ? '.seat-src' : '.poll-legal';
// #H1: the compact seats line under the coalition header, as each language should render it. Members only: the seats
// against 61, no verdict. With supporters or abstainers: the vote line, the verdict, the members alone. Results mode:
// the short source "(מקור: ועדת הבחירות)" at the end of the first line.
// #57: with the government's roles (results mode only, GOV is null otherwise) the count is "לפי המנדטים: …", and the
// verdict is the recorded Knesset vote with its own short source; every other coalition keeps "הייתה זוכה".
const isGovRoles = (state) => Boolean(GOV) && sameRoles(state, GOV);
function compactText(lng, state) {
  const c = posCtx[lng];
  const T = lng === 'he' ? S : EN;
  const n = (x) => T.seats.num(x, RESULTS);
  const mg = (x) => T.seats.margin(majorityMargin(x), RESULTS);
  const v = investiture(c, state);
  const src = RESULTS ? ` (${T.elected.srcLabel}: ${T.elected.srcName})` : '';
  if (!coalitionGroups(state).outside.length) return [T.seats.compact(n(v.membersSeats), mg(v.membersSeats)).join(' · ') + src];
  const gv = isGovRoles(state) ? GOV.vote : null;
  return [`${gv ? `${T.gov.bySeats} ` : ''}${T.seats.vote(n(v.for), n(v.against), n(v.abstain))}${src}`,
    gv ? `${gv.for > gv.against ? '✓' : '✕'} ${T.gov.won(T.fmtDate(gv.date), gv.for, gv.against, gv.abstained)} (${T.elected.srcLabel}: ${T.gov.protocol})`
      : `${v.approved ? '✓' : '✕'} ${v.approved ? T.seats.approved : T.seats.rejected}`,
    T.seats.membersLine(n(v.membersSeats), mg(v.membersSeats))];
}
// #H1: the seats card after the friction card: the summary, and the rows (every selected party, by role then party order).
function seatsCardText(lng, state) {
  const c = posCtx[lng];
  const T = lng === 'he' ? S : EN;
  const K = T.seats.card;
  const n = (x) => T.seats.num(x, RESULTS);
  const mg = (x) => T.seats.margin(majorityMargin(x), RESULTS);
  const rows = dependence(c, state);
  const roles = coalitionGroups(state).outside.length > 0;
  if (!rows.length) return { title: K.title, summary: [K.noMajority], intro: null, rows: null };
  const cnt = neededCount(rows);
  return {
    title: K.title,
    summary: [K.members(cnt.members.needed, cnt.members.total), ...(roles ? [K.outside(cnt.outside.needed, cnt.outside.total)] : [])],
    intro: roles ? K.rolesIntro : null,
    rows: rows.map((r) => {
      const nm = c.byId.get(r.partyId).name;
      return roles
        ? K.roleRow(nm, r.role, n(r.vote.for), n(r.vote.against), K.outcome[r.vote.approved ? 'yes' : r.tie ? 'tie' : 'no'], r.breaksMajority ? K.membersAlone(n(r.vote.membersSeats), mg(r.vote.membersSeats)) : null)
        : K.memberRow(nm, n(r.vote.membersSeats), mg(r.vote.membersSeats), r.tie ? n(r.vote.for) : null);
    }),
  };
}
const SEATS_JS = `(() => { const t = ${TEXT_FN};
  const b = document.querySelector('#results-coalition .seats-compact'); const s = document.querySelector('#results .seats-card');
  const d = s?.querySelector('details.dep'); const src = s?.querySelector('${SRC_SEL}');
  return {
    compact: b ? [...b.querySelectorAll(':scope > p:not(.poll-legal)')].map(t) : null,
    compactHrefs: b ? [...b.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')) : null,
    compactLegalFirst: b ? b.firstElementChild?.classList.contains('poll-legal') : null,
    card: s ? { title: t(s.querySelector('h3')), src: t(src), srcHref: src?.querySelector('a')?.getAttribute('href') ?? null, srcSecond: s.children[1] === src,
      summary: [...s.querySelectorAll(':scope > .dep-summary')].map(t), open: d ? d.open : null,
      intro: d?.querySelector(':scope > p') ? t(d.querySelector(':scope > p')) : null, rows: d ? [...d.querySelectorAll('.dep-list > li')].map(t) : null } : null,
    // Card A (the snapshot) is positions only: no seat figure, no seat source line.
    snapshotSeats: [...document.querySelectorAll('#results .overall')].map((o) => o.querySelectorAll('.seat-fig, .seat-src, .poll-legal, .seats-line').length + (/מנדט|בעד \\d|נגד \\d|\\b61\\b|\\bseats?\\b|For \\d|Against \\d/i.test(o.innerText) ? 1 : 0)).reduce((a, x) => a + x, 0),
  }; })()`;
// #H2: the gap tags, exactly ("4 זוגות בסתירה חזיתית"), with the level's icon, in the order of the crises.
const GAPTAGS_JS = `[...document.querySelectorAll('#results .gap-head .lv')].map(${TEXT_FN})`;
function gapTagErrors(lng, state, got) {
  if (state.members.length < 3) return [];
  const T = lng === 'he' ? S : EN;
  const want = analyze(posCtx[lng], state).crises.map((x) => `${T.levels[x.worst.level].icon} ${T.results.pairsTag(x.worst.level, x.morePairs + 1)}`);
  return JSON.stringify(got) === JSON.stringify(want) ? [] : [`gap tags: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`];
}
// Errors for the compact line and the seats card, in one language. Hidden mode: neither exists.
function seatsErrors(lng, state, got) {
  const out = [];
  if (got.snapshotSeats) out.push('the snapshot (card A) shows a seat figure or a seat source line');
  if (SEATS_HIDDEN || !state.members.length) {
    if (got.compact !== null || got.card !== null) out.push('no compact seats line and no seats card expected here');
    return out;
  }
  const want = compactText(lng, state);
  if (JSON.stringify(got.compact) !== JSON.stringify(want)) out.push(`compact seats line: expected ${JSON.stringify(want)}, got ${JSON.stringify(got.compact)}`);
  // The CEC link on the count; with the government's roles, the Knesset protocol's link on the verdict after it.
  const wantHrefs = [meta.resultsSourceUrl, ...(isGovRoles(state) ? [GOV.vote.url] : [])];
  if (RESULTS && JSON.stringify(got.compactHrefs) !== JSON.stringify(wantHrefs)) out.push(`compact seats line: expected the source links ${JSON.stringify(wantHrefs)}, got ${JSON.stringify(got.compactHrefs)}`);
  if (!RESULTS && !got.compactLegalFirst) out.push('compact seats line: the legal sentence must come first');
  const wc = seatsCardText(lng, state);
  const g = got.card;
  if (!g) { out.push('seats card missing'); return out; }
  const srcText = lng === 'he' ? SRC_TEXT : (RESULTS ? meta.en.resultsStatus : legal);
  if (g.title !== wc.title || !g.src?.includes(srcText) || !g.srcSecond || (RESULTS && g.srcHref !== meta.resultsSourceUrl)) out.push(`seats card: the title then the full source line (with its link) expected first (${JSON.stringify(g)})`);
  if (JSON.stringify(g.summary) !== JSON.stringify(wc.summary)) out.push(`seats card summary: expected ${JSON.stringify(wc.summary)}, got ${JSON.stringify(g.summary)}`);
  if (wc.rows ? g.open !== false : g.open !== null) out.push(`seats card details: ${wc.rows ? 'must be closed on load' : 'not expected without a majority'} (open: ${g.open})`);
  if (JSON.stringify(g.rows) !== JSON.stringify(wc.rows) || g.intro !== wc.intro) out.push(`seats card rows: expected ${JSON.stringify([wc.intro, wc.rows])}, got ${JSON.stringify([g.intro, g.rows])}`);
  return out;
}
// #H3: in a position block with a red line, the 🚩 tag first, then the summary, the quote and the source, and the
// red-line block ("הקו האדום, בלשונם") last.
const REDLINE_ORDER_JS = (scope) => `(() => { const e = [...document.querySelectorAll('${scope} .pos .redline-ev')].find((x) => x.getClientRects().length || x.closest('details')); if (!e) return 'no red-line block';
  const pos = e.parentElement; const kids = [...pos.children]; const i = kids.indexOf(e);
  const flag = pos.querySelector(':scope > p .tag-red')?.closest('p'); const src = pos.querySelector(':scope > .source'); const q = pos.querySelector(':scope > blockquote');
  const summary = kids.find((k) => k.tagName === 'P' && !k.className && !k.querySelector('.tag'));
  if (!flag || kids.indexOf(flag) > i) return 'the 🚩 tag must come before the red-line block';
  if (!summary || !src) return 'the summary or the source line is missing';
  return [summary, q, src].filter(Boolean).every((x) => kids.indexOf(x) < i) && i === kids.length - 1 ? 'ok' : 'the red-line block must come after the summary, the quote and the source'; })()`;
// Motion (party-sheet section): the animations that ran since the page loaded (window.__anims, an init script), the
// sheet's state and the gap chevron's transition. Every other check runs under prefers-reduced-motion: reduce.
const MOTION_JS = `JSON.stringify({ open: document.querySelector('#sheet').open, anims: window.__anims,
  chev: (() => { const e = document.querySelector('#results .gap .chev'); return e ? getComputedStyle(e).transitionDuration : null; })() })`;
// Page-side snippets (strings evaluated in the page) live here at module level, defined before any section can use them.
const LEGAL_CHECK = `(() => {
  const pts = (el, fxs, fys) => { const r = el.getBoundingClientRect(); return fxs.flatMap((fx) => fys.map((fy) => [r.left + r.width * fx, r.top + r.height * fy])); };
  const hit = (el, [x, y]) => y >= 0 && y < innerHeight && x >= 0 && x < innerWidth && el.contains(document.elementFromPoint(x, y));
  // Content under the sticky results bar at the top has been scrolled past, like content above the viewport.
  const bar = [...document.querySelectorAll('.resbar')].find((e) => e.getClientRects().length);
  const top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
  const bad = [];
  // Every seat figure (.seat-fig) in every seats block, not just the first line (#H1). The source: polls mode, the full
  // legal sentence; results mode, the full results line in the builder's box and the seats card, and the link to the
  // CEC results in the compact line and the completions card (the authorized #H1 change).
  for (const box of document.querySelectorAll('.seats-box, .seats-compact, .seats-card, .completions')) {
    const l = ${RESULTS ? `box.matches('.seats-box, .seats-card') ? box.querySelector('.seat-src') : box.querySelector('a[href="${meta.resultsSourceUrl}"]')` : "box.querySelector('.poll-legal')"};
    for (const n of box.querySelectorAll('.seat-fig')) {
      if (!n.getClientRects().length) continue;
      if (!pts(n, [0.05, 0.5, 0.95], [0.25, 0.75]).some((p) => p[1] >= top && hit(n, p))) continue; // numbers not visible
      const shown = l && pts(l, [0.05, 0.3, 0.5, 0.7, 0.95], [0.15, 0.5, 0.85]).every((p) => p[1] < top || hit(l, p));
      if (!shown) { bad.push(box.className.split(' ').find((x) => /seats-|completions/.test(x)) ?? box.className); break; }
    }
  }
  return bad.join(', ');
})()`;
const HIT_JS = (sel, max) => `(() => { const out = [];
  for (const el of [...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length).slice(0, ${max})) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y0 = r.top + r.height / 2;
    const on = (y) => { const h = document.elementFromPoint(x, y); return h !== null && (h === el || el.contains(h)); };
    let up = 0, down = 0; while (up < 80 && on(y0 - up - 1)) up++; while (down < 80 && on(y0 + down + 1)) down++;
    out.push([(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20), up + down + 1]);
  } return out; })()`;
const ONE_STOP = `[...document.querySelectorAll('[role="radiogroup"]')].every((g) => { const z = [...g.querySelectorAll('[role="radio"]')].filter((r) => r.tabIndex === 0); return z.length === 1 && z[0].getAttribute('aria-checked') === 'true'; })`;
// Hebrew text outside an element with lang="he" (an untranslated string on the English page).
const HEBREW_OUTSIDE = `(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { if (!/[\\u05D0-\\u05EA]/.test(n.data)) continue; const el = n.parentElement;
    if (el.closest('noscript, script, style') || el.closest('[lang]')?.lang === 'he') continue; out.push(n.data.trim().slice(0, 40)); }
  return out.slice(0, 3).join(' | '); })()`;
const CLOSEST_SHEET_JS = (T) => `(() => { const s = document.querySelector('#sheet'); if (!s.open) return null;
  const rows = (root) => [...(root?.querySelectorAll('[data-act="closest-apply"]') ?? [])].map((b) => ({ ids: b.dataset.ids, text: b.innerText.replace(/\\s+/g, ' '), warn: b.querySelector('.tag-warn') !== null }));
  const src = s.querySelector('.seat-src'); const first = s.querySelector('[data-act="closest-apply"]'); const part = s.querySelector('#closest-partial-list');
  const toggle = s.querySelector('[data-act="closest-partial"]');
  return { title: s.querySelector('h2')?.innerText, focus: document.activeElement === s.querySelector('h2'),
    src: src?.innerText ?? '', srcFirst: Boolean(src && first && (src.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)),
    srcVisible: Boolean(src) && src.getBoundingClientRect().top >= 0 && src.getBoundingClientRect().bottom <= innerHeight,
    full: rows(s.querySelector('.sheet-inner > .closest-list')), partial: part && !part.hidden ? rows(part) : null,
    toggle: toggle ? toggle.innerText.replace(/^[▸▾]\\s*/, '') + '|' + toggle.getAttribute('aria-expanded') : '',
    note: s.innerText.includes(${JSON.stringify(T.closest.partialNote)}), text: s.innerText.replace(/\\s+/g, ' '),
    overflow: s.scrollWidth > s.clientWidth + 1 || (document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width) }; })()`;
const FOCUS_JS = (id) => `document.activeElement === document.querySelector(${JSON.stringify(METHOD_GROUPS.includes(id) ? `#${id} > summary` : `#${id}`)})`;
// The language switch: both names, the current one first as plain text (aria-current), the other a button, each with
// its own lang; set off from the nav; and the header (logo, nav link, switch) on one line (up to 56px tall with the
// links' tap padding; a wrapped line is 60px or more).
const SWITCH_CHECK = (cur) => `(() => { const sw = document.querySelector('#lang-switch'); const items = [...sw.querySelectorAll('strong, button')];
  const got = items.map((e) => e.tagName + ':' + e.lang + ':' + (e.getAttribute('aria-current') || '')).join(' ');
  const want = ${JSON.stringify(cur === 'en' ? 'STRONG:en:true BUTTON:he:' : 'STRONG:he:true BUTTON:en:')};
  if (got !== want) return 'items ' + got;
  if (parseFloat(getComputedStyle(sw).borderInlineStartWidth) < 1) return 'no divider from the nav';
  const rows = ['#brand-name', '#nav-method', '#lang-switch'].map((q) => document.querySelector(q).getBoundingClientRect());
  const mid = (r) => r.top + r.height / 2;
  if (rows.some((r) => Math.abs(mid(r) - mid(rows[0])) > 8 || r.height > 56)) return 'header wraps: ' + rows.map((r) => Math.round(r.top) + '/' + Math.round(r.height)).join(' ');
  return 'ok'; })()`;
const BK = 'JSON.stringify([location.hash, document.activeElement?.dataset?.key, scrollY])';
const UNDO_STATE = `JSON.stringify((() => { const l = document.querySelector('#results-undo .undo-line'); const a = document.activeElement;
  return { line: l ? l.querySelector('.undo-text').innerText : null, focus: a && a === document.querySelector('#results h2') ? 'heading' : (a?.dataset?.key || a?.id || a?.tagName),
    btn: l ? (() => { const b = l.querySelector('[data-act="undo"]'); return [b.innerText.trim(), document.getElementById(b.getAttribute('aria-describedby'))?.innerText ?? null]; })() : null,
    live: document.querySelector('#live').textContent, toastAction: document.querySelectorAll('#toast button, #toast a, #toast [data-act]').length,
    hash: location.hash.split('?')[0] }; })())`;
const LINE_LAYOUT = `(() => { const bad = []; const l = document.querySelector('#results-undo .undo-line'); if (!l) return 'no line';
  if (getComputedStyle(l).position !== 'static') bad.push('not in the flow');
  const r = l.getBoundingClientRect(), bar = document.querySelector('#results-bar').getBoundingClientRect(); const rtl = document.dir === 'rtl';
  if (r.top < bar.bottom - 0.5) bad.push('under the sticky bar');
  for (const sel of ['#results-coalition .coalition-line', '#results ${SRC_SEL}', '#results .seats-line']) for (const e of document.querySelectorAll(sel)) {
    const b = e.getBoundingClientRect(); if (b.height && b.top < r.bottom - 0.5 && b.bottom > r.top + 0.5) bad.push('overlaps ' + sel); }
  if (document.documentElement.scrollWidth > innerWidth || innerWidth > screen.width) bad.push('horizontal scroll');
  const [u, x] = l.querySelectorAll('button');
  for (const b of [u, x]) { const q = b.getBoundingClientRect(); if (q.width < 44 || q.height < 44) bad.push('target ' + Math.round(q.width) + 'x' + Math.round(q.height));
    if (q.left < r.left - 0.5 || q.right > r.right + 0.5) bad.push('button outside the line'); }
  const ub = u.getBoundingClientRect(), xb = x.getBoundingClientRect();
  if (rtl ? !(xb.right <= ub.left + 0.5 && xb.left - r.left < 6) : !(xb.left >= ub.right - 0.5 && r.right - xb.right < 6)) bad.push('close is not at the line end');
  if (x.getAttribute('aria-label') === null || u.getAttribute('aria-describedby') !== 'undo-text') bad.push('names');
  const src = document.querySelector('#results ${SRC_SEL}'), num = document.querySelector('#results .seats-line');
  if (src && num && !(src.compareDocumentPosition(num) & Node.DOCUMENT_POSITION_FOLLOWING)) bad.push('source line after the numbers');
  return bad.join('; '); })()`;
const LAYOUT_CHECK = `(() => { const bad = []; const rtl = document.documentElement.dir === 'rtl';
  const brand = document.querySelector('.brand').getBoundingClientRect(), nav = document.querySelector('.topnav').getBoundingClientRect();
  const gap = rtl ? brand.left - nav.right : nav.left - brand.right; if (gap < 16) bad.push('brand–nav gap ' + Math.round(gap) + 'px');
  const bar = document.querySelector('.topbar-in'); if (bar.scrollWidth > bar.clientWidth + 1) bad.push('header overflows');
  const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; };
  const segs = [...document.querySelectorAll('#results .seg-label')];
  if (segs.some((e) => lines(e) > 1)) bad.push('overview topic label wraps or hyphenates: ' + segs.filter((e) => lines(e) > 1).map((e) => e.textContent).join(', '));
  const rows = new Set([...document.querySelectorAll('#results .seg')].map((e) => Math.round(e.getBoundingClientRect().top))).size;
  if (rows !== (innerWidth <= 600 ? 2 : 1)) bad.push('overview has ' + rows + ' rows');
  if (rtl) { const tx = [...document.querySelectorAll('#matrix .topic-btn')].map((b) => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect(); });
    const sep = Math.min(...tx.slice(1).map((r, i) => tx[i].left - r.right)); if (sep < 4) bad.push('matrix headers ' + sep.toFixed(1) + 'px apart'); }
  const note = document.querySelector('#lang-note'); if (!note.hidden && innerWidth <= 400 && lines(note) > 1) bad.push('translation line wraps');
  return bad.join('; '); })()`;
const ENLARGE = (pct) => `(() => { document.documentElement.style.setProperty('font-size', '${pct}%'); document.body.style.setProperty('font-size', '${16 * pct / 100}px'); return true; })()`;
const SHEET_X = `(() => { const vv = visualViewport; const d = document.querySelector('#sheet'); if (!d?.open) return 'sheet not open';
  const h = d.querySelector('.sheet-head').getBoundingClientRect(); const x = d.querySelector('.sheet-close').getBoundingClientRect(); const s = d.getBoundingClientRect();
  const top = vv.offsetTop, bottom = vv.offsetTop + vv.height, left = vv.offsetLeft, right = vv.offsetLeft + vv.width;
  if (x.width < 44 || x.height < 44) return 'close is ' + x.width + 'x' + x.height;
  if (x.top < top - .5 || x.bottom > bottom + .5 || x.left < left - .5 || x.right > right + .5) return 'close outside the visible viewport (top ' + Math.round(x.top) + ', viewport top ' + Math.round(top) + ')';
  if (h.top < top - .5) return 'sheet bar starts above the visible viewport (' + Math.round(h.top) + ')';
  if (x.top < h.top - .5 || x.bottom > h.bottom + .5) return 'close does not fit in the bar (bar ' + Math.round(h.height) + 'px)';
  if (s.top < top + 8 - .5) return 'sheet leaves no room above it (' + Math.round(s.top - top) + 'px)';
  if (s.bottom > bottom + .5) return 'sheet runs below the visible viewport';
  return 'ok'; })()`;
const lineCount = (sel) => `[...document.querySelectorAll('${sel}')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; })`;
const WHY_JS = (scope) => `(() => { const w = document.querySelector('${scope} .why-row'); if (!w) return null; const b = w.querySelector('.lv'), t = w.querySelector('.why-text');
  if (!b || !t || w.firstElementChild !== b) return { bad: 'badge must come first' };
  return { below: b.getBoundingClientRect().bottom <= t.getBoundingClientRect().top + 1, text: t.innerText.trim() }; })()`;
const LATIN_OUT = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].flatMap((el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
  while (w.nextNode()) { const n = w.currentNode; if (/[A-Za-z]/.test(n.data) && !n.parentElement.closest('bdi')) out.push(n.data.trim().slice(0, 50)); } return out; })`;
const PADDED = (sel) => `(document.querySelector(${JSON.stringify(sel)})?.innerText.match(/(^|[^\\d.])(0\\d\\.\\d{1,2}|\\d{1,2}\\.0\\d)\\.20\\d\\d/g) ?? []).map((s) => s.trim())`;
const SHEET_STATE = "JSON.stringify([document.body.dataset.view, location.hash, document.querySelector('#sheet').open])";
const FIT_COMMON = `const bad = []; const vw = document.documentElement.clientWidth;
  const textBox = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const out = (t, c) => t.left < c.left - .5 || t.right > c.right + .5;
  if (document.documentElement.scrollWidth > vw + 1) bad.push('the page scrolls sideways by ' + (document.documentElement.scrollWidth - vw) + 'px');
  if (innerWidth > screen.width) bad.push('the page is ' + innerWidth + 'px wide on a ' + screen.width + 'px screen (the viewport widened to fit it)');
  const bar = document.querySelector('.topbar-in'); if (bar.scrollWidth > bar.clientWidth + 1) bad.push('header bar overflows');
  const parts = [document.querySelector('.brand'), document.querySelector('.navlink'), document.querySelector('.langswitch')].map((e) => e.getBoundingClientRect());
  if (parts.some((a, i) => parts.some((b, j) => j > i && a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5))) bad.push('header items overlap');
  if (parts.some((p) => p.left < -.5 || p.right > vw + .5)) bad.push('a header item leaves the viewport');`;
const FIT_RESULTS = `(() => { ${FIT_COMMON}
  const wrap = document.querySelector('#matrix .table-wrap'); const wr = wrap.getBoundingClientRect();
  if (wrap.scrollWidth > wrap.clientWidth + 1) bad.push('the matrix scrolls sideways by ' + (wrap.scrollWidth - wrap.clientWidth) + 'px');
  document.querySelectorAll('#matrix thead th').forEach((th) => { const b = th.querySelector('.topic-btn'); const t = textBox(b); const c = th.getBoundingClientRect();
    if (out(t, c) || t.top < c.top - .5 || t.bottom > c.bottom + .5) bad.push('matrix header "' + b.textContent + '" leaves its column');
    if (t.left < Math.max(wr.left, 0) - .5 || t.right > Math.min(wr.right, vw) + .5) bad.push('matrix header "' + b.textContent + '" leaves the viewport');
    if (vw <= 480) { if (!getComputedStyle(b).writingMode.startsWith('vertical')) bad.push('matrix header "' + b.textContent + '" is not vertical');
      else if (c.bottom - t.bottom > 12) bad.push('matrix header "' + b.textContent + '" is not next to the cells (' + Math.round(c.bottom - t.bottom) + 'px above)'); } });
  document.querySelectorAll('#results .seg').forEach((g) => { const l = g.querySelector('.seg-label'); if (out(textBox(l), g.getBoundingClientRect())) bad.push('overview label "' + l.textContent + '" leaves its tile'); });
  // One card per column (#35): the header's box sits within its column, with a visible gap to the next one.
  const hb = [...document.querySelectorAll('#matrix thead th')].map((th) => [th.getBoundingClientRect(), th.querySelector('.topic-btn').getBoundingClientRect(), th.querySelector('.topic-btn').textContent]);
  for (const [c, b, name] of hb) if (b.left < c.left - .5 || b.right > c.right + .5) bad.push('matrix header card "' + name + '" is wider than its column');
  const xs = hb.map(([, b]) => b).sort((p, q) => p.left - q.left);
  // The same gap as the cells under them (the first row's cells), and at least 2px.
  const cs = [...document.querySelectorAll('#matrix tbody tr:first-child .cell')].map((e) => e.getBoundingClientRect()).sort((p, q) => p.left - q.left);
  const cellGap = Math.min(...cs.slice(1).map((r, i) => r.left - cs[i].right));
  for (let i = 1; i < xs.length; i++) { const g = xs[i].left - xs[i - 1].right; if (g < Math.max(2, cellGap - 1)) bad.push('matrix header cards ' + g.toFixed(1) + 'px apart (cells: ' + cellGap.toFixed(1) + 'px)'); }
  // The confidence-vote line: each segment on one line (it wraps only between them).
  document.querySelectorAll('#results-coalition .seats-compact .nw').forEach((e) => { const r = document.createRange(); r.selectNodeContents(e); if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) bad.push('vote segment "' + e.textContent + '" breaks across lines'); });
  return bad; })()`;
const FIT_BUILD = `(() => { ${FIT_COMMON}
  document.querySelectorAll('.task').forEach((t, i) => { const c = t.getBoundingClientRect();
    if ([...t.querySelectorAll('*')].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && out(r, c); })) bad.push('task card ' + (i + 1) + ' content leaves the card'); });
  return bad; })()`;
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NOBREAK_JS = (sels, names) => {
  const src = [...[...new Set(names)].sort((a, b) => b.length - a.length).map(reEsc), '≈?\\d[\\d,.]*(?: (?:מול|מתוך|vs|of) ≈?\\d[\\d,.]*)', '≈?\\d+ (?:מנדטים|seats?)'].join('|');
  return `(() => { const bad = []; let seen = 0; const re = new RegExp(${JSON.stringify(src)}, 'g');
    for (const root of document.querySelectorAll(${JSON.stringify(sels.join(', '))})) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(re)) {
        if (!m[0].includes(' ')) continue;
        seen++;
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        if (new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size > 1) bad.push('"' + m[0] + '" breaks across lines');
      }
    }
    return { bad, seen }; })()`;
};
const SHELL_SHOWN_JS = "['main', '#footer', '.topnav'].every((s) => getComputedStyle(document.querySelector(s)).visibility === 'visible')";
const SHEET_RECS = `(() => { const s = document.querySelector('#sheet'); if (!s.open) return null; const t = (e) => e ? e.innerText.replace(/\\s+/g, ' ').trim() : null;
  const src = s.querySelector('.recs-src'), tally = s.querySelector('.recs-tally'), table = s.querySelector('.recs-table'), mandate = s.querySelector('.recs-mandate');
  const before = (a, b) => Boolean(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
  const inner = s.querySelector('.sheet-inner');
  return { title: t(s.querySelector('h2')), src: t(src), srcHref: src?.querySelector('a')?.getAttribute('href'), mandate: t(mandate),
    quote: t(tally?.querySelector('.q-text')), by: t(tally?.querySelector('.q-by')), byHref: tally?.querySelector('.q-by a')?.getAttribute('href') ?? null,
    order: before(src, mandate) && before(mandate, tally) && before(tally, table) && inner.firstElementChild?.tagName === 'H2' && inner.children[1] === src,
    rows: [...(table?.querySelectorAll('tbody tr') ?? [])].map((r) => ({ id: r.dataset.party, cells: [...r.children].map(t), href: r.querySelector('a')?.getAttribute('href'),
      ext: r.querySelector('a')?.target === '_blank' && /noopener/.test(r.querySelector('a')?.rel ?? ''), label: r.querySelector('a')?.getAttribute('aria-label') })),
    // One neutral style for every candidate: no class at all inside the rows.
    styled: [...(table?.querySelectorAll('tbody *') ?? [])].filter((e) => e.className || e.getAttribute('style')).length,
    hebrew: /[\\u0590-\\u05FF]/.test([...s.querySelectorAll('.sheet-inner *')].filter((e) => !e.closest('[lang="he"]') && !e.children.length).map((e) => e.innerText).join(' ')),
    overflow: s.scrollWidth > s.clientWidth + 1 || (document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width) }; })()`;
const LINE_JS = `(() => { const box = document.querySelector('#builder .seats-box'); const line = box?.querySelector('.recs-line'); const b = line?.querySelector('button');
  return { box: Boolean(box), line: Boolean(line), any: document.querySelectorAll('.recs-line, .recs-party').length, afterSrc: (line?.previousElementSibling?.classList.contains('positions-asof') && line.previousElementSibling.previousElementSibling?.classList.contains('seat-src')) ?? false,
    text: b ? b.innerText.replace(/\\s+/g, ' ').trim() : null, h: b ? b.getBoundingClientRect().height : 0, overflow: (document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width) }; })()`;
const server = base ? null : await serve();
const baseUrl = (base ?? server.url).replace(/\/?$/, '/');
const onProd = new URL(baseUrl).hostname === PROD_HOST;
// Leftover smoke Chromes from ended runs are killed first (browser.mjs), so runs can overlap.
const { profile, kill: killChrome } = launchChrome();
let cleaned = false;
// Synchronous, so it also runs from the 'exit' handler.
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { server?.stop(); } catch { /* ignore */ }
  killChrome();
}
process.on('exit', cleanup);
for (const [sig, code] of /** @type {[NodeJS.Signals, number][]} */ ([['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]])) {
  process.on(sig, () => { logErr(`✗ smoke interrupted (${sig}) during: ${current || '(start)'}`); cleanup(); process.exit(code); });
}
const watchdog = setTimeout(() => {
  logErr(`✗ smoke watchdog: the run did not finish in ${WATCHDOG_MS >= 60000 ? `${WATCHDOG_MS / 60000} min` : `${WATCHDOG_MS / 1000}s`}; last step: ${current || '(start)'}`);
  cleanup();
  process.exit(1);
}, WATCHDOG_MS);
watchdog.unref();

const errors = [];
// The sections with errors, for the rerun command ('*': an error outside any section).
const failedSections = new Set();
const pushError = errors.push.bind(errors);
errors.push = (...e) => { failedSections.add(section || '*'); return pushError(...e); };
const beacons = [];
// The site's requests while the load section records them (#45: no data file is fetched twice).
let siteRequests = null;
const siteHost = new URL(baseUrl).host;
const partyIds = new RegExp(parties.map((p) => p.id).join('|'), 'i');
// Set by go() while an old-format link (state in the query) loads.
let legacyNav = false;
let exitCode = 0;
// The section being run (--only), and how long each one took.
let section = '';
let sectionStart = 0;
const sectionTimes = [];
const endSection = () => { if (section) sectionTimes.push(`${section} ${Math.round((Date.now() - sectionStart) / 1000)}s`); section = ''; };
const sec = (name) => { endSection(); if (!ONLY.has(name)) return false; section = name; sectionStart = Date.now(); return true; };
const t0 = Date.now();
try {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  // Files from before the per-mode folders (smoke/*.png, progress.log), but not the step timings (timings.mjs).
  for (const f of readdirSync(SMOKE)) try { if (f !== 'timings.log' && !statSync(join(SMOKE, f)).isDirectory()) rmSync(join(SMOKE, f), { force: true }); } catch { /* another run removed it */ }
  step('start');
  const c = await pageClient(profile, { stepMs: STEP_MS, where });
  // #72: every viewport emulation also sets the screen to the same size. Mobile emulation widens the layout viewport to
  // content wider than it (innerWidth grows with it, so scrollWidth > innerWidth can't see it). The page-overflow checks
  // also compare innerWidth with screen.width, the emulated width (unset, desktop reports the real screen's).
  { const send = c.send; c.send = (method, params, ...rest) => send(method, method === 'Emulation.setDeviceMetricsOverride' ? { screenWidth: params.width, screenHeight: params.height, ...params } : params, ...rest); }
  c.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(`[${current}] exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`[${current}] console.error: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`[${current}] ${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (m.method === 'Network.loadingFailed' && !m.params.canceled) errors.push(`[${current}] request failed: ${m.params.errorText}`);
    if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) errors.push(`[${current}] HTTP ${m.params.response.status} ${m.params.response.url}`);
    // The coalition never reaches the site's server: no request URL or Referer to it may carry state. Only an old-format
    // link's own load (the document and what the parser starts before the app runs) may, and never a data fetch.
    if (m.method === 'Network.requestWillBeSent' && new URL(m.params.request.url).host === siteHost) {
      const { url, headers } = m.params.request;
      siteRequests?.push(new URL(url).pathname);
      const carries = (u) => { try { const q = new URL(u).search; return stateKeysIn(q) || partyIds.test(q); } catch { return false; } };
      const leaked = [url, headers.Referer ?? headers.referer].filter((u) => u && (carries(u) || /[?&](party|label|topic)=/.test(u)));
      const parserLoad = ['Document', 'Stylesheet', 'Script', 'Image'].includes(m.params.type);
      if (leaked.length && !(legacyNav && parserLoad)) errors.push(`[${current}] a ${m.params.type} request to the site carries coalition state: ${leaked.join(' | ')}`);
    }
    if (m.method === 'Fetch.requestPaused') {
      // GoatCounter beacons are recorded for the privacy check but never sent (no test traffic in the stats).
      const url = m.params.request.url;
      beacons.push(url);
      const decoded = decodeURIComponent(url);
      const q = new URL(url).searchParams;
      if (leakIds.test(decoded.replace(/^https?:\/\/[^/]+\/count\?/, ''))) {
        errors.push(`[${current}] GoatCounter beacon leaks coalition data: ${decoded}`);
      }
      if ([...q.keys()].some((k) => !['p', 't', 's', 'r', 'rnd'].includes(k)) || !/^\/(index\.html)?$/.test(q.get('p') ?? '')) {
        errors.push(`[${current}] GoatCounter beacon carries unexpected fields or path: ${decoded}`);
      }
      c.send('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, body: '' }).catch(() => {});
    }
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await c.send(`${d}.enable`);
  // Every check runs under prefers-reduced-motion: reduce, so nothing waits for the sheet's slide-in or a transition
  // (app.css keeps them all under a no-preference query). One check in party-sheet runs without it (MOTION_JS).
  const motion = (value) => c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  await motion('reduce');
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__anims = []; document.addEventListener('animationstart', (e) => window.__anims.push((e.target.id || e.target.tagName) + ':' + e.animationName), true);" });
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  await c.send('Fetch.enable', { patterns: [{ urlPattern: '*goatcounter.com/count*' }] });
  // CSP violations become console errors and fail the run.
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `document.addEventListener('securitypolicyviolation', (e) =>
    console.error('CSP violation: ' + e.effectiveDirective + ' blocked ' + (e.blockedURI || 'inline') + ' ' + (e.sample || '')));` });
  // For settle(): the page counts its pending short timers (up to 500 ms, e.g. the live region's 50 ms; not the toast's
  // seconds) and its fetches.
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const w = window; const st = w.setTimeout, ct = w.clearTimeout, f = w.fetch;
    const pending = new Set(); const n = w.__smoke = { timers: 0, fetches: 0, setTimeout: st.bind(w) };
    w.setTimeout = function (fn, ms, ...a) { if (typeof fn !== 'function' || !((ms ?? 0) <= 500)) return st.call(w, fn, ms, ...a);
      const id = st.call(w, () => { if (pending.delete(id)) n.timers--; fn(...a); }, ms); pending.add(id); n.timers++; return id; };
    w.clearTimeout = function (id) { if (pending.delete(id)) n.timers--; return ct.call(w, id); };
    w.fetch = function (...a) { n.fetches++; return f.apply(this, a).finally(() => { n.fetches--; }); }; })();` });

  if (process.env.SMOKE_SIMULATE_HANG) {
    step('simulated-hang');
    await c.send('Runtime.evaluate', { expression: 'new Promise(() => {})', awaitPromise: true });
  }
  const evaluate = async (expr) => (await c.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;
  // Waits until the page is still (browser.mjs SETTLE_JS): at most ms, the fixed sleep it replaces (#37).
  const settles = { n: 0, capped: 0 };
  const settle = async (ms) => {
    settles.n++;
    try { if (!(await c.send('Runtime.evaluate', { expression: SETTLE_JS(ms), returnByValue: true, awaitPromise: true })).result.value) settles.capped++; } catch { await sleep(ms); }
  };
  const ready = () => waitFor(() => evaluate("document.querySelector('#builder')?.children.length > 0"));
  // A fresh load (a URL that differs only in its fragment would otherwise be a same-document navigation).
  const go = async (url) => {
    // A sheet just closed goes back over its own history entry (#41), asynchronously: let that land first, or it would
    // undo this navigation. An open sheet (left open on purpose) has nothing pending.
    await waitFor(() => evaluate("location.protocol === 'about:' || document.querySelector('#sheet')?.open || !history.state?.sheet"), 3000).catch(() => {});
    await c.send('Page.navigate', { url: 'about:blank' });
    legacyNav = isLegacy(url.slice(baseUrl.length));
    await c.send('Page.navigate', { url });
  };
  // The fragment's state params, as a string.
  const frag = () => evaluate("location.hash.split('?')[1] ?? ''");
  // The text of the first element matching sel (TEXT_FN: textContent, so it reads inside a closed <details> too).
  const text = (sel) => evaluate(`(${TEXT_FN})(document.querySelector(${JSON.stringify(sel)}))`);
  const setSize = (z, height = z.height) => c.send('Emulation.setDeviceMetricsOverride', { width: z.width, height, deviceScaleFactor: z.dpr, mobile: z.mobile });

  const shoot = async (z, file, full = true, always = false) => {
    if (!SHOTS && !always) return;
    let height = z.height;
    if (full) {
      const { cssContentSize } = await c.send('Page.getLayoutMetrics');
      height = Math.min(Math.ceil(cssContentSize.height), 9000);
      await setSize(z, height);
      await settle(200);
    }
    const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, file), Buffer.from(data, 'base64'));
    // Readable segments of the same page: <name>.<n>.png (CSS px, 900 tall)
    if (full) {
      const SEG = 900;
      for (let i = 0; i * SEG < height; i++) {
        const clip = { x: 0, y: i * SEG, width: z.width, height: Math.min(SEG, height - i * SEG), scale: 1 };
        const seg = await c.send('Page.captureScreenshot', { format: 'png', clip });
        writeFileSync(join(OUT, file.replace('.png', `.${i + 1}.png`)), Buffer.from(seg.data, 'base64'));
      }
    }
    await setSize(z);
  };

  if (sec('views')) for (const z of VIEW_SIZES) {
    await setSize(z);
    for (const [name, suffix, expectView] of cases) {
      step(`${name}@${z.width}`);
      await go(baseUrl + suffix);
      await waitFor(() => evaluate("document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
      await settle(250);
      const view = await evaluate('document.body.dataset.view');
      if (view !== expectView) errors.push(`[${current}] expected view "${expectView}", got "${view}"`);
      // The URL settles as <other query params>#<route>?<normalized state>: an old link's state has moved to the
      // fragment, ids that can't be selected are gone, and a link without a view opens #results.
      const exp = parseLocation(splitSuffix(suffix), passedIds);
      const token = exp.route && ROUTE_TOKENS.includes(exp.route) ? exp.route : expectView;
      const wantUrl = exp.search + (selected(exp.state).length || exp.route ? `#${token}${serializeState(ctx, exp.state)}` : '');
      const gotUrl = await evaluate('location.search + location.hash');
      if (gotUrl !== wantUrl) errors.push(`[${current}] URL should settle on "${wantUrl}", got "${gotUrl}"`);
      // The method page: groups closed on #method, a deep link (the route) opens its group and is scrolled into view.
      // Then every group is opened for the content checks below.
      if (expectView === 'method') {
        const bad = await evaluate(methodLinkErrors(exp.route === 'method' ? null : exp.route, z.height));
        if (bad) errors.push(`[${current}] method page: ${bad}`);
        await evaluate(OPEN_GROUPS_JS);
      }
      if (expectView === 'build') {
        const title = await evaluate('document.title');
        if (title !== S.pageTitle) errors.push(`[${current}] <title> must be "${S.pageTitle}", got "${title}"`);
        const purpose = await evaluate("document.querySelector('#purpose')?.innerText || ''");
        if (!purpose.endsWith('זו לא המלצת הצבעה.')) errors.push(`[${current}] build view is missing the purpose line`);
        if (!/ממצעים, מהצהרות רשמיות ומהצעות חוק שהמפלגות יזמו או קידמו/.test(purpose) || purpose.includes('הצבעות')) errors.push(`[${current}] purpose line must name all three source kinds, with record = bills (no votes)`);
        const mix = await evaluate("document.querySelector('#source-mix')?.innerText || ''");
        if (!/\d+ עמדות מתועדות: \d+ לפי מצע, \d+ לפי הצהרות, \d+ לפי רקורד/.test(mix)) errors.push(`[${current}] source-mix line missing (${mix})`);
        if (RESULTS) {
          if (await evaluate("document.querySelector('#voter-info') !== null")) errors.push(`[${current}] election-day voter-info line still shown in results mode`);
        } else {
          const voter = await evaluate("(() => { const e = document.querySelector('#voter-info'); const a = e?.querySelector('a'); return e && a ? e.innerText + ' | ' + a.href : ''; })()");
          if (!/27\.10/.test(voter) || !/7:00–22:00/.test(voter) || !voter.endsWith('| https://www.gov.il/apps/moin/bocharim/')) errors.push(`[${current}] voter-info line missing or wrong (${voter})`);
        }
        const roleHint = await evaluate(`document.querySelector('#builder').innerText.includes(${JSON.stringify(S.builder.hint)})`);
        if (!roleHint) errors.push(`[${current}] role explanation missing in the picker`);
        // Each selected row has a 3-way role radiogroup with exactly one checked option, matching the URL.
        const roles = await evaluate(`(() => { const out = {}; for (const g of document.querySelectorAll('#builder .roles[role="radiogroup"]')) {
          if (!g.getAttribute('aria-label')) return 'unlabeled group'; const on = g.querySelectorAll('[role="radio"][aria-checked="true"]'); if (on.length !== 1) return 'checked ' + on.length;
          // Tap target >= 44px tall: the segment (or its ::after) must answer hits 4px above and below its box.
          for (const b of g.querySelectorAll('[role="radio"]')) { b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); const x = r.left + r.width / 2;
            if (r.height < 36 || ![r.top - 4, r.bottom + 4].every((y) => y < 0 || y >= innerHeight || b.contains(document.elementFromPoint(x, y)))) return 'segment tap target under 44px (' + b.dataset.key + ': h' + Math.round(r.height) + ', above ' + (document.elementFromPoint(x, r.top - 4)?.className || '-') + ', below ' + (document.elementFromPoint(x, r.bottom + 4)?.className || '-') + ')'; }
          out[on[0].dataset.id] = on[0].dataset.role; } window.scrollTo(0, 0); return JSON.stringify(out); })()`);
        const q = stateParams(suffix);
        const want = {};
        for (const [k, role] of [['b', 'member'], ['m', 'member'], ['o', 'supporter'], ['a', 'abstainer']]) for (const id of (q.get(k) ?? '').split(',').filter((x) => passedIds.includes(x))) want[id] ??= role;
        const got = roles.startsWith('{') ? JSON.parse(roles) : roles;
        if (typeof got === 'string' || Object.keys(want).some((id) => got[id] !== want[id]) || Object.keys(got).length !== Object.keys(want).length) errors.push(`[${current}] role controls ${roles} do not match the link ${JSON.stringify(want)}`);
      }
      const overflow = await evaluate('(document.documentElement.scrollWidth > window.innerWidth + 1 || window.innerWidth > screen.width)');
      if (overflow) errors.push(`[${current}] horizontal page overflow`);
      const entity = await evaluate(ENTITY_JS);
      if (entity) errors.push(`[${current}] an HTML entity shown as text (escaped twice?): ${entity}`);
      // Results mode: a grey "positions as of election eve" line right after the source line in the builder's seats box,
      // and right after the counts in the snapshot, which describes the positions (#H1).
      if (RESULTS && (expectView === 'build' || (expectView === 'results' && members_in_url(suffix) && name !== 'results-single'))) {
        const asOf = await evaluate(`(() => { const prev = document.querySelector('${expectView === 'build' ? '#builder .seats-box .seat-src' : '#results .overall .breakdown'}');
          const l = prev?.nextElementSibling; return l?.classList.contains('positions-asof') ? l.innerText.trim() : 'missing'; })()`);
        if (asOf !== S.elected.positionsAsOf) errors.push(`[${current}] positions-as-of line missing after the ${expectView === 'build' ? 'source line' : 'counts'} (${asOf})`);
      }
      // Results mode: no poll disclaimer anywhere, and no poll figures outside the method page's comparison table.
      if (RESULTS && (expectView === 'method' ? /הסקרים אינם עדכניים/ : /הסקרים אינם עדכניים|ממוצע סקרים/).test(await evaluate('document.body.innerText'))) errors.push(`[${current}] poll disclaimer or poll figures shown in results mode`);
      if (RESULTS && name === 'method') {
        const vs = await evaluate(`(() => { const t = document.querySelector('#method .vs-table'); if (!t) return 'missing';
          const rows = [...t.querySelectorAll('tbody tr')]; const seats = rows.reduce((n, r) => n + Number(r.cells[2].innerText), 0); // cells: name, poll average, seats
          return rows.length + ',' + seats; })()`);
        if (vs !== `${parties.length},120`) errors.push(`[${current}] polls-vs-results table: expected ${parties.length} rows summing to 120 seats (${vs})`);
      }
      if (SEATS_HIDDEN) {
        const seatText = await evaluate(`(document.body.innerText.match(${POLL_TEXT}) || [])[0] || ''`);
        if (await evaluate("document.querySelector('.pivotal, .seats-compact, .seats-card, .seat-fig') !== null")) errors.push(`[${current}] showSeats is off but a seats line or the seats card is shown`);
        if (seatText) errors.push(`[${current}] showSeats is off but poll-derived text is visible: "${seatText}"`);
        if (expectView === 'build') {
          const order = await evaluate("[...document.querySelectorAll('#builder [data-act=\"toggle\"]')].map((b) => b.dataset.id).join(',')");
          if (order !== ballotOrder(parties).map((p) => p.id).join(',')) errors.push(`[${current}] showSeats is off but parties are not in ballot-letter order: ${order}`);
        }
      } else if (expectView === 'build') {
        // The seats box above the chips carries the full source line (also with no party selected, since chips show seats).
        const box = await evaluate(`(() => { const b = document.querySelector('#builder .seats-box'); if (!b) return 'missing box'; if (!b.innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(SRC_TEXT)})) return 'sentence missing';
          const l = b.querySelector('${SRC_SEL}'), sl = b.querySelector('.seats-line'); const a = getComputedStyle(l), c = getComputedStyle(sl);
          if (a.fontSize !== c.fontSize || a.color !== getComputedStyle(document.body).color) return 'style ' + a.fontSize + '/' + c.fontSize + ' ' + a.color;
          if (!(l.compareDocumentPosition(sl) & Node.DOCUMENT_POSITION_FOLLOWING)) return 'sentence must come before the numbers';
          return 'ok'; })()`);
        if (box !== 'ok') errors.push(`[${current}] seats box: ${box}`);
        const line = await evaluate("(() => { const e = document.querySelector('#builder .seats-box .seats-line'); const lh = parseFloat(getComputedStyle(e).lineHeight); return e.getBoundingClientRect().height > lh * 1.5 ? 'wraps' : 'ok'; })()");
        if (line !== 'ok') errors.push(`[${current}] seat line wraps onto two lines`);
        const chipsBelow = await evaluate("(() => { const b = document.querySelector('#builder .seats-box'); const c = document.querySelector('#builder .plist'); return b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING ? 'ok' : 'chips before box'; })()");
        if (chipsBelow !== 'ok') errors.push(`[${current}] seats box must sit directly above the chips`);
        // The sticky bar holds only the party count and the button: no seats, no poll text.
        const barInfo = await evaluate("(() => { const b = document.querySelector('#bar'); return b.hidden ? 'hidden' : b.innerText.replace(/\\s+/g, ' ').trim(); })()");
        if (members_in_url(suffix)) {
          if (!/^\d+ מפלגות נבחרו|^מפלגה אחת נבחרה/.test(barInfo) || /מנדט|סקר|≈|\d{2,}/.test(barInfo.replace(/^\d+ מפלגות נבחרו/, ''))) errors.push(`[${current}] sticky bar must hold only the party count and button, got "${barInfo}"`);
          // Nothing may cover the bar's button.
          const btn = await evaluate(`(() => { const a = document.querySelector('#bar a.btn'); if (!a) return 'missing'; const r = a.getBoundingClientRect(); const pts = []; for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.2, 0.5, 0.8]) pts.push([r.left + r.width * fx, r.top + r.height * fy]);
            const bad = pts.filter(([x, y]) => { const e = document.elementFromPoint(x, y); return !e || !(a === e || a.contains(e)); }); return bad.length ? 'covered by ' + (document.elementFromPoint(bad[0][0], bad[0][1])?.id || document.elementFromPoint(bad[0][0], bad[0][1])?.tagName) : 'ok'; })()`);
          if (btn !== 'ok') errors.push(`[${current}] bar button obscured: ${btn}`);
        } else if (barInfo !== 'hidden') errors.push(`[${current}] sticky bar should be hidden with no party selected`);
      }
      if (expectView === 'build') {
        // Party picker: one checkbox row per party, no nested controls inside a checkbox, rows >= 44px, aligned pill column.
        const pick = await evaluate(`(() => { const rows = [...document.querySelectorAll('#builder .prow-main')]; if (rows.length !== ${passedIds.length}) return 'rows ' + rows.length;
          if (rows.map((r) => r.dataset.id).join(',') !== ${JSON.stringify(passedIds.join(','))}) return 'order ' + rows.map((r) => r.dataset.id).join(',');
          if (rows.some((r) => r.getAttribute('role') !== 'checkbox' || !['true', 'false'].includes(r.getAttribute('aria-checked')))) return 'role/aria-checked';
          if (rows.some((r) => r.querySelector('button, a, input'))) return 'nested control in a checkbox row';
          if (rows.some((r) => r.getBoundingClientRect().height < 44)) return 'row under 44px';
          if (document.querySelector('#builder .mini, #builder [data-act="base"]')) return 'star/remove buttons still in the picker';
          const xs = [...document.querySelectorAll('#builder .pills')].map((e) => Math.round(e.getBoundingClientRect().left)); if (new Set(xs).size > 1) return 'pills not aligned: ' + [...new Set(xs)].join(',');
          return 'ok'; })()`);
        if (pick !== 'ok') errors.push(`[${current}] party picker: ${pick}`);
        if (RESULTS) {
          // Lists under the threshold: one collapsed section, viewable, not selectable.
          const below = await evaluate(`(() => { const d = document.querySelector('#builder details.below'); if (!d) return 'missing'; if (d.open) return 'open by default';
            if (d.querySelector('[role="checkbox"], input')) return 'selectable';
            const ids = [...d.querySelectorAll('[data-act="party"]')].map((b) => b.dataset.id).join(','); return ids === ${JSON.stringify(ctx.parties.filter((p) => !ctx.passed(p.id)).map((p) => p.id).join(','))} ? 'ok' : 'ids ' + ids; })()`);
          if (below !== 'ok') errors.push(`[${current}] below-threshold section: ${below}`);
        }
      }
      if (expectView === 'results' && !SEATS_HIDDEN) {
        // Any seat figure on the results view comes with the full source line in the seats card (#H1).
        const ok = await evaluate(`document.querySelectorAll('#view-results .seat-fig').length === 0 || (document.querySelector('#results .seats-card')?.innerText.replace(/\\s+/g, ' ') ?? '').includes(${JSON.stringify(SRC_TEXT)})`);
        if (!ok) errors.push(`[${current}] results show seats without the full source line in the seats card`);
        {
          const st = parseLocation(splitSuffix(suffix), passedIds).state;
          const got = await evaluate(SEATS_JS);
          for (const e of seatsErrors('he', st, got)) errors.push(`[${current}] ${e}`);
          const rows = got.card?.rows ?? null;
          const needed = (got.card?.summary ?? [])[0];
          // Fixed cases, from the data: רע״ם's vote against still leaves no majority in the scenario; 3 of 5 members needed.
          if (RESULTS && name === 'results-scenario-arab' && !(rows?.length === 6 && rows.includes('אם רע״ם תצביע נגד: 59 מול 61 · אין רוב'))) errors.push(`[${current}] expected 6 rows with "אם רע״ם תצביע נגד: 59 מול 61 · אין רוב", got ${JSON.stringify(rows)}`);
          if (RESULTS && name === 'results-pivotal-partial' && (needed !== '3 מתוך 5 החברות הכרחיות: בלי כל אחת מהן אין רוב' || dependence(posCtx.he, st).filter((r) => r.needed).map((r) => r.partyId).join(',') !== 'likud,yashar,together')) errors.push(`[${current}] expected הליכוד, ישר!, ביחד needed (3 מתוך 5), got ${JSON.stringify(got.card?.summary)}`);
          if (RESULTS && name === 'results-coalition' && (rows !== null || needed !== S.seats.card.noMajority)) errors.push(`[${current}] the vote fails: the no-majority line and no rows expected`);
          if (RESULTS && name === 'results-ref' && (got.compact?.[0] !== '67 מנדטים · 6 מעל הרוב (מקור: ועדת הבחירות)' || !rows?.includes('בלי עוצמה יהודית: 60 מנדטים (חסר מנדט אחד לרוב, תיקו 60 מול 60)'))) errors.push(`[${current}] reference link: expected "67 מנדטים · 6 מעל הרוב" and the 60 מול 60 tie row (${JSON.stringify(got)})`);
          if (RESULTS && name === 'results-61' && got.compact?.[0] !== '61 מנדטים · בדיוק רוב (מקור: ועדת הבחירות)') errors.push(`[${current}] expected exactly 61 (${got.compact?.[0]})`);
          if (RESULTS && name === 'results-48' && got.compact?.[0] !== '48 מנדטים · חסרים 13 לרוב (מקור: ועדת הבחירות)') errors.push(`[${current}] expected 48, 13 short (${got.compact?.[0]})`);
          if (RESULTS && name === 'results-65' && got.compact?.[0] !== '65 מנדטים · 4 מעל הרוב (מקור: ועדת הבחירות)') errors.push(`[${current}] expected 65, 4 above (${got.compact?.[0]})`);
          // The details open and close from the keyboard (Enter, then Space) on the summary.
          if (name === 'results-ref' || name === 'results-roles') {
            const press = async (k, code, text) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k === ' ' ? 'Space' : k, windowsVirtualKeyCode: code, ...(type === 'keyDown' && text ? { text } : {}) }); await settle(80); };
            const isOpen = () => evaluate("document.querySelector('#results .seats-card details.dep')?.open ?? null");
            await evaluate("document.querySelector('#results .seats-card details.dep > summary').focus()");
            await press('Enter', 13, '\r');
            const afterEnter = await isOpen();
            await press(' ', 32, ' ');
            const afterSpace = await isOpen();
            if (afterEnter !== true || afterSpace !== false) errors.push(`[${current}] seats card details: Enter should open (${afterEnter}) and Space close (${afterSpace})`);
          }
        }
        if (expectView === 'results' && members_in_url(suffix) && name !== 'results-single' && !(await evaluate("document.querySelector('#matrix .tap-hint')?.innerText.includes('לחצו על כל תא או נושא')"))) errors.push(`[${current}] matrix tap hint missing`);
        const line = await evaluate("document.querySelector('#results-coalition')?.innerText || ''");
        if (!line.trim()) errors.push(`[${current}] results are missing the coalition line`);
        // Investiture with roles (#H1: the compact line's first line): "בעד X · נגד Y · נמנעות Z", summing to 120, and the
        // icon+text verdict after it. Members only: no verdict (the margin says it); checked exactly in seatsErrors.
        if (members_in_url(suffix) && !SEATS_HIDDEN && /[?&][oa]=/.test(suffix)) {
          const vote = await evaluate(`(() => { const b = document.querySelector('#results-coalition .seats-compact'); if (!b) return 'no compact line'; const t = b.innerText.replace(/\\s+/g, ' ');
            const m = t.match(/בעד ≈?(\\d+) · נגד ≈?(\\d+) · נמנעות ≈?(\\d+)/); if (!m) return 'vote line missing';
            const v = b.querySelector('.verdict'); if (!v || !/^[✓✕] הממשלה (הייתה|לא הייתה) זוכה באמון/.test(v.innerText.trim())) return 'verdict missing';
            if (!/חברות הקואליציה לבדן: ≈?\\d+/.test(t)) return 'members line missing'; return m.slice(1).join(','); })()`);
          if (!/^\d+,\d+,\d+$/.test(vote)) errors.push(`[${current}] investiture: ${vote}`);
          else if (RESULTS && vote.split(',').reduce((a, b) => a + Number(b), 0) !== 120) errors.push(`[${current}] investiture numbers must sum to 120 (${vote})`);
          if (RESULTS && name === 'results-roles' && vote !== '59,46,15') errors.push(`[${current}] expected בעד 59 · נגד 46 · נמנעות 15, got ${vote}`);
          if (RESULTS && name === 'results-old-outside' && vote !== '56,64,0') errors.push(`[${current}] expected בעד 56 · נגד 64 · נמנעות 0, got ${vote}`);
        } else if (members_in_url(suffix) && await evaluate("document.querySelector('#results-coalition .verdict') !== null")) errors.push(`[${current}] members only: no verdict line expected`);
        // Supporters and abstainers: own card, listed with their role; never inside the coalition cards.
        const q = stateParams(suffix);
        const side = [...(q.get('o') ?? '').split(','), ...(q.get('a') ?? '').split(',')].filter(Boolean);
        if (side.length) {
          // #71: the card is open while the members alone are short of 61 (or seats are hidden), else collapsed. A
          // collapsed card is checked for that, then opened, and its rows are checked the same way.
          const wantOpen = SEATS_HIDDEN || !investiture(ctx, parseLocation(splitSuffix(suffix), passedIds).state).membersMajority;
          const isOpen = await evaluate("document.querySelector('#results .periphery .periphery-details')?.open ?? null");
          if (isOpen !== wantOpen) errors.push(`[${current}] supporters/abstainers card: open should be ${wantOpen} by the 61-seat rule, got ${isOpen}`);
          if (isOpen === false) await evaluate("document.querySelector('#results .periphery .periphery-details').open = true");
          const per = await evaluate(`(() => { const c = document.querySelector('#results .periphery'); if (!c) return 'missing';
            const names = [...c.querySelectorAll('.per-party .row-title')].map((e) => e.innerText); return names.join('|'); })()`);
          const wantNames = side.map((id) => parties.find((p) => p.id === id).name);
          if (per === 'missing' || !wantNames.every((n) => per.includes(n))) errors.push(`[${current}] supporters/abstainers card missing or incomplete (${per})`);
          const leak = await evaluate(`[...document.querySelectorAll('#results .gap-head, #results .card:not(.periphery) .pair-btn, #matrix .party-btn')].map((e) => e.innerText).join('|')`);
          const leaked = wantNames.filter((n) => leak.includes(n));
          if (leaked.length) errors.push(`[${current}] supporters/abstainers counted in the coalition analysis: ${leaked.join(', ')}`);
        }
      }
      if (expectView === 'results') {
        const share = await evaluate("document.querySelectorAll('#results-bar [data-act=\"share\"]').length");
        const want = name === 'results-single' ? 0 : 1;
        if (share !== want) errors.push(`[${current}] share button count ${share}, expected ${want}`);
        // Shared links carry the coalition in the fragment only, with no other query params.
        const wa = await evaluate("document.querySelector('#results a[href^=\"https://wa.me/\"]')?.href || ''");
        const wantShare = `${baseUrl}#results${serializeState(ctx, parseLocation(splitSuffix(suffix), passedIds).state)}`;
        if (wa && !new URL(wa).searchParams.get('text').endsWith(`\n${wantShare}`)) errors.push(`[${current}] WhatsApp link should end with ${wantShare} (${new URL(wa).searchParams.get('text')})`);
        if (exp.state.members.length) for (const e of cardErrors('he', exp.state, await evaluate(CARD_JS))) errors.push(`[${current}] ${e}`);
        for (const e of gapTagErrors('he', exp.state, await evaluate(GAPTAGS_JS))) errors.push(`[${current}] ${e}`);
        // #14: one red-line line in the snapshot (also when none is crossed), the same list as the completions card.
        if (exp.state.members.length >= 2) {
          const got = await evaluate(REDLINES_JS);
          const want = redLinesText('he', exp.state.members);
          if (got !== want) errors.push(`[${current}] red-line line should be "${want}", got "${got}"`);
          if (RESULTS && name === 'results-coalition' && !got.startsWith('🚩 2 קווים אדומים נחצו')) errors.push(`[${current}] expected 2 red lines crossed, got "${got}"`);
          if (name === 'results-opposition' && got !== S.results.noRedLinesCrossed) errors.push(`[${current}] expected no red line crossed, got "${got}"`);
          // #31: grouped by topic (the coalition bloc: Haredi parties' draft red lines), and a box with a small radius, not a pill.
          if (RESULTS && name === 'results-coalition' && got !== `🚩 ${S.results.redLinesCrossed(2, 'גיוס: יהדות התורה, ש״ס')}`) errors.push(`[${current}] red lines should be grouped by topic, got "${got}"`);
          const radius = await evaluate("(() => { const t = document.querySelector('#results .overall .redlines-line .tag'); return t ? parseFloat(getComputedStyle(t).borderTopLeftRadius) : null; })()");
          if (radius !== null && radius > 8) errors.push(`[${current}] the red-line line is a pill (radius ${radius}px), want a box with a small radius`);
          const card = await evaluate(`(() => { const c = document.querySelector('#results .completions'); if (!c) return null;
            const t = [...c.querySelectorAll('.tag-red')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).find((x) => x.includes('כבר חוצה')); return t ? t.slice(t.indexOf(': ') + 2) : ''; })()`);
          const list = got.startsWith('🚩') ? got.slice(got.indexOf(': ') + 2) : '';
          if (card !== null && card !== list) errors.push(`[${current}] red-line line and completions card disagree ("${list}" vs "${card}")`);
        }
        // #1: the supporters' and abstainers' head-on clashes, the same N and words as the snapshot pointer; nothing without them.
        if (wa) {
          const text = new URL(wa).searchParams.get('text');
          const want = shareTextFor('he', exp.state);
          if (!text.startsWith(`${want}\n`)) errors.push(`[${current}] share text should be "${want}", got "${text}"`);
        }
      }
      if (expectView === 'method') {
        const secs = await evaluate(`(() => { const p = document.querySelector('#privacy'), a = document.querySelector('#accessibility'); const f = [...document.querySelectorAll('#footer a')].map((x) => x.getAttribute('href')); return [p?.innerText.includes('GoatCounter') && p.innerText.includes(${JSON.stringify(CONTACT_EMAIL)}), a?.innerText.includes('5568') && a.innerText.includes('9.11.2026') && a.innerText.includes('ליעוז עקירב'), f.includes('#privacy'), f.includes('#accessibility')].join(','); })()`);
        if (secs !== 'true,true,true,true') errors.push(`[${current}] privacy/accessibility sections or footer links missing (${secs})`);
        for (const e of downloadErrors('he', await evaluate(DOWNLOAD_JS))) errors.push(`[${current}] download: ${e}`);
        for (const e of powerErrors('he', await evaluate(POWER_JS))) errors.push(`[${current}] power: ${e}`);
        await waitFor(() => evaluate("document.querySelectorAll('#changes-list li').length > 0")).catch(() => {});
        for (const e of changesErrors('he', await evaluate(CHANGES_JS))) errors.push(`[${current}] changes: ${e}`);
        for (const e of updatedErrors('he', await evaluate(UPDATED_JS))) errors.push(`[${current}] updated date: ${e}`);
      }
      if (expectView === 'method' && RESULTS) {
        const joint = await evaluate("(() => { const h = [...document.querySelectorAll('#method h3')].find((x) => x.textContent.includes('רשימות משותפות')); const src = h?.nextElementSibling; const ul = src?.nextElementSibling; return src?.classList.contains('seat-src') && /5 להציונות הדתית ו-1 לזהות/.test(ul?.innerText ?? '') ? 'ok' : 'missing'; })()");
        if (joint !== 'ok') errors.push(`[${current}] joint-list seat split must follow the results source line`);
      }
      if (expectView === 'method' && !RESULTS && !SEATS_HIDDEN) {
        const joint = await evaluate("(() => { const h = [...document.querySelectorAll('#method h3')].find((x) => x.textContent.includes('רשימות משותפות')); const ul = h?.nextElementSibling; const p = ul?.nextElementSibling; return ul && /כ-7/.test(ul.innerText) && p?.classList.contains('poll-legal') ? p.innerText : 'missing'; })()");
        if (joint.replace(/\s+/g, ' ').trim() !== legal) errors.push(`[${current}] joint-list seat numbers lack the legal sentence right after them (${joint})`);
      }
      await shoot(z, `${name}-${z.tag}.png`);
    }
    log(`  ✓ ${z.width}px: ${cases.length} views`);
  }

  // Legal sentence vs seat numbers: whenever seat totals are visible, the full sentence must
  // be visible too, except for parts already scrolled past the top (reading down, the sentence always comes first).
  // Checked on first load and at every 40px of scroll, on a regular and a short phone.
  if (!SEATS_HIDDEN && sec('legal')) {
    const legalCases = cases.filter(([n, suffix, v]) => members_in_url(suffix) && n !== 'results-single' && (v === 'build' || v === 'results'));
    for (const z of [{ ...SIZES[0] }, { tag: 's', width: 375, height: 667, mobile: true, dpr: 2 }]) {
      await setSize(z);
      for (const [name, suffix] of legalCases) {
        step(`legal-${name}@${z.width}x${z.height}`);
        await go(baseUrl + suffix);
        await waitFor(() => evaluate("document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
        await settle(400);
        const first = await evaluate(LEGAL_CHECK);
        if (first) { errors.push(`[${current}] first load: seat numbers visible without the full legal sentence (${first})`); await shoot(z, `legal-fail-${name}-${z.tag}.png`, false, true); }
        // The seats card's rows are checked too while scrolling: open its details first.
        await evaluate("document.querySelectorAll('details.dep').forEach((d) => { d.open = true; }); true");
        const scrolled = await evaluate(`(() => { const out = []; const max = document.documentElement.scrollHeight - innerHeight;
          for (let y = 0; y <= max; y += 40) { window.scrollTo(0, y); const r = ${LEGAL_CHECK}; if (r) out.push(y + ': ' + r); }
          window.scrollTo(0, 0); return out.slice(0, 3).join(' | '); })()`);
        if (scrolled) errors.push(`[${current}] while scrolling: seat numbers visible without the full legal sentence at ${scrolled}`);
        if (await evaluate('(document.documentElement.scrollWidth > window.innerWidth + 1 || window.innerWidth > screen.width)')) errors.push(`[${current}] horizontal page overflow`);
      }
    }
    log(`  ✓ legal sentence vs seat numbers: ${legalCases.length} views × 390×844, 375×667`);
  }

  // The narrowest supported phone (360px): the outside-party markers wrap inside the page, in both languages.
  if (sec('narrow')) {
    const z = { tag: 'n', width: 360, height: 740, mobile: true, dpr: 2 };
    await setSize(z);
    const narrow = ['results-roles', 'results-scenario-arab', 'results-pair'].map((n) => cases.find((c) => c[0] === n));
    for (const [name, suffix] of narrow) {
      for (const l of ['he', 'en']) {
        step(`narrow-${name}-${l}@360`);
        await go(baseUrl + suffix + (l === 'en' ? '&l=en' : '')); // these suffixes all carry a fragment query
        await waitFor(() => evaluate("document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
        await settle(250);
        const bad = await evaluate(`(() => { const out = []; if ((document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width)) out.push('horizontal page overflow');
          for (const e of document.querySelectorAll('.outside')) { const r = e.getBoundingClientRect(); if (r.width && (r.left < -1 || r.right > innerWidth + 1)) out.push('marker outside the page: ' + e.innerText); }
          return out.join(' | '); })()`);
        if (bad) errors.push(`[${current}] ${bad}`);
        await shoot(z, `${name}-n${l === 'en' ? '-en' : ''}.png`);
      }
    }
    log(`  ✓ 360px: ${narrow.length} views × he, en (outside-party markers inside the page)`);
    // Touch targets and small text (#43): the hit height (where a tap at the target's center column lands on it, so a
    // larger ::after hit area counts and an overlapping neighbour does not) of the source and correction links, the
    // matrix cells, the share button, the language toggle and the footer links is at least 44px, and the overview tile
    // labels are at least 12px, at 360 and 412px in both languages.
    let hitRuns = 0;
    for (const w of [360, 412]) {
      for (const l of ['he', 'en']) {
        step(`hit-${l}@${w}`);
        const zh = { width: w, height: 800, mobile: true, dpr: 3 };
        await setSize(zh);
        await go(`${baseUrl}#results?m=likud,yashar,together,otzma-yehudit,shas,utj${l === 'en' ? '&l=en' : ''}`);
        await waitFor(() => evaluate("document.querySelector('#matrix .cell') !== null && document.querySelector('#footer')?.children.length > 0"));
        await settle(200);
        const small = [];
        const check = async (what, sel, max = 4) => {
          const got = await evaluate(HIT_JS(sel, max));
          if (!got.length) small.push(`${what}: none found`);
          for (const [t, h] of got) if (h < 44) small.push(`${what} "${t}" ${h}px`);
        };
        await check('matrix cell', '#matrix .cell', 3);
        await check('share button', '#results-bar [data-act="share"]', 1);
        await check('language toggle', '.lang-btn', 1);
        await check('footer link', '#footer .f-links a', 3);
        const label = await evaluate("Math.min(...[...document.querySelectorAll('#results .seg-label')].map((e) => parseFloat(getComputedStyle(e).fontSize)))");
        if (!(label >= 12)) small.push(`overview tile labels ${label}px (want 12px or more)`);
        await evaluate("document.querySelector('#matrix .cell[data-party=\"likud\"]').click()");
        await waitFor(() => evaluate("document.querySelector('#sheet').open && document.querySelector('#sheet .source a') !== null"));
        await check('source link', '#sheet .source a');
        await check('correction link', '#sheet .correction a', 1);
        await evaluate("document.querySelector('#sheet .sheet-close').click()");
        await waitFor(() => evaluate('!document.querySelector(\'#sheet\').open && !history.state?.sheet'), 3000).catch(() => {});
        // The recommendations (results mode) open from the build view's seats box.
        if (RESULTS) {
          await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
          await waitFor(() => evaluate("document.querySelector('[data-act=\"recs\"]') !== null"));
          await evaluate("document.querySelector('[data-act=\"recs\"]').click()");
          await waitFor(() => evaluate("document.querySelector('#sheet .recs-table td a') !== null"));
          await check('recommendation date', '#sheet .recs-table td a', 4);
          await evaluate("document.querySelector('#sheet .sheet-close').click()");
        }
        if (small.length) errors.push(`[${current}] targets under 44px or text under 12px: ${small.join(' | ')}`);
        hitRuns++;
      }
    }
    await setSize(SIZES[0]);
    log(`  ✓ touch targets (#43): ${hitRuns} runs (360/412 × he/en): sources, correction, cells, share, toggle, footer links ≥ 44px; tile labels ≥ 12px`);
  }

  // The served headers are netlify.toml's, every one of them (Netlify drops the space after a comma). Netlify's "Powered by
  // Netlify" badge is off (a project setting in the dashboard, #26): if it is ever turned back on, its injected script
  // would need CSP exceptions we removed, so fail loudly.
  if (base && sec('headers')) {
    step('headers');
    const res = await fetch(baseUrl);
    const norm = (v) => v?.replace(/,\s+/g, ',');
    for (const [k, v] of Object.entries(siteHeaders())) {
      const served = res.headers.get(k);
      if (norm(served) !== norm(v)) errors.push(`[headers] the served ${k} differs from netlify.toml:\n    served: ${served}\n    toml:   ${v}`);
    }
    if (/\/\.netlify\/scripts\/hud|data-nf-variant/.test(await res.text())) errors.push('[headers] Netlify injects its badge script again: turn the badge off in Project configuration > General > Powered by Netlify badge');
    // Every file revalidates (#45): netlify.toml sets no Cache-Control, so Netlify's default (max-age=0, must-revalidate,
    // with an ETag) applies, and a deploy never mixes old and new files. robots.txt is plain text.
    for (const path of ['', 'js/app.js', 'data/positions.json']) {
      const cc = (await fetch(new URL(path, baseUrl))).headers.get('cache-control') ?? '';
      if (!/max-age=0\b/.test(cc) || !/must-revalidate/.test(cc)) errors.push(`[headers] /${path} should revalidate on every load, got Cache-Control "${cc}"`);
    }
    const robots = await fetch(new URL('robots.txt', baseUrl));
    if (!robots.ok || !(robots.headers.get('content-type') ?? '').startsWith('text/plain') || !/^User-agent: \*$/m.test(await robots.text())) errors.push(`[headers] /robots.txt should be plain text with "User-agent: *" (HTTP ${robots.status}, ${robots.headers.get('content-type')})`);
    log(`  ✓ served headers match netlify.toml (${Object.keys(siteHeaders()).length}); no injected badge script; every file revalidates; robots.txt`);
  }
  // The deploy serves exactly site/: every file, byte for byte (so the tested draft is what goes live).
  if (base && sec('files')) {
    step('files');
    const dir = join(ROOT, 'site');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => !f.split(/[\\/]/).some((x) => x.startsWith('.')) && statSync(join(dir, f)).isFile());
    // Netlify adds a hosting comment to HTML at its edge (seen 8.11.2026; not a script, so the CSP is unaffected). That
    // exact comment is left out of the comparison and reported; anything else that differs fails.
    const NETLIFY_COMMENT = /<!-- This site is hosted on Netlify\.[^]*?-->\n?/;
    const differ = [];
    const commented = [];
    await Promise.all(files.map(async (f) => {
      const r = await fetch(new URL(f.split(/[\\/]/).map(encodeURIComponent).join('/'), baseUrl));
      let got = Buffer.from(await r.arrayBuffer());
      if (f.endsWith('.html') && NETLIFY_COMMENT.test(got.toString('utf8'))) { commented.push(f); got = Buffer.from(got.toString('utf8').replace(NETLIFY_COMMENT, '')); }
      if (!r.ok || !got.equals(readFileSync(join(dir, f)))) differ.push(`${f} (HTTP ${r.status}, ${got.length} bytes served, ${statSync(join(dir, f)).size} in site/)`);
    }));
    if (differ.length) errors.push(`[files] the deploy differs from site/: ${differ.sort().join(', ')}`);
    log(`  ✓ ${files.length} files served exactly as in site/${commented.length ? ` (Netlify's hosting comment left out of ${commented.join(', ')})` : ''}`);
  }

  // Interactions at phone width: pick a preset on the build view, open the poll note, go to results, open a cell, come back.
  const z = SIZES[0];
  if (sec('interaction')) {
    await setSize(z);
    // #H2: the base party's star says what it means in the header, and goes away with it ("צבע לפי: הכל").
    for (const l of ['he', 'en']) {
      step(`interaction-base-tag-${l}`);
      const T = l === 'he' ? S : EN;
      await go(`${baseUrl}#results?b=together&m=likud,yashar,otzma-yehudit${l === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.querySelector('#results-coalition .coalition-line') !== null && document.querySelector('[data-act=\"colorby\"]') !== null"));
      const header = () => text('#results-coalition .coalition-line');
      const tag = T.results.baseTag(posCtx[l].byId.get('together').name);
      const before = await header();
      if (!before.includes(tag)) errors.push(`[${current}] the header should name the base as "${tag}" (${before})`);
      await evaluate("document.querySelector('[data-act=\"colorby\"][data-id=\"\"]').click()");
      await settle(250);
      const after = await header();
      if (after.includes('★') || after.includes(tag.slice(2))) errors.push(`[${current}] with no base, the header should have no star or base tag (${after})`);
    }
    // #H3: in every party sheet the positions start within the first screen (390×844), in both languages. Lists in the
    // Knesset open from the matrix, lists under the threshold from their section on the build view.
    let worstTop = [0, ''];
    for (const l of ['he', 'en']) {
      step(`interaction-sheet-first-screen-${l}`);
      const sheetTop = async (pid) => {
        await settle(250);
        const got = await evaluate("(() => { const c = document.querySelector('#sheet .profile .card'); const vh = window.visualViewport?.height ?? innerHeight; return c ? [Math.round(c.getBoundingClientRect().top), Math.round(vh)] : null; })()");
        if (got && got[0] > worstTop[0]) worstTop = [got[0], `${pid} (${l})`];
        if (!got || got[0] > got[1] - 48) { errors.push(`[${current}] ${pid}: the positions start at ${got?.[0]}px, below the first screen (${got?.[1]}px)`); await shoot(z, `sheet-first-screen-fail-${pid}-${l}.png`, false, true); }
        await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
      };
      await go(`${baseUrl}#results?m=${passedIds.join(',')}${l === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate(`document.querySelectorAll('.party-btn').length === ${passedIds.length}`));
      for (const pid of passedIds) {
        await evaluate(`document.querySelector('.party-btn[data-id="${pid}"]').click()`);
        await sheetTop(pid);
      }
      if (RESULTS) for (const pid of ctx.parties.filter((x) => !ctx.passed(x.id)).map((x) => x.id)) {
        await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
        await waitFor(() => evaluate(`document.querySelector('details.below [data-id="${pid}"]') !== null`));
        await evaluate(`document.querySelector('details.below').open = true; document.querySelector('details.below [data-id="${pid}"]').click()`);
        await sheetTop(pid);
      }
    }
    log(`  ✓ party sheets: the positions start within the first screen at 390×844 (lowest: ${worstTop[0]}px, ${worstTop[1]})`);
    step('interaction@390');
    await go(baseUrl + HOME);
    await ready();
    if (RESULTS) {
      // Media scenarios replace the bloc presets: up to 4, named by composition, sorted alphabetically, each with a
      // dated, linked source; tapping one fills members, supporters and abstainers.
      const { scenarios } = loadData();
      const closedAtFirst = await evaluate("document.querySelector('#presets details')?.open === false");
      await evaluate("document.querySelector('#presets details').open = true");
      const scen = await evaluate(`(() => { const sec = document.querySelector('#presets'); return { title: sec.querySelector('summary')?.innerText.trim(), open: ${!closedAtFirst},
        old: sec.querySelectorAll('[data-act="preset"]').length, items: [...sec.querySelectorAll('.scenario')].map((li) => ({
          id: li.querySelector('[data-act="scenario"]').dataset.id, label: li.querySelector('[data-act="scenario"]').innerText.trim(),
          links: [...li.querySelectorAll('.scen-src a')].map((a) => a.href), src: li.querySelector('.scen-src').innerText })) }; })()`);
      // #26: the scenarios sit in the builder section, collapsed, behind "או התחילו מתרחיש שעלה בתקשורת (n) · נכון ל-…".
      if (scen.title !== S.presets.scenariosStart(scenarios.scenarios.length, S.presets.shortDate(scenarios.asOf))) errors.push(`[interaction] scenarios summary wrong (${scen.title})`);
      if (scen.open) errors.push('[interaction] the scenarios disclosure should start collapsed');
      if (scen.old) errors.push('[interaction] bloc presets still shown in results mode');
      if (scen.items.length !== scenarios.scenarios.length || scen.items.length > 4) errors.push(`[interaction] expected ${scenarios.scenarios.length} scenarios, got ${scen.items.length}`);
      const labels = scen.items.map((x) => x.label);
      if (labels.join('|') !== [...labels].sort((a, b) => a.localeCompare(b, 'he')).join('|')) errors.push('[interaction] scenarios are not sorted alphabetically');
      if (labels.some((l) => /אחדות|ימין|שמאל|שינוי|ממשלת/.test(l))) errors.push(`[interaction] scenario names must be compositions only (${labels.join(' | ')})`);
      for (const it of scen.items) {
        const sc = scenarios.scenarios.find((x) => x.id === it.id);
        if (it.links.join() !== sc.sources.map((x) => x.url).join() && it.links.join() !== sc.sources.map((x) => new URL(x.url).href).join()) errors.push(`[interaction] scenario ${it.id} source links wrong`);
        if (!/\d{1,2}\.\d{1,2}/.test(it.src)) errors.push(`[interaction] scenario ${it.id} source line lacks a date`);
      }
      // One source-line format: "מקור: <outlet>, <d.m>" / "מקורות: <a> · <b>", a person's statement as "<person> ב<outlet>".
      for (const it of scen.items) {
        const sc = scenarios.scenarios.find((x) => x.id === it.id);
        const want = wantSourceLine(S, sc, posCtx.he);
        if (it.src.replace(/\s+/g, ' ').trim() !== want) errors.push(`[interaction] scenario ${it.id} source line "${it.src}" should read "${want}"`);
      }
      await evaluate("(() => { const d = document.querySelector('#presets details'); d.open = true; d.scrollIntoView(); })()");
      await settle(150);
      await shoot(z, 'interaction-scenarios-m.png', false);
      if (await evaluate("document.querySelector('#presets .scen-note') !== null")) errors.push('[interaction] scenario notes must not be rendered (they live in decisions.md)');
      const b = scenarios.scenarios.find((x) => x.supporters.length && x.abstainers.length) ?? scenarios.scenarios[0];
      await evaluate(`document.querySelector('[data-act="scenario"][data-id="${b.id}"]').click()`);
      await settle(300);
      const q = new URLSearchParams(await frag());
      const ids = (k) => (q.get(k) ?? '').split(',').filter(Boolean).sort().join(',');
      if (ids('m') !== [...b.members].sort().join(',') || ids('o') !== [...b.supporters].sort().join(',') || ids('a') !== [...b.abstainers].sort().join(',')) errors.push(`[interaction] scenario tap did not set its roles (${q})`);
    } else {
      const pre = await evaluate("JSON.stringify([document.querySelector('#presets summary')?.innerText.trim(), document.querySelector('#presets details')?.open])");
      if (pre !== JSON.stringify([S.presets.presetsStart, false])) errors.push(`[interaction] presets disclosure: expected "${S.presets.presetsStart}", collapsed; got ${pre}`);
      await evaluate("document.querySelector('#presets details').open = true; document.querySelector('[data-act=\"preset\"][data-id=\"unity\"]').click()");
    }
    await settle(300);
    await shoot(z, 'interaction-build-unity-m.png', false);
    if (!RESULTS && !SEATS_HIDDEN) {
      await evaluate("document.querySelector('#builder [data-act=\"poll-info\"]').click()");
      await settle(300);
      const info = await evaluate("document.querySelector('#sheet').innerText.replace(/\\s+/g, ' ')");
      if (!info.includes(legal)) errors.push('[interaction] poll-info sheet lacks the legal sentence');
      await shoot(z, 'interaction-poll-info-m.png', false);
    }
    await evaluate("document.querySelector('#sheet').close(); document.querySelector('#bar a.btn').click()");
    await settle(400);
    const afterClick = await evaluate('document.body.dataset.view');
    if (afterClick !== 'results') errors.push(`[interaction] "לתוצאות" did not open results (view "${afterClick}")`);
    await evaluate("document.querySelector('.cell')?.click()");
    await settle(300);
    await shoot(z, 'interaction-cell-sheet-m.png', false);
    const dialogName = await evaluate("(() => { const d = document.querySelector('#sheet'); const t = document.getElementById(d.getAttribute('aria-labelledby') || ''); return t && d.contains(t) ? t.textContent.trim() : ''; })()");
    if (!dialogName) errors.push('[interaction] sheet dialog has no accessible name (aria-labelledby)');
    // The cell sheet offers a corrections mailto with a prefilled subject and the page URL in the body.
    const mailto = await evaluate("document.querySelector('#sheet a[href^=\"mailto:\"]')?.getAttribute('href') || ''");
    const mq = mailto ? new URL(mailto).searchParams : null;
    if (!mq || !/^תיקון: .+ · .+/.test(mq.get('subject') ?? '') || !(mq.get('body') ?? '').includes('http')) errors.push(`[interaction] cell sheet is missing a valid corrections mailto (${mailto})`);
    if (!mailto.startsWith(`mailto:${CONTACT_EMAIL}?`)) errors.push(`[interaction] corrections mailto must go to ${CONTACT_EMAIL}`);
    await evaluate("document.querySelector('#sheet').close(); document.querySelector('#results-bar .back').click()");
    await settle(300);
    const backView = await evaluate('document.body.dataset.view');
    if (backView !== 'build') errors.push(`[interaction] "← עריכה" did not return to build (view "${backView}")`);
    // A position with a verified archive snapshot shows the "עותק בארכיון" link in its cell sheet.
    const withArchive = JSON.parse(readFileSync(join(ROOT, 'site', 'data', 'positions.json'), 'utf8')).find((p) => p.archiveUrl);
    if (withArchive) {
      await go(`${baseUrl}#results?m=${withArchive.partyId},together`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
      await evaluate(`document.querySelector('.cell[data-party="${withArchive.partyId}"][data-topic="${withArchive.topicId}"]').click()`);
      await settle(300);
      const href = await evaluate("[...document.querySelectorAll('#sheet a')].find((a) => a.textContent.includes('עותק בארכיון'))?.href || ''");
      if (!/^https:\/\/web\.archive\.org\/web\/\d{14}\//.test(href)) errors.push(`[interaction] cell sheet for ${withArchive.partyId}/${withArchive.topicId} lacks its archive link (${href})`);
      await shoot(z, 'interaction-archive-link-m.png', false);
    }
    // Picker: tap a row to toggle, outside toggle, three-party build screenshot.
    await go(baseUrl + HOME);
    await ready();
    for (const id of ['likud', 'shas', 'otzma-yehudit']) await evaluate(`document.querySelector('[data-act="toggle"][data-id="${id}"]').click()`);
    await settle(300);
    const sel = await evaluate("[...document.querySelectorAll('#builder .prow-main[aria-checked=\"true\"]')].length");
    if (sel !== 3) errors.push(`[interaction] tapping rows should select 3 parties, got ${sel}`);
    // The ✓/✕/? pills (#10): what one tap adds. In polls mode הציונות הדתית brings זהות, so the pills count both.
    {
      const rz = 'religious-zionism';
      const add = RESULTS ? [rz] : [rz, posCtx.he.linkedOf(rz)];
      const im = addImpact(posCtx.he, add, ['likud', 'shas', 'otzma-yehudit']);
      const want = `✓${im.agree}✕${im.clash}?${im.unknown}`;
      const got = await evaluate(`document.querySelector('[data-act="toggle"][data-id="${rz}"] .pills')?.textContent ?? ''`);
      if (got !== want) errors.push(`[interaction] ${rz} pills should count ${add.join(' + ')}: want ${want}, got ${got}`);
    }
    // The live region (#7): toggling a party off says it was removed, toggling it back on gives the added line.
    {
      const nm = posCtx.he.byId.get('otzma-yehudit').name;
      const liveAfter = async () => { await evaluate(`document.querySelector('[data-act="toggle"][data-id="otzma-yehudit"]').click()`); await settle(200); return evaluate("document.querySelector('#live').textContent"); };
      const off = await liveAfter();
      if (!off.startsWith(`${nm} הוסרה. `)) errors.push(`[interaction] toggling ${nm} off should announce its removal, got "${off}"`);
      const on = await liveAfter();
      if (!on.startsWith(`${nm}: `) || on.includes('הוסרה')) errors.push(`[interaction] toggling ${nm} back on should announce the added line, got "${on}"`);
    }
    await evaluate("document.querySelector('[data-act=\"role\"][data-id=\"shas\"][data-role=\"supporter\"]').click()");
    await settle(200);
    if (!/o=shas/.test(await frag())) errors.push(`[interaction] supporter role did not set o= (${await frag()})`);
    await evaluate("(() => { const b = document.querySelector('[data-act=\"role\"][data-id=\"shas\"][data-role=\"abstainer\"]'); b.focus(); b.click(); })()");
    await settle(200);
    const absUrl = await frag();
    if (!/a=shas/.test(absUrl) || /o=shas/.test(absUrl)) errors.push(`[interaction] abstainer role did not move shas to a= (${absUrl})`);
    if ((await evaluate("document.activeElement?.dataset.key")) !== 'role-shas-abstainer') errors.push('[interaction] focus lost after choosing a role');
    await evaluate("document.querySelector('[data-act=\"role\"][data-id=\"shas\"][data-role=\"member\"]').click()");
    await settle(200);
    // Radio groups (#11): one Tab stop per group (the checked radio), and the arrow keys choose. RTL: ← is next.
    const RADIO_KEYS = { ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 };
    const press = async (k) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: RADIO_KEYS[k] }); await settle(200); };
    if (!(await evaluate(ONE_STOP))) errors.push('[interaction] each role group should have one Tab stop, its checked radio');
    await evaluate("document.querySelector('[data-key=\"role-shas-member\"]').focus()");
    for (const [k, role, q] of /** @type {[string, string, RegExp][]} */ ([['ArrowLeft', 'supporter', /o=shas/], ['End', 'abstainer', /a=shas/], ['Home', 'member', /m=[^&]*shas/], ['ArrowRight', 'abstainer', /a=shas/]])) {
      await press(k);
      const [f, focus] = [await frag(), await evaluate('document.activeElement?.dataset.key')];
      if (!q.test(f) || focus !== `role-shas-${role}`) errors.push(`[interaction] ${k} in shas's role group should choose ${role} and keep focus on it (${f}, focus ${focus})`);
    }
    await press('Home');
    if (await evaluate("document.querySelectorAll('#view-build h1').length") !== 1) errors.push('[interaction] the build view should have one h1');
    const by = await evaluate("[...document.querySelectorAll('#footer .f-by bdi')].map((b) => b.textContent).join('|')");
    if (by !== 'Lioz Akirav') errors.push(`[interaction] the footer's Latin name should be in a <bdi>, got "${by}"`);
    // Unselecting a row clears its role (back to opponent).
    await evaluate("document.querySelector('[data-act=\"role\"][data-id=\"shas\"][data-role=\"supporter\"]').click(); document.querySelector('[data-act=\"toggle\"][data-id=\"shas\"]').click()");
    await settle(200);
    if (/shas/.test(await frag())) errors.push('[interaction] unselecting a supporter did not clear its role');
    await evaluate("document.querySelector('[data-act=\"toggle\"][data-id=\"shas\"]').click()");
    await settle(200);
    await evaluate('window.scrollTo(0, document.querySelector("#builder .seats-box").getBoundingClientRect().top + scrollY - 10)');
    await settle(200);
    await shoot(z, 'interaction-build-3-selected-m.png', false);
    // Results: base control, expanding gap card, pair view from an expanded pair.
    await evaluate("document.querySelector('#bar a.btn').click()");
    await settle(400);
    if ((await evaluate('document.body.dataset.view')) !== 'results') errors.push('[interaction] "לתוצאות" from the picker did not open results');
    await go(`${baseUrl}#results?m=likud,democrats,yashar,shas`);
    await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.colorby').length > 0"));
    const baseBtns = await evaluate("document.querySelectorAll('.colorby [role=\"radio\"]').length");
    if (baseBtns !== 5) errors.push(`[interaction] base control should list הכל + 4 parties, got ${baseBtns}`);
    await evaluate("document.querySelector('.colorby [data-id=\"shas\"]').click()");
    await settle(300);
    const bq = await frag();
    if (!/b=shas/.test(bq)) errors.push(`[interaction] base control did not set b= (${bq})`);
    // The results view's h1 (#11), for screen readers; and "צבע לפי" by keyboard: Home is הכל, ← (RTL) the next party.
    const h1 = await evaluate("[...document.querySelectorAll('#view-results h1')].map((h) => h.textContent).join('|')");
    if (h1 !== S.results.viewTitle) errors.push(`[interaction] the results view should have one h1 "${S.results.viewTitle}", got "${h1}"`);
    if (!(await evaluate(ONE_STOP))) errors.push('[interaction] "צבע לפי" should have one Tab stop, its checked radio');
    await evaluate("document.querySelector('[data-key=\"colorby-shas\"]').focus()");
    await press('Home');
    const allQ = await frag();
    if (/b=/.test(allQ) || (await evaluate('document.activeElement?.dataset.key')) !== 'colorby-all') errors.push(`[interaction] Home in "צבע לפי" should choose הכל (${allQ})`);
    const second = await evaluate("document.querySelectorAll('.colorby [role=\"radio\"]')[1].dataset.id");
    await press('ArrowLeft');
    if (!new RegExp(`b=${second}`).test(await frag()) || (await evaluate('document.activeElement?.dataset.key')) !== `colorby-${second}`) errors.push(`[interaction] ← in "צבע לפי" should choose ${second} (${await frag()})`);
    await evaluate("document.querySelector('.colorby [data-id=\"shas\"]').click()");
    await settle(300);
    const starLine = await evaluate("document.querySelector('#results-coalition').innerText.includes('★')");
    if (!starLine) errors.push('[interaction] coalition line should mark the base with ★');
    const sealed = await evaluate("document.querySelector('.gap-head') ? 'yes' : ''");
    if (!sealed) errors.push('[interaction] results have no gap cards for this coalition');
    else {
      // aria-controls only while the list it names exists (#11).
      if (await evaluate("document.querySelector('.gap-head').hasAttribute('aria-controls')")) errors.push('[interaction] a closed gap card must not point aria-controls at a list that does not exist');
      await evaluate("document.querySelector('.gap-head').click()");
      await settle(300);
      const open = await evaluate("document.querySelector('.gap-head').getAttribute('aria-expanded') === 'true' && document.querySelectorAll('.pair-list .pair-btn').length > 0");
      if (!open) errors.push('[interaction] gap card did not expand to list its pairs');
      if (!(await evaluate("document.getElementById(document.querySelector('.gap-head').getAttribute('aria-controls'))?.matches('.pair-list') === true"))) errors.push('[interaction] an open gap card should point aria-controls at its list');
      const tagOk = await evaluate("/(זוג אחד|\\d+ זוגות) ב(סתירה חזיתית|פער מהותי|פער קל|הסכמה)$/.test(document.querySelector('.gap-head .lv').textContent.trim()) && !document.body.innerText.includes('ועוד')");
      if (!tagOk) errors.push('[interaction] gap card tag must carry the pair count and no "ועוד N זוגות" line');
      await evaluate('window.scrollTo(0, document.querySelector(".gap").getBoundingClientRect().top + scrollY - 120)');
      await settle(200);
      await shoot(z, 'interaction-results-base-gap-expanded-m.png', false);
      await evaluate("document.querySelector('.pair-list .pair-btn').click()");
      await settle(300);
      const pairOpen = await evaluate("document.querySelector('#sheet').open && document.querySelector('#sheet .pair') !== null");
      if (!pairOpen) errors.push('[interaction] tapping a pair did not open the pair view');
      await evaluate("document.querySelector('#sheet').close()");
    }
    // Party sheets: the joint-list seat note carries the source line; with seats hidden, no poll-derived text at all.
    // In results mode a list under the threshold is opened from its section on the build view.
    for (const pid of ['religious-zionism', 'zehut', 'kalkalit']) {
      if (ctx.passed(pid)) {
        await go(`${baseUrl}#results?m=likud,${pid}`);
        await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.party-btn').length > 0"));
        await evaluate(`document.querySelector('.party-btn[data-id="${pid}"]').click()`);
      } else {
        await go(`${baseUrl}#build?m=likud,${pid}`);
        await ready();
        if (await evaluate(`location.href.includes('${pid}') || document.querySelector('[data-act="toggle"][data-id="${pid}"]') !== null`)) errors.push(`[interaction] ${pid} is under the threshold but still selectable or kept in the URL`);
        await evaluate(`document.querySelector('details.below').open = true; document.querySelector('details.below [data-id="${pid}"]').click()`);
      }
      await settle(300);
      const text = await evaluate("document.querySelector('#sheet').innerText.replace(/\\s+/g, ' ')");
      if (RESULTS) {
        // #H3 (authorized change): the sheet's first line after the name is the main line, which starts with the seats (or
        // the threshold) and its own source link to the CEC results, visible on open, before any other seat figure.
        const main = await evaluate(`(() => { const s = document.querySelector('#sheet'); const inner = s.querySelector('.sheet-inner'); const m = inner.querySelector('.party-main');
          const a = m?.querySelector('a'); const r = a?.getBoundingClientRect(); const vh = window.visualViewport?.height ?? innerHeight;
          return m && { second: inner.children[1] === m, text: m.textContent.replace(/\\s+/g, ' ').trim(), href: a.getAttribute('href'), visible: Boolean(r && r.height && r.top >= 0 && r.bottom <= vh),
            firstFig: [...inner.querySelectorAll('.seat-fig, .axis-seats')][0] === m }; })()`);
        const head = `${ctx.passed(pid) ? S.elected.partySeats(ctx.seatsOf(pid), ctx.listOf(pid).parties.length > 1) : S.elected.partyBelow} (${S.elected.srcLabel}: ${S.elected.srcName})`;
        if (!main || !main.second || !main.text.startsWith(head) || main.href !== meta.resultsSourceUrl || !main.visible || !main.firstFig) errors.push(`[interaction] ${pid} party sheet: the main line should start "${head}" with a visible link to ${meta.resultsSourceUrl}, right under the name (${JSON.stringify(main)})`);
        if (!ctx.passed(pid) && !text.includes('לא עברה את אחוז החסימה')) errors.push(`[interaction] ${pid} party sheet should say it did not pass the threshold`);
        if (!topics.every((t) => text.includes(t.name))) errors.push(`[interaction] ${pid} party sheet should list its positions on all topics`);
      } else if (SEATS_HIDDEN) {
        const hit = text.match(POLL_TEXT);
        if (hit) errors.push(`[interaction] ${pid} party sheet shows poll-derived text with seats hidden: "${hit[0]}"`);
      } else if (/\(7\)/.test(text) && !text.includes(legal)) errors.push(`[interaction] ${pid} party sheet shows seat figures without the legal sentence`);
      if (pid === 'religious-zionism') await shoot(z, 'interaction-party-sheet-m.png', false);
      await evaluate("document.querySelector('#sheet').close()");
    }
    // Results mode: הציונות הדתית and זהות are chosen independently, each row noting the joint list.
    if (RESULTS) {
      await go(baseUrl + HOME);
      await ready();
      await evaluate("document.querySelector('[data-act=\"toggle\"][data-id=\"religious-zionism\"]').click()");
      await settle(200);
      const m = new URLSearchParams(await frag()).get('m') ?? '';
      if (m !== 'religious-zionism') errors.push(`[interaction] results mode: selecting הציונות הדתית should not add זהות (m=${m})`);
      const notes = await evaluate("['religious-zionism', 'zehut'].map((id) => document.querySelector(`[data-act=\"toggle\"][data-id=\"${id}\"] .prow-sub`)?.innerText || '').join('|')");
      if (!notes.split('|').every((t) => t.includes('רצו ברשימה משותפת (ט)'))) errors.push(`[interaction] joint-list note missing on the ט rows (${notes})`);
      // The snapshot's pointer scrolls to the supporters/abstainers card, with its title below the sticky header. #71: a
      // second coalition whose members alone have 61+ seats starts with the card collapsed, and the pointer opens it.
      for (const qs of ['m=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam,utj', 'm=likud,yashar,together,democrats&o=raam&a=utj']) {
        const wantOpen = SEATS_HIDDEN || !investiture(ctx, parseLocation({ search: '', hash: `#results?${qs}` }, passedIds).state).membersMajority;
        for (const size of SIZES) {
          await setSize(size);
          await go(`${baseUrl}#results?${qs}`);
          await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('[data-act=\"to-periphery\"]') !== null"));
          await settle(200);
          const open0 = await evaluate("document.querySelector('#periphery-card .periphery-details')?.open ?? null");
          if (open0 !== wantOpen) errors.push(`[interaction@${size.width}] ${qs}: the supporters/abstainers card should start ${wantOpen ? 'open' : 'collapsed'} (got ${open0})`);
          await evaluate("document.querySelector('[data-act=\"to-periphery\"]').click()");
          await settle(400);
          const pos = await evaluate("(() => { const t = document.querySelector('#periphery-card h3').getBoundingClientRect(); const bar = document.querySelector('#results-bar').getBoundingClientRect(); return { top: Math.round(t.top), barBottom: Math.round(bar.bottom) }; })()");
          if (pos.top < pos.barBottom || pos.top > pos.barBottom + 60) errors.push(`[interaction@${size.width}] after the pointer jump the card title must sit just below the sticky header (title top ${pos.top}, header bottom ${pos.barBottom})`);
          if (await evaluate('document.activeElement?.closest("#periphery-card") === null')) errors.push(`[interaction@${size.width}] focus did not move to the supporters/abstainers card`);
          if (!(await evaluate("document.querySelector('#periphery-card .periphery-details')?.open === true"))) errors.push(`[interaction@${size.width}] ${qs}: the pointer must open the supporters/abstainers card`);
          if ((await evaluate('document.body.dataset.view')) !== 'results') errors.push(`[interaction@${size.width}] pointer must not change the view`);
          if (size === SIZES[0] && wantOpen) await shoot(size, 'interaction-periphery-jump-m.png', false);
        }
      }
      await setSize(z);
    }
    // "מה חסר לרוב של 61": the coalition bloc is short; each row is minimal, tapping one adds it, undo restores.
    if (!SEATS_HIDDEN) {
      const blocQs = serializeState(ctx, { base: null, ...pr.coalition });
      await go(`${baseUrl}#results${blocQs}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#footer')?.children.length > 0"));
      await settle(300);
      const card = await evaluate(`(() => { const c = document.querySelector('#results .completions'); if (!c) return null;
        return { title: c.querySelector('h3').innerText, note: c.innerText.includes(${JSON.stringify(S.completions.note)}), rows: [...c.querySelectorAll('[data-act="complete"]')].map((b) => b.dataset.ids) }; })()`);
      const wantRows = completions(ctx, pr.coalition.members).list.slice(0, 3).map((x) => x.add.join(','));
      if (!card) errors.push('[interaction] completions card missing for a coalition short of 61');
      else {
        if (card.title !== S.completions.title || !card.note) errors.push(`[interaction] completions card title/note wrong (${card.title})`);
        if (card.rows.join('|') !== wantRows.join('|')) errors.push(`[interaction] completions rows ${card.rows.join('|')} != ${wantRows.join('|')}`);
        await evaluate('window.scrollTo(0, document.querySelector("#results .completions").getBoundingClientRect().top + scrollY - 70)');
        await settle(200);
        await shoot(z, 'interaction-completions-m.png', false);
        const before = await frag();
        await evaluate("document.querySelector('#results [data-act=\"complete\"]').click()");
        await settle(300);
        const after = new URLSearchParams(await frag()).get('m') ?? '';
        if (!wantRows[0].split(',').every((id) => after.split(',').includes(id))) errors.push(`[interaction] tapping a completion did not add it (${after})`);
        if (await evaluate("document.querySelector('#results .completions') !== null")) errors.push('[interaction] completions card should disappear once members reach 61');
        await evaluate("document.querySelector('#results-undo [data-act=\"undo\"]').click()");
        await settle(300);
        if ((await frag()) !== before) errors.push('[interaction] undo after a completion did not restore the coalition');
      }
      // The change bloc (48): fewest lists first, so "+ הליכוד" alone leads; 3 rows (#71), then "הציגו את כל N" shows all.
      // With רע״ם supporting, a completion that adds it is tagged "(כיום תומכת)".
      const change = { members: ['yashar', 'together', 'democrats', 'yisrael-beiteinu'], supporters: ['raam'] };
      const all = completions(ctx, change.members);
      await go(`${baseUrl}#results${serializeState(ctx, { base: null, ...change })}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#footer')?.children.length > 0"));
      await settle(300);
      const rowsOf = () => evaluate("[...document.querySelectorAll('#results .completions [data-act=\"complete\"]')].map((b) => b.dataset.ids + '|' + b.querySelector('.row-title').innerText)");
      const first = await rowsOf();
      if (first.length !== Math.min(3, all.total)) errors.push(`[interaction] completions should show 3 rows before "show all", got ${first.length}`);
      if (RESULTS && !first[0]?.startsWith('likud|')) errors.push(`[interaction] change bloc: "+ הליכוד" should come first (${first[0]})`);
      const toggle = await evaluate("(() => { const t = document.querySelector('#results [data-act=\"completions-all\"]'); return t ? t.innerText + '|' + t.getAttribute('aria-expanded') : ''; })()");
      if (all.total > 3 && toggle !== `${S.completions.showAll(all.total)}|false`) errors.push(`[interaction] completions toggle missing or wrong (${toggle})`);
      if (all.total > 3) {
        await evaluate("document.querySelector('#results [data-act=\"completions-all\"]').click()");
        await settle(300);
        const expanded = await rowsOf();
        if (expanded.length !== all.total) errors.push(`[interaction] "show all" should list ${all.total} completions, got ${expanded.length}`);
        if (expanded.map((r) => r.split('|')[0]).join(';') !== all.list.map((x) => x.add.join(',')).join(';')) errors.push('[interaction] expanded completions are not in the expected order');
        const tagged = expanded.filter((r) => r.split('|')[0].split(',').includes('raam'));
        if (!tagged.length || !tagged.every((r) => r.includes('רע״ם (כיום תומכת)'))) errors.push(`[interaction] completions adding a supporter must tag it "(כיום תומכת)" (${tagged[0]})`);
        if (expanded.some((r) => !r.split('|')[0].split(',').includes('raam') && r.includes('(כיום'))) errors.push('[interaction] only current supporters/abstainers get a "(כיום …)" tag');
        const deltas = await evaluate("[...document.querySelectorAll('#results .completions [data-act=\"complete\"]')].every((b) => /\\((אין חדשים|אחד חדש|\\d+ חדשים)\\)|אין נושא בסתירה חזיתית/.test(b.innerText) && /קווים אדומים נוספים|קו אדום נוסף|אין קווים אדומים נוספים/.test(b.innerText))");
        if (!deltas) errors.push('[interaction] each completion must show new clash topics and new red lines');
        await evaluate('window.scrollTo(0, document.querySelector("#results .completions").getBoundingClientRect().top + scrollY - 70)');
        await settle(200);
        await shoot(z, 'interaction-completions-change-m.png', false);
      }
    }
    // #71: a shorter results page. In both languages at 390 and 1280:
    // - The government landing (results mode): "מה חסר לרוב" shows 3 rows and "הציגו את כל N" (aria-expanded false). A real
    //   tap (CDP input) lists all N in completions() order (aria-expanded true) with no layout shift after the tap. The
    //   supporters/abstainers card is open (the members alone have fewer than 61 seats), with a row per supporter/abstainer.
    // - A coalition whose members alone have 61+: the card starts collapsed, its title on screen, and a real tap on the
    //   summary opens it with its rows, with no layout shift. Seats hidden: open.
    // - The jump row: buttons only (no a[href]), one per rendered target in page order. Each keeps location.hash and
    //   history.length, focuses its target heading, and puts it just below the sticky header (or scrolls to the page's
    //   end when the target is too close to it). No row with fewer than two members.
    {
      const tapCls = async (sel) => {
        const pt = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + Math.min(20, r.width / 2), r.top + r.height / 2]; })()`);
        if (!pt) return null;
        await settle(200);
        await evaluate("window.__cls71 = 0; window.__obs71?.disconnect(); window.__obs71 = new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls71 += e.value; }); window.__obs71.observe({ type: 'layout-shift' }); true");
        for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
        await settle(500);
        return evaluate('window.__cls71');
      };
      const JUMP_TARGETS = [['completions', '#results .completions h3'], ['periphery', '#periphery-card h3'], ['matrix', '#matrix-title']];
      const checkJumps = async (where) => {
        const got = await evaluate(`JSON.stringify({ hrefs: document.querySelectorAll('#results-jump a[href]').length, keys: [...document.querySelectorAll('#results-jump [data-act="jump"]')].map((b) => b.dataset.key) })`).then(JSON.parse);
        const want = (await evaluate(`JSON.stringify(${JSON.stringify(JUMP_TARGETS)}.filter(([, s]) => document.querySelector(s)).map(([k]) => 'jump-' + k))`).then(JSON.parse));
        if (got.hrefs) errors.push(`[${where}] the jump row must hold buttons only, found ${got.hrefs} a[href]`);
        if (got.keys.join() !== want.join()) errors.push(`[${where}] jump row ${got.keys.join()} != ${want.join()}`);
        for (const key of got.keys) {
          const res = await evaluate(`(async () => { window.scrollTo(0, 0); const h0 = location.hash, n0 = history.length; const b = document.querySelector('[data-key="${key}"]'); const target = document.querySelector(b.dataset.target);
            b.click(); await new Promise((r) => setTimeout(r, 400)); const bar = document.querySelector('#results-bar').getBoundingClientRect(); const t = target.getBoundingClientRect();
            return JSON.stringify({ hash: location.hash === h0, hist: history.length === n0, focus: document.activeElement === target, top: Math.round(t.top), bottom: Math.round(t.bottom), vh: innerHeight, bar: Math.round(bar.bottom),
              end: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1, open: target.closest('details')?.open ?? true }); })()`).then(JSON.parse);
          if (!res.hash || !res.hist) errors.push(`[${where}] ${key} changed the fragment (${!res.hash}) or history (${!res.hist})`);
          if (!res.focus) errors.push(`[${where}] ${key} did not focus its target heading`);
          if (!res.open) errors.push(`[${where}] ${key} must open the collapsed card it jumps to`);
          if (res.top < res.bar || (res.top > res.bar + 60 && !res.end)) errors.push(`[${where}] after ${key} the heading must sit just below the sticky header (top ${res.top}, header ${res.bar})`);
          // At the page's end the heading can sit lower, but it must still be fully on screen, below the header.
          if (res.end && res.bottom > res.vh) errors.push(`[${where}] after ${key} at the page's end the heading must be on screen (bottom ${res.bottom}, viewport ${res.vh})`);
        }
      };
      const BIG = 'm=likud,yashar,together,democrats&o=raam&a=utj';
      for (const l of ['he', 'en']) {
        const T = l === 'he' ? S : EN;
        const L = l === 'en' ? '&l=en' : '';
        for (const size of SIZES) {
          await setSize(size);
          const where = `interaction-71-${l}@${size.width}`;
          if (GOV && !SEATS_HIDDEN) {
            step(`${where}-landing`);
            await go(`${baseUrl}${l === 'en' ? 'en/' : ''}`);
            await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#results .completions') !== null && document.querySelector('#matrix-title') !== null"));
            await settle(300);
            const st = govState(GOV);
            const all = completions(ctx, st.members);
            const rows = () => evaluate("[...document.querySelectorAll('#results .completions [data-act=\"complete\"]')].map((b) => b.dataset.ids).join(';')");
            const toggle = () => evaluate("(() => { const t = document.querySelector('#results [data-act=\"completions-all\"]'); return t ? t.innerText + '|' + t.getAttribute('aria-expanded') : ''; })()");
            if ((await rows()) !== all.list.slice(0, 3).map((x) => x.add.join(',')).join(';')) errors.push(`[${where}] landing: the first 3 completions expected (${await rows()})`);
            if (all.total > 3) {
              if ((await toggle()) !== `${T.completions.showAll(all.total)}|false`) errors.push(`[${where}] landing: toggle "${T.completions.showAll(all.total)}" expected (${await toggle()})`);
              const cls = await tapCls('#results [data-act="completions-all"]');
              if ((await rows()) !== all.list.map((x) => x.add.join(',')).join(';')) errors.push(`[${where}] landing: "show all" must list all ${all.total} in order (${await rows()})`);
              if ((await toggle()) !== `${T.completions.showFewer}|true`) errors.push(`[${where}] landing: after "show all" the toggle reads "${T.completions.showFewer}", expanded (${await toggle()})`);
              if (cls !== 0) errors.push(`[${where}] landing: layout shift ${cls} after "show all" (want 0)`);
            }
            const per = await evaluate("JSON.stringify({ open: document.querySelector('#periphery-card .periphery-details')?.open ?? null, n: document.querySelectorAll('#periphery-card .per-party').length })").then(JSON.parse);
            const side = st.supporters.length + st.abstainers.length;
            const wantOpen = !investiture(ctx, st).membersMajority;
            if (per.open !== wantOpen || per.n !== side) errors.push(`[${where}] landing: the supporters/abstainers card should be ${wantOpen ? 'open' : 'collapsed'} with ${side} parties (open ${per.open}, ${per.n})`);
            await checkJumps(`${where}-landing`);
          }
          step(`${where}-61`);
          await go(`${baseUrl}#results?${BIG}${L}`);
          await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#periphery-card') !== null && document.querySelector('#matrix-title') !== null"));
          await settle(300);
          const bigOpen = SEATS_HIDDEN || !investiture(ctx, parseLocation({ search: '', hash: `#results?${BIG}` }, passedIds).state).membersMajority;
          const p0 = await evaluate("JSON.stringify({ open: document.querySelector('#periphery-card .periphery-details').open, title: (() => { const r = document.querySelector('#periphery-card h3').getBoundingClientRect(); return r.height > 0 && r.width > 0; })() })").then(JSON.parse);
          if (p0.open !== bigOpen || !p0.title) errors.push(`[${where}] 61+: the card should start ${bigOpen ? 'open' : 'collapsed'} with its title shown (open ${p0.open}, title ${p0.title})`);
          if (!p0.open) {
            const cls = await tapCls('#periphery-card summary');
            const after = await evaluate("JSON.stringify({ open: document.querySelector('#periphery-card .periphery-details').open, rows: [...document.querySelectorAll('#periphery-card .per-party')].filter((e) => e.getBoundingClientRect().height > 0).length })").then(JSON.parse);
            if (!after.open || after.rows !== 2) errors.push(`[${where}] 61+: a tap on the title must open the card with its 2 parties (open ${after.open}, ${after.rows} shown)`);
            if (cls !== 0) errors.push(`[${where}] 61+: layout shift ${cls} after opening the card (want 0)`);
            await go(`${baseUrl}#results?${BIG}${L}`);
            await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#matrix-title') !== null"));
            await settle(300);
          }
          await checkJumps(`${where}-61`);
          if (size === SIZES[0]) await shoot(size, `interaction-jump-${l}.png`, false);
        }
        // Fewer than two members: no jump row.
        await go(`${baseUrl}#results?m=likud${L}`);
        await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#footer')?.children.length > 0"));
        await settle(200);
        if (await evaluate("document.querySelector('#results-jump nav') !== null")) errors.push(`[interaction-71-${l}] a single member must show no jump row`);
      }
      await setSize(z);
    }
    // The skip link (#44): Tab from the top focuses it, Enter moves focus to the current view's h1 and keeps the view and
    // the fragment (its href is a route, so following it would switch to the results view).
    const keyPress = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
    for (const [view, hash] of [['build', '#build?m=likud,yashar'], ['results', '#results?m=likud,yashar'], ['pair', '#pair?p=likud,yashar'], ['method', '#method']]) {
      await go(`${baseUrl}${hash}`);
      await waitFor(() => evaluate(`document.body.dataset.view === '${view}' && document.querySelector('#footer')?.children.length > 0`));
      await evaluate('document.activeElement?.blur(), window.scrollTo(0, 0), true');
      const before = await evaluate('location.hash');
      // #method names an element (div#method), so the browser starts the Tab order there, inside the page: the first Tab
      // goes to the content, as it should. There the link is focused directly to check Enter.
      if (view === 'method') await evaluate("document.querySelector('#skip').focus()");
      else await keyPress('Tab', 9);
      const onSkip = await evaluate("document.activeElement?.id === 'skip'");
      await keyPress('Enter', 13);
      await settle(200);
      const after = await evaluate(`JSON.stringify([document.body.dataset.view, location.hash === ${JSON.stringify(before)}, document.activeElement === document.querySelector('#view-${view} h1')])`);
      if (!onSkip || after !== JSON.stringify([view, true, true])) errors.push(`[interaction] the skip link on ${view}: Tab should focus it (${onSkip}), Enter should focus the view's h1 and keep the view and fragment ([view, same fragment, h1 focused] = ${after})`);
    }
    log('  ✓ interactions');
  }
  // Closest coalitions to a party (#22, results mode): from the party sheet and the build-view picker, in both languages,
  // on a regular and a short phone. Rows match closestTo() and show every sort key; coalitions with a silent partner are
  // collapsed behind a toggle naming exactly those partners (never X); tapping a row selects it with X as the base.
  if (sec('closest')) {
    await setSize(z);
    if (RESULTS) {
      const { positions } = loadData();
      for (const lng of ['he', 'en']) {
        const T = lng === 'he' ? S : EN;
        const lc = contextFor({ meta, parties, topics, positions, results }, lng);
        const nm = (id) => lc.byId.get(id).name;
        const sfx = lng === 'he' ? '' : '&l=en';
        // The row's numbers in sort order; the red-line part only when the party declared red lines.
        const rowText = (x, c, own) => [
          own ? T.closest.redLines(c.redLines.length, c.redLines.map((r) => lc.topics.find((t) => t.id === r.topicId).short).join(', ')) : null,
          T.closest.xClash(c.xClash, nm(x)), T.closest.wholeClash(c.wholeClash), T.closest.agree(c.agree), T.closest.seats(c.seats)].filter(Boolean);
        const check = async (tag, x, st) => {
          const want = closestTo(lc, x);
          const silent = [...new Set(want.partial.flatMap((c) => c.low.map((l) => l.partyId)))].sort((a, b) => lc.order.get(a) - lc.order.get(b)).map(nm);
          if (!st) { errors.push(`[${tag}] the closest-coalitions sheet did not open`); return want; }
          if (st.title !== T.closest.title(nm(x))) errors.push(`[${tag}] title "${st.title}"`);
          if (!st.src.includes(lng === 'he' ? meta.resultsStatus : meta.en.resultsStatus) || !st.srcFirst || !st.srcVisible) errors.push(`[${tag}] the results status line must come first and be visible`);
          if (st.full.map((r) => r.ids).join('|') !== want.full.slice(0, 5).map((c) => c.add.join(',')).join('|')) errors.push(`[${tag}] main rows ${st.full.map((r) => r.ids).join('|')}`);
          st.full.forEach((r, i) => {
            let at = 0;
            for (const t of rowText(x, want.full[i], want.ownRedLines > 0)) {
              const k = r.text.indexOf(t, at);
              if (k < 0) { errors.push(`[${tag}] row ${r.ids}: "${t}" missing or out of sort order in "${r.text}"`); break; }
              at = k + t.length;
            }
            if (!want.ownRedLines && r.text.includes(T.closest.redLines(0, ''))) errors.push(`[${tag}] row ${r.ids} shows red lines for a party that declared none`);
            if (r.warn) errors.push(`[${tag}] main-list row ${r.ids} has a missing-data warning`);
          });
          if (want.partial.length) {
            if (st.partial !== null) errors.push(`[${tag}] the list with silent partners should be collapsed on load`);
            if (st.toggle !== `${T.closest.showPartial(want.partial.length, T.closest.orList(silent))}|false`) errors.push(`[${tag}] toggle "${st.toggle}"`);
            if (silent.includes(nm(x)) || st.toggle.includes(nm(x))) errors.push(`[${tag}] the toggle must not name the party itself`);
            if (!st.note) errors.push(`[${tag}] the partial-comparison sentence is missing`);
          }
          if (st.overflow) errors.push(`[${tag}] horizontal overflow in the sheet`);
          return want;
        };
        // The method page states the rule.
        await go(`${baseUrl}#method${lng === 'he' ? '' : '?l=en'}`);
        await waitFor(() => evaluate("document.querySelector('#method h1') !== null"));
        await evaluate(OPEN_GROUPS_JS);
        // #32: an intro, then a real <ul> of what is included and a real <ol> of the sort order, then the closing rules.
        const rule = await evaluate(`(() => { const b = document.querySelector('#closest-rule')?.nextElementSibling; if (!b || b.id !== 'closest-rule-body') return null; const t = (e) => e.innerText.replace(/\\s+/g, ' ').trim();
          return { kids: [...b.children].map((e) => e.tagName.toLowerCase()), intro: t(b.querySelector('.rule-intro')), heads: [...b.querySelectorAll('h4')].map(t),
            ul: [...b.querySelectorAll('ul.rule-list > li')].map(t), ol: [...b.querySelectorAll('ol.rule-steps > li')].map(t), after: [...b.querySelectorAll('.rule-after')].map(t),
            inline: b.querySelectorAll('[style]').length }; })()`);
        const R = T.method.closestRule;
        const wantRule = { kids: ['p', 'h4', 'ul', 'h4', 'p', 'ol', ...R.after.map(() => 'p')], intro: R.intro, heads: [R.includedTitle, R.orderTitle], ul: R.included,
          ol: R.order, after: R.after, inline: 0 };
        if (R.included.length !== 4 || R.order.length !== 6) errors.push(`[closest-${lng}] the rule should have 4 bullets and 6 steps`);
        if (JSON.stringify(rule) !== JSON.stringify(wantRule)) errors.push(`[closest-${lng}] the method page's closest-coalitions rule: ${JSON.stringify(rule)}`);
        for (const size of [SIZES[0], { tag: 's', width: 375, height: 667, mobile: true, dpr: 2 }]) {
          await setSize(size);
          const tag = `closest-${lng}@${size.width}`;
          // Likud, from its party sheet.
          await go(`${baseUrl}#results?m=likud,yashar${sfx}`);
          await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"likud\"]') !== null"));
          await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
          await settle(250);
          await evaluate("document.querySelector('#sheet [data-act=\"closest\"]').click()");
          await settle(300);
          let st = await evaluate(CLOSEST_SHEET_JS(T));
          const want = await check(tag, 'likud', st);
          if (st && !st.focus) errors.push(`[${tag}] focus should move to the list's heading`);
          if (size === SIZES[0]) await shoot(size, `interaction-closest-m${lng === 'he' ? '' : '-en'}.png`, false);
          if (lng === 'en') { const hebrew = await evaluate(HEBREW_OUTSIDE); if (hebrew) errors.push(`[${tag}] Hebrew outside lang="he": ${hebrew}`); }
          // Expand the silent-partner list, then both "show all".
          await evaluate("document.querySelector('#sheet [data-act=\"closest-partial\"]').click()");
          await settle(200);
          st = await evaluate(CLOSEST_SHEET_JS(T));
          if (!st.partial || st.partial.map((r) => r.ids).join('|') !== want.partial.slice(0, 5).map((c) => c.add.join(',')).join('|')) errors.push(`[${tag}] expanded partial rows ${st.partial?.map((r) => r.ids).join('|')}`);
          if (st.partial && !st.partial.every((r) => r.warn)) errors.push(`[${tag}] every row with a silent partner needs its warning`);
          if (!st.toggle.endsWith('|true')) errors.push(`[${tag}] the toggle should report aria-expanded=true`);
          if (size === SIZES[0]) await shoot(size, `interaction-closest-partial-m${lng === 'he' ? '' : '-en'}.png`, false);
          for (const act of ['closest-all', 'closest-partial-all']) await evaluate(`document.querySelector('#sheet [data-act="${act}"]')?.click()`);
          await settle(200);
          st = await evaluate(CLOSEST_SHEET_JS(T));
          if (st.full.length !== want.full.length || st.partial?.length !== want.partial.length) errors.push(`[${tag}] "show all" should list ${want.full.length} + ${want.partial.length}, got ${st.full.length} + ${st.partial?.length}`);
          if (st.full.map((r) => r.ids).join('|') !== want.full.map((c) => c.add.join(',')).join('|')) errors.push(`[${tag}] expanded main rows are out of order`);
          if (st.overflow) errors.push(`[${tag}] horizontal overflow with every row shown`);
          // The sheet's bar stays at the top while scrolling: back at the start, close (44px+, round) at the end.
          await evaluate("document.querySelector('#sheet').scrollTop = document.querySelector('#sheet').scrollHeight / 2");
          await settle(200);
          const bar = await evaluate(`(() => { const s = document.querySelector('#sheet').getBoundingClientRect(); const h = document.querySelector('#sheet .sheet-head');
            const back = h?.querySelector('[data-act="closest-back"]')?.getBoundingClientRect(); const x = h?.querySelector('.sheet-close')?.getBoundingClientRect();
            if (!h || !back || !x) return 'missing';
            if (document.querySelector('#sheet').scrollTop < 200) return 'did not scroll';
            if (Math.abs(h.getBoundingClientRect().top - s.top) > 1) return 'bar not at the top: ' + Math.round(h.getBoundingClientRect().top - s.top);
            if (x.width < 44 || x.height < 44) return 'close ' + x.width + 'x' + x.height;
            const rtl = document.dir === 'rtl'; if (rtl ? !(back.left > x.right) : !(back.right < x.left)) return 'back and close on the wrong sides';
            return 'ok'; })()`);
          if (bar !== 'ok') errors.push(`[${tag}] sticky sheet bar: ${bar}`);
          if (size === SIZES[0]) await shoot(size, `interaction-closest-scrolled-m${lng === 'he' ? '' : '-en'}.png`, false);
          // Tapping the first row selects it, with Likud as the base, on the results view; undo restores.
          const before = await frag();
          await evaluate("document.querySelector('#sheet [data-act=\"closest-apply\"]').click()");
          await settle(400);
          const wantHash = locationFor(ctx, { base: 'likud', members: ['likud', ...want.full[0].add], supporters: [], abstainers: [] }, 'results', '', lng);
          const got = await evaluate("JSON.stringify([location.hash, document.body.dataset.view, document.querySelector('#sheet').open])");
          if (got !== JSON.stringify([wantHash, 'results', false])) errors.push(`[${tag}] tapping a row should select it on #results (${got}, want ${wantHash})`);
          await evaluate("document.querySelector('#results-undo [data-act=\"undo\"]').click()");
          await settle(300);
          if ((await frag()) !== before) errors.push(`[${tag}] undo did not restore the coalition`);
          // Shas: its own coverage note above the list, and never in its own toggle.
          await go(`${baseUrl}#results?m=likud,shas${sfx}`);
          await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"shas\"]') !== null"));
          await evaluate("document.querySelector('.party-btn[data-id=\"shas\"]').click()");
          await settle(250);
          await evaluate("document.querySelector('#sheet [data-act=\"closest\"]').click()");
          await settle(300);
          st = await evaluate(CLOSEST_SHEET_JS(T));
          const shas = await check(`${tag}-shas`, 'shas', st);
          if (st && !st.text.includes(T.closest.ownCoverage(T.toParty(nm('shas')), shas.ownCoverage))) errors.push(`[${tag}-shas] the party's own coverage note is missing`);
          // "How is this calculated?" closes the sheet and lands on the rule on the method page.
          await evaluate(`[...document.querySelectorAll('#sheet a[href="#closest-rule"]')].find((a) => a.innerText === ${JSON.stringify(T.closest.howLink)})?.click()`);
          // The method route waits for the promise tracker's module (#74, an import() that settle() can't see): wait for
          // the route to land, then for the page to be still. The check below reads the same four values.
          await waitFor(() => evaluate("document.body.dataset.view === 'method'"), 5000).catch(() => {});
          await settle(400);
          const how = await evaluate("JSON.stringify([document.querySelector('#sheet').open, document.body.dataset.view, (() => { const e = document.querySelector('#closest-rule'); const r = e?.getBoundingClientRect(); return Boolean(r) && e.closest('details').open && r.height > 0 && r.top >= 0 && r.top < innerHeight / 2; })(), document.documentElement.lang])");
          if (how !== JSON.stringify([false, 'method', true, lng])) errors.push(`[${tag}] the method link should close the sheet and show the rule (${how})`);
          // The build-view picker opens the same list (Yisrael Beytenu: its red lines lead the order) and resets.
          await go(`${baseUrl}#build${lng === 'he' ? '' : '?l=en'}`);
          await ready();
          await evaluate("(() => { const s = document.querySelector('[data-act=\"closest-pick\"]'); s.value = 'yisrael-beiteinu'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
          await settle(300);
          st = await evaluate(CLOSEST_SHEET_JS(T));
          await check(`${tag}-picker`, 'yisrael-beiteinu', st);
          if ((await evaluate("document.querySelector('[data-act=\"closest-pick\"]').value")) !== '') errors.push(`[${tag}-picker] the picker should reset (no preselected party)`);
          if (size === SIZES[0] && lng === 'he') await shoot(size, 'interaction-closest-picker-m.png', false);
          await evaluate("document.querySelector('#sheet').close()");
        }
      }
      await setSize(z);
      log('  ✓ closest coalitions');
    } else {
      await go(`${baseUrl}#results?m=likud,yashar`);
      await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"likud\"]') !== null"));
      await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
      await settle(250);
      if (await evaluate("document.querySelector('[data-act=\"closest\"], [data-act=\"closest-pick\"]') !== null")) errors.push('[interaction] closest coalitions must not appear in polls mode');
      await go(`${baseUrl}#method`);
      await waitFor(() => evaluate("document.querySelector('#method h1') !== null"));
      if (await evaluate("document.querySelector('#closest-rule') !== null")) errors.push('[interaction] the closest-coalitions rule must not appear on the method page in polls mode');
      await evaluate("document.querySelector('#sheet').close()");
    }
  }

  const qsOf = (members) => serializeState(ctx, { base: null, members });
  if (sec('cells')) {
    await setSize(z);
    // #15: the topic sheet shows the members' seats under each axis label, after the source line, in axis order, then the
    // no-position group and the members-only note, in both languages. The numbers are the members' alone (a supporter is
    // in the URL and not counted) and add up to their seats. Seats hidden: no numbers, no source line, no note.
    const nullCell = loadData().positions.find((p) => p.position === null && passedIds.includes(p.partyId) && !['likud', 'shas', 'together'].includes(p.partyId));
    const tMembers = [nullCell.partyId, 'likud', 'shas'];
    for (const lng of ['he', 'en']) {
      const T = lng === 'he' ? S : EN;
      await go(`${baseUrl}#results${serializeState(ctx, { base: null, members: tMembers, supporters: ['together'] })}${lng === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.topic-btn').length > 0"));
      await evaluate(`document.querySelector('.topic-btn[data-id="${nullCell.topicId}"]').click()`);
      await settle(300);
      const got = await evaluate(`(() => { const s = document.querySelector('#sheet'); const src = s.querySelector('.seat-src, .poll-legal'); const seats = [...s.querySelectorAll('.axis-seats')];
        return { src: Boolean(src), before: Boolean(src && seats[0] && (src.compareDocumentPosition(seats[0]) & Node.DOCUMENT_POSITION_FOLLOWING)), seats: seats.map((x) => x.textContent.trim()),
          lastInNone: seats.at(-1)?.closest('.axis-none') != null, note: s.querySelector('.members-only')?.textContent.trim() ?? null, names: s.querySelectorAll('.axis-parties').length }; })()`);
      const r = seatsByPosition(posCtx[lng], tMembers, nullCell.topicId);
      const want = SEATS_HIDDEN ? [] : [...r.byPosition, r.noPosition].map((g) => T.sheet.membersSeats(Math.round(g.seats), RESULTS));
      const tag = `[cells topic-sheet ${lng}]`;
      if (JSON.stringify(got.seats) !== JSON.stringify(want)) errors.push(`${tag} seats per label should be ${JSON.stringify(want)}, got ${JSON.stringify(got.seats)}`);
      if (got.names !== 5) errors.push(`${tag} every axis label keeps its party names (${got.names} of 5)`);
      if (SEATS_HIDDEN ? got.src || got.note : !got.src || !got.before || !got.lastInNone || got.note !== T.sheet.membersOnly) {
        errors.push(`${tag} ${SEATS_HIDDEN ? 'seats hidden: no source line and no members-only note' : 'the source line comes first, the no-position group last, then the members-only note'} (${JSON.stringify(got)})`);
      }
      if (RESULTS) {
        const sum = got.seats.reduce((n, x) => n + Number(/\d+/.exec(x)?.[0] ?? (/מנדט אחד|1 seat/.test(x) ? 1 : NaN)), 0);
        const membersSeats = investiture(posCtx[lng], { members: tMembers }).membersSeats;
        if (sum !== membersSeats) errors.push(`${tag} the seats should add up to the members' ${membersSeats}, got ${sum}`);
      }
      await evaluate("document.querySelector('#sheet').close()");
    }
    // A cell sheet with a quote renders it in quotation marks with an attribution line underneath.
    const withQuote = JSON.parse(readFileSync(join(ROOT, 'site', 'data', 'positions.json'), 'utf8')).find((p) => p.quote && p.quoteBy && p.sourceDate);
    await go(`${baseUrl}#results?m=${withQuote.partyId},together`);
    await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
    await evaluate(`document.querySelector('.cell[data-party="${withQuote.partyId}"][data-topic="${withQuote.topicId}"]').click()`);
    await settle(300);
    const q = await evaluate("(() => { const b = document.querySelector('#sheet blockquote'); return b ? { text: b.querySelector('.q-text')?.textContent, by: b.querySelector('.q-by')?.textContent } : null; })()");
    if (!q || !/^״.+״$/.test(q.text ?? '')) errors.push(`[interaction] quote must be wrapped in quotation marks (${JSON.stringify(q)})`);
    if (!q || !q.by.startsWith(withQuote.quoteBy) || !/, ([1-9]|[12]\d|3[01])\.([1-9]|1[0-2])\.\d{4}$/.test(q.by)) errors.push(`[interaction] quote attribution should read "<speaker>, <channel>, <date>", the date without leading zeros (#42) (${q?.by})`);
    await shoot(z, 'interaction-cell-quote-m.png', false);
    // Null rows show what was found: the "no stated position" label, the quote with its attribution, and the source; a dated
    // note from an older platform links its source as the additional source.
    for (const [lng, T, by] of /** @type {[string, typeof S, string][]} */ ([['he', S, 'משה פייגלין, ערוץ 7, 2.7.2026'], ['en', EN, 'Moshe Feiglin, Arutz Sheva (Israel National News), 2 Jul 2026']])) {
      const l = lng === 'he' ? '' : '&l=en';
      await go(`${baseUrl}#results?m=likud,zehut${l}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
      await evaluate("document.querySelector('.cell[data-party=\"zehut\"][data-topic=\"inquiry\"]').click()");
      await settle(300);
      const nr = await evaluate("(() => { const s = document.querySelector('#sheet'); return { label: s.querySelector('.pos-label')?.textContent.trim() ?? '', quote: s.querySelector('blockquote .q-text')?.textContent ?? '', by: s.querySelector('blockquote .q-by')?.textContent.trim() ?? '', src: s.querySelector('.pos .source a')?.href ?? '', tag: s.querySelector('.pos .tag-src') !== null }; })()");
      if (nr.label !== T.sheet.noPositionLabel || !nr.quote.includes('אני כלל לא מרגיש צורך בוועדת חקירה') || nr.by !== by || nr.src !== 'https://www.inn.co.il/news/700562' || nr.tag) {
        errors.push(`[interaction-${lng}] zehut × inquiry sheet should show the label, quote, "${by}" and the source, with no type tag (${JSON.stringify(nr)})`);
      }
      await shoot(z, `interaction-null-quote-m${lng === 'he' ? '' : '-en'}.png`, false);
      await evaluate("document.querySelector('#sheet').close()");
      await go(`${baseUrl}#results?m=raam,likud${l}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
      await evaluate("document.querySelector('.cell[data-party=\"raam\"][data-topic=\"religion\"]').click()");
      await settle(300);
      const rel = await evaluate("(() => { const p = document.querySelector('#sheet .pos'); return { quote: p?.querySelector('blockquote .q-text')?.textContent ?? '', by: p?.querySelector('blockquote .q-by')?.textContent.trim() ?? '', tag: p?.querySelector('.tag-src') !== null }; })()");
      const relBy = lng === 'he' ? 'מנסור עבאס, פייסבוק, 26.8.2026 (תרגום: כיפה)' : 'Mansour Abbas, Facebook, 26 Aug 2026 (Hebrew translation: Kipa)';
      if (!rel.quote.includes('נאלצו לקבל זאת מבחינה מעשית') || rel.by !== relBy || rel.tag) errors.push(`[interaction-${lng}] רע״ם × דת should show the full quote (with the practical acceptance) and "${relBy}", with no type tag (${JSON.stringify(rel)})`);
      await evaluate("document.querySelector('#sheet').close()");
      await evaluate("document.querySelector('.cell[data-party=\"raam\"][data-topic=\"draft\"]').click()");
      await settle(300);
      const note = await evaluate("(() => { const p = document.querySelector('#sheet .pos'); return { text: p?.innerText ?? '', links: [...(p?.querySelectorAll('.source a') ?? [])].map((a) => a.href) }; })()");
      // The note names the list as the 1999 document's own title does ("הרשימה הערבית המאוחדת - מצע", #51).
      const year = lng === 'he' ? "במצע הרשימה הערבית המאוחדת מ-1999 נכתב: 'דחיית גיוסם של הערבים בצה״ל'." : "The United Arab List's 1999 platform says: 'rejection of the conscription of Arabs into the IDF'.";
      if (!note.text.includes(year) || !note.links.includes('https://www.idi.org.il/media/16883/%D7%A8%D7%A2%D7%9E-1999.pdf')) errors.push(`[interaction-${lng}] רע״ם × גיוס should carry the dated 1999 note and link the IDI copy (${JSON.stringify(note.links)})`);
      await shoot(z, `interaction-dated-note-m${lng === 'he' ? '' : '-en'}.png`, false);
      await evaluate("document.querySelector('#sheet').close()");
      // The four dated notes from older platforms (approved 3.11): the year and document type, and the IDI copy linked.
      // Cells with no current source take the IDI copy as their source, dated by the year alone.
      const IDI = { otzma: 'https://www.idi.org.il/media/13907/', utj: 'https://www.idi.org.il/media/16889/', shas: 'https://www.idi.org.il/media/6856/' };
      for (const [pid, tid, he, en, idi, year] of [
        ['otzma-yehudit', 'religion', 'במסמך העקרונות של עוצמה יהודית מ-2020 נכתב:', "Otzma Yehudit's 2020 statement of principles says:", IDI.otzma, null],
        ['utj', 'palestinian', 'במצע יהדות התורה מ-1999 נכתב:', "United Torah Judaism's 1999 platform says:", IDI.utj, '1999'],
        ['shas', 'economy', 'במסמך העקרונות של ש״ס מ-2006 נכתב:', "Shas's 2006 statement of principles says:", IDI.shas, '2006'],
        ['utj', 'economy', 'במצע יהדות התורה מ-1999 נכתב:', "United Torah Judaism's 1999 platform says:", IDI.utj, '1999'],
      ]) {
        await go(`${baseUrl}#results?m=${pid},likud${l}`);
        await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
        await evaluate(`document.querySelector('.cell[data-party="${pid}"][data-topic="${tid}"]').click()`);
        await settle(300);
        const d = await evaluate("(() => { const p = document.querySelector('#sheet .pos'); return { label: p?.querySelector('.pos-label')?.textContent.trim() ?? '', text: p?.innerText ?? '', links: [...(p?.querySelectorAll('.source a') ?? [])].map((a) => a.href), date: p?.querySelector('.source .muted')?.textContent.trim() ?? '' }; })()");
        const wantDate = year ? (lng === 'he' ? `משנת ${year}` : `from ${year}`) : '';
        if (d.label !== T.sheet.noPositionLabel || !d.text.includes(lng === 'he' ? he : en) || !d.links.some((h) => h.startsWith(idi)) || (year && d.date !== wantDate)) {
          errors.push(`[interaction-${lng}] ${pid} × ${tid}: expected the dated note, the IDI link${year ? ` and "${wantDate}"` : ''} (${JSON.stringify({ ...d, text: d.text.slice(-160) })})`);
        }
        if (pid === 'utj' && tid === 'palestinian') await shoot(z, `interaction-dated-platform-m${lng === 'he' ? '' : '-en'}.png`, false);
        await evaluate("document.querySelector('#sheet').close()");
      }
    }
    // #72: in a pair-list row the red-line chip sits beside the title and the clash badge is alone at the inline end, so
    // the badges form one column. A red-line row's name says whose red line it is. Checked in the supporters/abstainers
    // card and the crises card's expanded pair list, both languages, at 390 and 360.
    const ROW_FACTS_JS = `(() => [...document.querySelectorAll(%SCOPE%)].filter((b) => b.getBoundingClientRect().width > 0).map((b) => {
      const cs = getComputedStyle(b); const rtl = cs.direction === 'rtl'; const r = b.getBoundingClientRect(); const lv = b.querySelector(':scope > .lv').getBoundingClientRect();
      const title = b.querySelector(':scope > .pair-title');
      return { key: b.dataset.key, a: b.dataset.a, b: b.dataset.b, kids: b.children.length, badgeEnd: Math.round((rtl ? lv.left : lv.right) * 10) / 10,
        btnEnd: Math.round((rtl ? r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) : r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight)) * 10) / 10,
        chips: b.querySelectorAll('.tag-red').length, chipsInTitle: title ? title.querySelectorAll('.tag-red').length : -1, text: b.textContent.replace(/\\s+/g, ' ').trim(), h: Math.round(r.height) };
    }))()`;
    const NARROW360 = { tag: 'xs', width: 360, height: 740, mobile: true, dpr: 2 };
    for (const lng of ['he', 'en']) {
      const T = lng === 'he' ? S : EN;
      const c = posCtx[lng];
      const sfx = lng === 'en' ? '&l=en' : '';
      const nm = (id) => c.byId.get(id).name;
      const cases = [
        { tag: 'periphery', qs: 'm=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam,utj', scope: '#periphery-card .pair-btn', topicOf: (r) => r.key.slice(`per-${r.a}-`.length) },
        { tag: 'crises', qs: 'm=yashar,democrats,raam', scope: '#results .pair-list .pair-btn', topicOf: (r) => r.key.slice('pair-'.length, r.key.length - `-${r.a}-${r.b}`.length) },
      ];
      // 125% text is where the title and the chip wrap: the badge column must hold there too.
      for (const { size, pct } of [{ size: z, pct: 100 }, { size: NARROW360, pct: 100 }, { size: NARROW360, pct: 125 }]) {
        await setSize(size);
        for (const k of cases) {
          const where = `[cells pair-row ${lng}@${size.width}/${pct}% ${k.tag}]`;
          await go(`${baseUrl}#results?${k.qs}${sfx}`);
          await waitFor(() => evaluate("document.body.dataset.view === 'results'"));
          await settle(200);
          if (k.tag === 'periphery') await evaluate("{ const d = document.querySelector('#periphery-card .periphery-details'); if (d) d.open = true; }");
          else for (let i = 0; i < 12 && (await evaluate("document.querySelector('#results .gap-head[aria-expanded=\"false\"]') !== null")); i++) {
            await evaluate("document.querySelector('#results .gap-head[aria-expanded=\"false\"]').click()");
            await settle(120);
          }
          await settle(150);
          if (pct !== 100) { await evaluate(ENLARGE(pct)); await settle(250); }
          const rows = await evaluate(ROW_FACTS_JS.replace('%SCOPE%', JSON.stringify(k.scope)));
          if (!rows.length) { errors.push(`${where} no pair rows found`); continue; }
          let reds = 0;
          for (const r of rows) {
            const owners = redLineOwners(c, r.a, r.b, k.topicOf(r));
            if (r.kids !== 2) errors.push(`${where} ${r.key}: a row has ${r.kids} children, want the title and the badge`);
            if (r.chips !== (owners.length ? 1 : 0) || (owners.length && r.chipsInTitle !== 1)) errors.push(`${where} ${r.key}: red-line chip count ${r.chips} (in the title ${r.chipsInTitle}), want ${owners.length ? '1 in the title' : 0}`);
            if (owners.length) {
              reds++;
              const want = `${T.redLine}${T.redLineOwner(owners.map(nm))}`;
              if (!r.text.includes(want)) errors.push(`${where} ${r.key}: the name should include "${want}" (${r.text})`);
            }
            if (Math.abs(r.badgeEnd - r.btnEnd) > 1.5) errors.push(`${where} ${r.key}: the clash badge's inline-end edge ${r.badgeEnd} is not at the row's end ${r.btnEnd}`);
            if (Math.abs(r.badgeEnd - rows[0].badgeEnd) > 1) errors.push(`${where} ${r.key}: the badge column is off (${r.badgeEnd} vs ${rows[0].badgeEnd})`);
            if (r.h < 44) errors.push(`${where} ${r.key}: the row is ${r.h}px tall, the tap target is 44px`);
          }
          if (!reds) errors.push(`${where} no red-line row in this state: the check would prove nothing`);
          if (k.tag === 'crises') {
            const heads = await evaluate("[...document.querySelectorAll('#results .gap-head')].map((e) => e.getAttribute('aria-label'))");
            if (!heads.some((h) => h.includes(`${T.redLine}${lng === 'he' ? ' של ' : ' of '}`))) errors.push(`${where} a red-line gap head should name whose red line it is (${JSON.stringify(heads)})`);
          }
          if (k.tag === 'periphery' && (size === z || pct === 125)) {
            // The first red-line row in the middle of the screen (the card's top can be a screen above it at 125%).
            await evaluate("(() => { const r = [...document.querySelectorAll('#periphery-card .pair-btn')].find((b) => b.querySelector('.tag-red')); (r ?? document.querySelector('#periphery-card')).scrollIntoView({ block: 'center' }); return true; })()");
            await settle(200);
            await shoot(size, `pair-row-red-line-${size === z ? 'm' : '360-125'}${lng === 'he' ? '' : '-en'}.png`, false);
          }
          if (pct !== 100) await evaluate(ENLARGE(100));
        }
      }
      await setSize(z);
    }
    // #49: a 🚩 cell shows the words behind the flag, right under it: the label, the verbatim quote (in English, our
    // translation under the Hebrew original), "<speaker>, <channel>, <date>" and its own source link.
    const redRow = loadData().positions.find((p) => p.partyId === 'shas' && p.topicId === 'draft');
    for (const lng of ['he', 'en']) {
      const T = lng === 'he' ? S : EN;
      await go(`${baseUrl}#results?m=shas,likud${lng === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
      await evaluate("document.querySelector('.cell[data-party=\"shas\"][data-topic=\"draft\"]').click()");
      await settle(300);
      const rl = await evaluate(`(() => { const e = document.querySelector('#sheet .pos .redline-ev'); const flag = document.querySelector('#sheet .pos .tag-red');
        return e ? { label: e.querySelector('.redline-label')?.textContent.trim(), texts: [...e.querySelectorAll('.q-text')].map((x) => x.textContent), by: e.querySelector('.q-by')?.textContent.trim(),
          href: e.querySelector('.source a')?.href ?? null, afterFlag: Boolean(flag && (flag.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)) } : null; })()`);
      const wantBy = lng === 'he' ? 'אריה דרעי, כיכר השבת, 14.10.2026' : 'Aryeh Deri, Kikar HaShabbat, 14 Oct 2026';
      const textOk = rl && rl.texts[0] === `״${redRow.redLineQuote}״` && (lng === 'he' ? rl.texts.length === 1 : (rl.texts[1] ?? '').startsWith(`“${redRow.redLineQuoteTranslationEn}”`));
      if (!rl || rl.label !== T.sheet.redLineEvidence || !textOk || rl.by !== wantBy || rl.href !== redRow.redLineUrl || !rl.afterFlag) {
        errors.push(`[cells red-line ${lng}] ש״ס × גיוס should show, after the 🚩, the label, the quote${lng === 'en' ? ' and its translation' : ''}, "${wantBy}" and a link to ${redRow.redLineUrl} (${JSON.stringify(rl)})`);
      }
      await shoot(z, `cells-red-line-m${lng === 'he' ? '' : '-en'}.png`, false);
      // #H3: the position first, the condition second, in the cell sheet, the party sheet and the pair view.
      const order = async (where, scope) => { const r = await evaluate(REDLINE_ORDER_JS(scope)); if (r !== 'ok') errors.push(`[cells red-line ${lng}] ש״ס × גיוס, ${where}: ${r}`); };
      await order('cell sheet', '#sheet');
      // One contentinfo landmark (the page footer): a quote's attribution is a <p>, never a <footer> (axe, #H3).
      if (await evaluate("document.querySelectorAll('#sheet footer, #pair-view footer, #results footer').length > 0")) errors.push(`[cells red-line ${lng}] a <footer> inside a sheet or view: a second contentinfo landmark`);
      await evaluate("document.querySelector('#sheet').close()");
      await evaluate("document.querySelector('.party-btn[data-id=\"shas\"]').click()");
      await settle(300);
      await order('party sheet', '#sheet');
      await evaluate("document.querySelector('#sheet').close()");
      await go(`${baseUrl}#pair?p=shas,likud${lng === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.querySelector('#pair-view .pos') !== null"));
      await evaluate("document.querySelectorAll('#pair-view details').forEach((d) => { d.open = true; }); true");
      await order('pair view', '#pair-view');
    }
    // Arabic quotes keep the original and add a marked Hebrew translation under it.
    await go(`${baseUrl}#results?m=raam,together`);
    await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelectorAll('.cell').length > 0"));
    await evaluate('document.querySelector(\'.cell[data-party="raam"][data-topic="palestinian"]\').click()');
    await settle(300);
    const ar = await evaluate("(() => { const q = [...document.querySelectorAll('#sheet blockquote .q-text')]; return q.map((e) => e.textContent).join(' | '); })()");
    if (!/[\u0600-\u06FF]/.test(ar) || !ar.includes('(תרגום חופשי של האתר)')) errors.push(`[interaction] Arabic quote must show the original plus a marked translation (${ar})`);
    log('  ✓ cell sheets: quotes, null rows, dated notes, red-line evidence, Arabic');
  }
  if (sec('fragment')) {
    await setSize(z);
    // The fragment keeps the coalition through nav links and history; a link pasted into the same tab (a fragment-only
    // change, no reload) brings its own coalition.
    await go(`${baseUrl}#results?m=likud,yashar`);
    await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#footer')?.children.length > 0"));
    await evaluate("window.smokeNoReload = true; document.querySelector('#nav-method').click()");
    await settle(300);
    if ((await evaluate('location.hash')) !== `#method${qsOf(['likud', 'yashar'])}`) errors.push(`[interaction] the method link should keep the coalition in the fragment (${await evaluate('location.hash')})`);
    await evaluate('history.back()');
    await settle(400);
    if ((await evaluate('location.hash + "|" + document.body.dataset.view')) !== `#results${qsOf(['likud', 'yashar'])}|results`) errors.push(`[interaction] back should return to the same coalition's results (${await evaluate('location.hash')})`);
    await evaluate("location.hash = '#results?m=together,democrats'");
    await settle(400);
    const pasted = await evaluate("({ hash: location.hash, line: document.querySelector('#results-coalition').innerText, same: window.smokeNoReload === true })");
    const pastedNames = ['together', 'democrats'].map((id) => ctx.byId.get(id).name);
    if (pasted.hash !== `#results${qsOf(['together', 'democrats'])}` || !pasted.same || !pastedNames.every((n) => pasted.line.includes(n)) || pasted.line.includes(ctx.byId.get('likud').name)) {
      errors.push(`[interaction] a pasted fragment should replace the coalition without a reload (${JSON.stringify(pasted)})`);
    }
    // Display order is party order, not the link's (#46, L2-3): a link naming the members in either order shows the same
    // coalition line and is rewritten to the same fragment, so the sharer and the person opening the link see one order.
    const lineFor = async (ids) => {
      await go(`${baseUrl}#results?m=${ids.join(',')}`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#results-coalition')?.innerText.length > 0"));
      return evaluate("JSON.stringify([location.hash, document.querySelector('#results-coalition').innerText])");
    };
    const orderIds = ['likud', 'yashar', 'together'];
    const [inOrder, reversedOrder] = [await lineFor(orderIds), await lineFor([...orderIds].reverse())];
    if (inOrder !== reversedOrder) errors.push(`[fragment] members named in another order should show the same line and fragment: ${inOrder} vs ${reversedOrder}`);
    // The method page's deep links (#38 batch D). Each group's own id (the group headings are the page's table of contents)
    // and a section inside a group (#power in results mode, else #privacy), on first load and on hashchange from #method
    // with every group closed (no reload): only the target's group opens, the target is on screen, and focus lands on it
    // (a group: its summary, which holds the h2; a section: the section). A link to the fragment already in the address bar
    // (no hashchange: the footer's #privacy, followed again after its group was closed) does the same.
    const inner = RESULTS ? 'power' : 'privacy';
    const methodReady = () => waitFor(() => evaluate("document.querySelector('#method h1') !== null && document.querySelector('#footer')?.children.length > 0"));
    for (const id of [...METHOD_GROUPS, inner]) {
      await go(`${baseUrl}#${id}`);
      await methodReady();
      await settle(250);
      const first = await evaluate(methodLinkErrors(id, z.height));
      if (first || !(await evaluate(FOCUS_JS(id)))) errors.push(`[fragment] #${id} on first load: ${first || 'focus should move to the target'}`);
    }
    await go(`${baseUrl}#method`);
    await methodReady();
    await settle(250);
    const closed = await evaluate(methodLinkErrors(null, z.height));
    if (closed) errors.push(`[fragment] #method: ${closed}`);
    await evaluate('window.smokeNoReload = true');
    for (const id of [...METHOD_GROUPS, inner]) {
      await evaluate("location.hash = '#method'");
      await settle(200);
      await evaluate("document.querySelectorAll('#method details.mgroup').forEach((d) => { d.open = false; }), window.scrollTo(0, 0), true");
      await evaluate(`location.hash = '#${id}'`);
      await settle(400);
      const deep = await evaluate(methodLinkErrors(id, z.height));
      const reloaded = !(await evaluate('window.smokeNoReload === true'));
      if (deep || reloaded || !(await evaluate(FOCUS_JS(id)))) errors.push(`[fragment] #${id} on hashchange: ${deep || (reloaded ? 'the page reloaded' : 'focus should move to the target')}`);
    }
    await evaluate("location.hash = '#privacy'");
    await settle(400);
    await evaluate("document.querySelectorAll('#method details.mgroup').forEach((d) => { d.open = false; }), window.scrollTo(0, 0), true");
    await evaluate(`document.querySelector('#footer a[href="#privacy"]').click()`);
    await settle(400);
    const same = await evaluate(methodLinkErrors('privacy', z.height));
    if (same || !(await evaluate(FOCUS_JS('privacy')))) errors.push(`[fragment] a link to the current fragment (#privacy): ${same || 'focus should move to the section'}`);
    if (await evaluate("document.querySelector('#method nav, #method .mtoc') !== null")) errors.push('[fragment] the method page should have no separate table of contents (the group headings are it)');
    log(`  ✓ fragment state: nav links, history, a pasted link; method deep links (${METHOD_GROUPS.length + 1} targets) on first load and hashchange, and to the current fragment`);
  }

  // The /en/ entry page (#21): link previews can't see the fragment, so English share links go to /en/#…. Its head is
  // English (title, description, OG tags, the English preview image) with no inline script or style, and its script
  // redirects to /#…&l=en, keeping the view, the roles and the pair (the request guard above checks that no request,
  // the redirect included, carries coalition state).
  if (sec('entry')) {
    await setSize(z);
    step('entry-head');
    const html = await (await fetch(`${baseUrl}en/`)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    const tag = (k) => head.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`))?.[1] ?? null;
    if (!html.includes('<html lang="en" dir="ltr">')) errors.push('[entry] /en/ should be <html lang="en" dir="ltr">');
    if (/[\u0590-\u05FF]/.test(head)) errors.push('[entry] Hebrew in the head of /en/');
    for (const k of ['description', 'og:title', 'og:description']) if (!tag(k)?.trim()) errors.push(`[entry] /en/ lacks ${k}`);
    if (!head.includes(`<title>${tag('og:title')}</title>`)) errors.push('[entry] the /en/ <title> should be its og:title');
    if (tag('og:locale') !== 'en_US' || tag('og:url') !== 'https://mi-im-mi-2026.netlify.app/en/') errors.push(`[entry] og:locale/og:url: ${tag('og:locale')} ${tag('og:url')}`);
    if (!/^https:\/\/mi-im-mi-2026\.netlify\.app\/og-en\.png(\?v=\d+)?$/.test(tag('og:image') ?? '')) errors.push(`[entry] og:image should be og-en.png (${tag('og:image')})`);
    const img = await fetch(`${baseUrl}og-en.png`);
    if (img.status !== 200 || img.headers.get('content-type') !== 'image/png') errors.push(`[entry] og-en.png: HTTP ${img.status} ${img.headers.get('content-type')}`);
    if (/<script(?![^>]*\ssrc=)/.test(html) || /<style|\sstyle=/.test(html)) errors.push('[entry] /en/ has an inline script or style (the CSP allows neither)');
    const roles = 'm=yashar,together,democrats,yisrael-beiteinu&o=joint-list&a=raam,utj';
    const entryCases = [
      ['results with roles', `#results?${roles}&l=en`, 'results'],
      ['no l= in the link', `#results?${roles}`, 'results'],
      ['pair', '#pair?p=likud,yashar', 'pair'],
      // #57: in results mode /en/ with no fragment opens the government too (polls and hidden: the build view).
      ['no fragment', '', GOV ? 'results' : 'build'],
    ];
    for (const [label, hash, wantView] of entryCases) {
      step(`entry: ${label}`);
      await go(`${baseUrl}en/${hash}`);
      await waitFor(() => evaluate("location.pathname === '/' && document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
      await settle(200);
      const exp = !hash && GOV ? { state: govState(GOV), pair: [] } : parseLocation({ search: '', hash: hash || '#build' }, passedIds);
      const want = locationFor(ctx, exp.state, wantView, '', 'en', wantView === 'pair' ? exp.pair : []);
      const got = await evaluate("JSON.stringify([location.pathname + location.search, location.hash, document.body.dataset.view, document.documentElement.lang])");
      if (got !== JSON.stringify(['/', want, wantView, 'en'])) errors.push(`[entry] /en/${hash} should land on /${want} (${wantView}, en), got ${got}`);
    }
    log(`  ✓ /en/: English head and preview image, no inline code; ${entryCases.length} redirects keep the view, roles and pair`);
  }

  // The government in office (#57). Results mode: bare `/` and `/en/` land on its results, `#results?<its roles>`
  // (&l=en), with no extra history entry. The header, in order: the title, its source, the "build your own" button, the
  // note, then the coalition label and the seats line. The first screen holds the title, the button and the CEC source
  // before the first seat number (390×844, 375×667, 360×740, at 100% and 125% text). The seats card: the CEC line before
  // the count by the lists' seats, the Knesset source before its recorded vote, then the link to #not-computed (it keeps
  // l=en). The lines show whenever the roles match it exactly (any order), go away when a party is added and come back
  // with undo. "Build your own" opens an empty builder with its heading focused, and Back returns to the government. The
  // builder's own button (above the scenarios, outside their disclosure) sets its roles. Only Beyachad's sheet carries
  // the note. Polls and hidden modes: bare `/` is the build view and stays bare, and nothing of this appears anywhere.
  if (sec('gov')) {
    const GOV_SEL = '.gov-head, .gov-vote, .gov-start, .gov-note, [data-act="own"], [data-act="gov-start"]';
    const landed = () => waitFor(() => evaluate("location.pathname === '/' && document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
    const govCount = () => evaluate(`document.querySelectorAll(${JSON.stringify(GOV_SEL)}).length`);
    if (!GOV) {
      if (!GOV_DATA) errors.push('[gov] scenarios.json has no government to check the other modes against');
      const roles = GOV_DATA ? serializeState(ctx, govState(GOV_DATA)) : '';
      for (const [label, path, wantView, wantHash] of [['bare /', '', 'build', ''], ['/en/', 'en/', 'build', '#build?l=en'], ['its roles', `#results${roles}`, 'results', null], ['method', '#method', 'method', null]]) {
        step(`gov-${MODE}: ${label}`);
        await go(baseUrl + path);
        await landed();
        await settle(250);
        const got = await evaluate('JSON.stringify([document.body.dataset.view, location.hash])').then(JSON.parse);
        if (got[0] !== wantView || (wantHash != null && got[1] !== wantHash)) errors.push(`[${current}] expected ${wantView} ${wantHash ?? ''}, got ${JSON.stringify(got)}`);
        if (path === '#method') await evaluate(OPEN_GROUPS_JS);
        const n = await govCount();
        if (n) errors.push(`[${current}] ${n} government line(s), button(s) or note(s) shown outside results mode`);
        const body = await evaluate('document.body.innerText');
        for (const t of [S.method.defaultRule, S.gov.protocol, S.gov.own, S.gov.bySeats]) if (body.includes(t)) errors.push(`[${current}] shows "${t}" outside results mode`);
        if (path === '#results' + roles) {
          // The government's roles in polls mode are a coalition like any other: the verdict stays "הייתה זוכה" (or not).
          const verdict = await evaluate("document.querySelector('#results-coalition .verdict')?.innerText.replace(/\\s+/g, ' ').trim() ?? null");
          if (SEATS_HIDDEN ? verdict !== null : ![`✓ ${S.seats.approved}`, `✕ ${S.seats.rejected}`].includes(verdict)) errors.push(`[${current}] the verdict outside results mode should be ${SEATS_HIDDEN ? 'absent' : `"${S.seats.approved}" or "${S.seats.rejected}"`}, got ${JSON.stringify(verdict)}`);
          await evaluate("document.querySelector('.party-btn[data-id=\"together\"]')?.click()");
          await settle(300);
          if (await evaluate("document.querySelector('#sheet .gov-note') !== null")) errors.push(`[${current}] Beyachad's sheet shows the government note outside results mode`);
          await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
        }
      }
      log(`  ✓ gov (${MODE}): bare / and /en/ stay on the build view; no government line, button or note anywhere`);
    } else {
      const g = GOV;
      const st = govState(g);
      const want = (l) => locationFor(ctx, st, 'results', '', l);
      const loc = (x, l) => (l === 'en' ? { ...x, ...x.en } : x);
      const srcLine = (T, sources, l) => `${T.presets.sourcesLabel(sources.length)} ${sources.map((x) => loc(x, l)).map((x) => `${x.outlet}, ${T.presets.shortDate(x.date)}`).join(' · ')}`;
      const fill = (text, l) => text.replace(/\{party:([^}]*)\}/g, (_, id) => posCtx[l].byId.get(id).name);
      const landing = (l) => `${baseUrl}${l === 'en' ? 'en/' : ''}`;
      for (const l of ['he', 'en']) {
        const T = l === 'he' ? S : EN;
        await setSize(SIZES[0]);
        // The landing writes its URL with replaceState (and /en/ redirects with location.replace): the entry before it is
        // still the about:blank go() loads first, so one Back leaves the site. Read from the browser's own history, since
        // a Back run inside the page destroys the context the call waits on.
        step(`gov-landing-${l}`);
        await go(landing(l));
        await landed();
        await settle(250);
        const nav = await c.send('Page.getNavigationHistory');
        const before = nav.entries[nav.currentIndex - 1]?.url;
        if (before !== 'about:blank') errors.push(`[${current}] the landing added a history entry: before ${nav.entries[nav.currentIndex].url} comes ${before ?? 'nothing'}, not about:blank`);
        const got = await evaluate('JSON.stringify([location.pathname + location.search, location.hash, document.body.dataset.view, document.documentElement.lang])').then(JSON.parse);
        if (JSON.stringify(got) !== JSON.stringify(['/', want(l), 'results', l])) errors.push(`[${current}] ${landing(l).slice(baseUrl.length) || '/'} should land on /${want(l)} (results, ${l}), got ${JSON.stringify(got)}`);
        // The header's order and text.
        const head = await evaluate(`(() => { const q = (s) => document.querySelector('#results-coalition ' + s);
          // #73: the note after the seats lines (who is in, the count, the vote and its source first).
          const els = ['.gov-title', '.gov-head > .gov-src', '[data-act="own"]', '[data-key="gov-tracker"]', '.coalition-line', '.seats-compact', '.gov-note'].map(q);
          if (els.some((e) => !e)) return { missing: els.map((e, i) => (e ? '' : i)).join('') };
          const inOrder = els.every((e, i) => !i || (els[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING));
          const t = (e) => e.innerText.replace(/\\s+/g, ' ').trim();
          return { inOrder, texts: [els[0], els[1], els[2], els[3], els[6]].map(t), noteSrc: Boolean(els[6].querySelector('.gov-src a')) }; })()`);
        // The note ends with its own source (inline, so the header stays short on a small phone).
        const wantHead = { inOrder: true, texts: [T.gov.title(g.number, T.fmtDate(g.swornIn)), srcLine(T, g.sources, l), T.gov.own, T.gov.tracker, `${fill(g.notes[0][l], l)} ${srcLine(T, g.notes[0].sources, l)}`], noteSrc: true };
        if (JSON.stringify(head) !== JSON.stringify(wantHead)) errors.push(`[${current}] header: expected ${JSON.stringify(wantHead)}, got ${JSON.stringify(head)}`);
        // The seats card: the CEC line, the count by the lists' seats, the Knesset source, the recorded vote, the link.
        const v = investiture(posCtx[l], st);
        const gv = g.vote;
        const card = await evaluate(`(() => { const c = document.querySelector('#results .seats-card'); if (!c) return 'no card';
          const src = c.querySelector('.seat-src'); const ps = [...c.querySelectorAll('.gov-vote > p')]; if (!src || ps.length !== 4) return 'src ' + Boolean(src) + ', lines ' + ps.length;
          const order = [src, ...ps].every((e, i, a) => !i || (a[i - 1].compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING));
          return JSON.stringify([order, ...ps.map((p) => p.innerText.replace(/\\s+/g, ' ').trim()), ps[3].querySelector('a')?.getAttribute('href')]); })()`);
        const wantCard = JSON.stringify([true, T.gov.computed(v.for, v.against, v.abstain), srcLine(T, g.sources.filter((x) => x.url === gv.url), l),
          T.gov.actual(T.fmtDate(gv.date), gv.for, gv.against, gv.abstained, gv.absent), `${T.gov.notModeled} ›`, '#not-computed']);
        if (card !== wantCard) errors.push(`[${current}] seats card: expected ${wantCard}, got ${card}`);
        // The compact line under the header (#57): "לפי המנדטים: בעד … " with the CEC link, then the recorded vote as a fact
        // with the protocol's link, then the members alone; and the seats card's summary and rows, as for any coalition.
        for (const e of seatsErrors(l, st, await evaluate(SEATS_JS))) errors.push(`[${current}] ${e}`);
        if (l === 'en') { const he = await evaluate(HEBREW_OUTSIDE); if (he) errors.push(`[${current}] Hebrew text outside lang="he": ${he}`); }
        await shoot(SIZES[0], `gov-landing${l === 'en' ? '-en' : ''}.png`);
        // The link to the method page's "not computed" item keeps the language, and lands on it with the count.
        await evaluate("document.querySelector('#results .gov-vote a[href=\"#not-computed\"]').click()");
        await waitFor(() => evaluate("document.body.dataset.view === 'method'"));
        await settle(250);
        const nc = await evaluate(`JSON.stringify([location.hash, document.activeElement?.id, document.querySelector('#not-computed')?.closest('details')?.open,
          document.querySelector('#not-computed')?.innerText.replace(/\\s+/g, ' ').trim(), document.querySelector('#not-computed a')?.href])`);
        // Like every in-app link, it keeps the coalition in the fragment (writeUrl), and the language.
        const wantNc = JSON.stringify([locationFor(ctx, st, 'not-computed', '', l), 'not-computed', true,
          `${T.method.notComputed} ${T.gov.defectors(T.fmtDate(gv.date))} (${T.elected.srcLabel}: ${T.gov.protocol}).`, gv.url]);
        if (nc !== wantNc) errors.push(`[${current}] #not-computed: expected ${wantNc}, got ${nc}`);
        if (!(await evaluate(`document.querySelector('#calc')?.innerText.includes(${JSON.stringify(T.method.defaultRule)})`))) errors.push(`[${current}] the method page's default-view rule is missing`);
        // The first screen: the title, the button and the CEC source line (and LEGAL_CHECK: no seat number without it), at
        // every size and text size in both languages (#73: no exemption since the note moved below the seats lines).
        for (const [w, hgt] of [[390, 844], [375, 667], [360, 740]]) {
          for (const pct of [100, 125]) {
            const need = ['#results-coalition .gov-title', '#results-coalition [data-act="own"]', '#results-coalition [data-key="gov-tracker"]', `#results-coalition .seats-compact a[href="${meta.resultsSourceUrl}"]`];
            step(`gov-first-screen-${l}@${w}x${hgt}-${pct}%`);
            await setSize({ width: w, height: hgt, mobile: true, dpr: 2 });
            await go(landing(l));
            await landed();
            await evaluate(ENLARGE(pct));
            await settle(250);
            const fit = await evaluate(`(() => { window.scrollTo(0, 0); const on = (s) => { const e = document.querySelector(s); if (!e) return s + ' missing'; const r = e.getBoundingClientRect();
              return r.top >= 0 && r.bottom <= innerHeight ? '' : s + ' at ' + Math.round(r.top) + '–' + Math.round(r.bottom); };
              return ${JSON.stringify(need)}.map(on).filter(Boolean).join(', '); })()`);
            if (fit) errors.push(`[${current}] not on the first screen (${hgt}px): ${fit}`);
            const legalBad = await evaluate(LEGAL_CHECK);
            if (legalBad) errors.push(`[${current}] seat numbers visible without their source line (${legalBad})`);
            if (await evaluate('(document.documentElement.scrollWidth > window.innerWidth + 1 || window.innerWidth > screen.width)')) errors.push(`[${current}] horizontal page overflow`);
          }
        }
        await setSize(SIZES[0]);
        // "Build your own": an empty builder, its heading focused; Back returns to the government.
        step(`gov-own-${l}`);
        await go(landing(l));
        await landed();
        await evaluate("document.querySelector('[data-act=\"own\"]').click()");
        await waitFor(() => evaluate("document.body.dataset.view === 'build'"));
        await settle(250);
        const own = await evaluate("JSON.stringify([location.hash, document.querySelectorAll('#builder [aria-checked=\"true\"]').length, document.activeElement?.id])");
        if (own !== JSON.stringify([`#build${l === 'en' ? '?l=en' : ''}`, 0, 'builder-title'])) errors.push(`[${current}] "build your own" should open an empty builder with its heading focused, got ${own}`);
        await evaluate('history.back()');
        await waitFor(() => evaluate("document.body.dataset.view === 'results'"));
        await settle(250);
        const back = await evaluate("JSON.stringify([location.hash, document.querySelector('#results-coalition .gov-head') !== null])");
        if (back !== JSON.stringify([want(l), true])) errors.push(`[${current}] Back from the builder should return to the government, got ${back}`);
      }
      // The roles in any order show the lines; adding a party hides them, undo brings them back.
      step('gov-roles');
      const shuffled = `#results?a=${g.abstainers.join(',')}&o=${g.supporters.join(',')}&m=${[...g.members].reverse().join(',')}`;
      await go(baseUrl + shuffled);
      await landed();
      await settle(250);
      if (await evaluate('location.hash') !== want('he') || !(await evaluate("document.querySelector('#results-coalition .gov-head') !== null"))) errors.push(`[${current}] a link with the government's roles in another order should show its lines on /${want('he')}`);
      // The results view's lines: the header (title, source, button, note) and the seats card's two counts. The builder's
      // own button stays in the (hidden) build view whatever the roles, so it is not counted here.
      const GOV_LINES = "document.querySelectorAll('#results-coalition .gov-head, #results-coalition [data-act=\"own\"], #results-coalition .gov-note, #results .gov-vote').length";
      const linesBefore = await evaluate(GOV_LINES);
      if (linesBefore !== 4) errors.push(`[${current}] expected the header, its button, its note and the seats card's lines (4), got ${linesBefore}`);
      await evaluate("document.querySelector('#results [data-act=\"complete\"]').click()");
      await settle(300);
      const linesAdded = await evaluate(GOV_LINES);
      const addedM = (stateParams(await evaluate('location.hash')).get('m') ?? '').split(',');
      if (linesAdded || addedM.length <= g.members.length || !g.members.every((id) => addedM.includes(id))) errors.push(`[${current}] the government lines should go away when a party is added (${linesAdded} left, ${await evaluate('location.hash')})`);
      await evaluate("document.querySelector('[data-act=\"undo\"]').click()");
      await settle(300);
      if (await evaluate(GOV_LINES) !== linesBefore) errors.push(`[${current}] undo should bring the government lines back`);
      // The builder's button: above the scenarios, outside their disclosure, with its source; it sets the roles.
      step('gov-builder');
      for (const l of ['he', 'en']) {
        const T = l === 'he' ? S : EN;
        await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
        await ready();
        const b = await evaluate(`(() => { const s = document.querySelector('#presets .gov-start'); const d = document.querySelector('#presets details.start-from'); if (!s || !d) return 'missing';
          return JSON.stringify([s.querySelector('[data-act="gov-start"]').innerText.trim(), s.querySelector('.scen-src').innerText.replace(/\\s+/g, ' ').trim(),
            Boolean(s.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING), d.contains(s)]); })()`);
        const wantB = JSON.stringify([T.gov.startFrom(T.fmtDate(g.swornIn)), srcLine(T, g.sources, l), true, false]);
        if (b !== wantB) errors.push(`[${current}] builder button (${l}): expected ${wantB}, got ${b}`);
        await evaluate("document.querySelector('[data-act=\"gov-start\"]').click()");
        await settle(300);
        if (await evaluate('location.hash') !== locationFor(ctx, st, 'build', '', l)) errors.push(`[${current}] the builder's government button (${l}) should set its roles, got ${await evaluate('location.hash')}`);
      }
      // Beyachad's sheet has the note under its main line; no other party's sheet has it.
      step('gov-sheets');
      const noted = new Set(g.notes.map((n) => n.party));
      const sheetNote = async (pid) => {
        await settle(250);
        // The click opened this party's own sheet (a closed sheet keeps the last party's content).
        const opened = await evaluate("JSON.stringify([document.querySelector('#sheet').open, document.querySelector('#sheet h2')?.innerText.trim() ?? null])");
        const wantName = posCtx.he.byId.get(pid).name;
        if (!JSON.parse(opened)[0] || !String(JSON.parse(opened)[1]).includes(wantName)) {
          errors.push(`[${current}] ${pid}: its sheet did not open (got ${opened})`);
          await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
          return;
        }
        const r = await evaluate("JSON.stringify([...document.querySelectorAll('#sheet .gov-note')].map((e) => [e.innerText.replace(/\\s+/g, ' ').trim(), e.previousElementSibling?.classList.contains('party-main')]))");
        const wantR = noted.has(pid) ? JSON.stringify(g.notes.filter((n) => n.party === pid).map((n) => [`${fill(n.he, 'he')} ${srcLine(S, n.sources, 'he')}`, true])) : '[]';
        if (r !== wantR) errors.push(`[${current}] ${pid}: sheet note expected ${wantR}, got ${r}`);
        await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
      };
      // The matrix has a row (and a sheet button) for each member only: open every passed list from a results view where
      // all of them are members. The note follows the party, not the roles shown.
      await go(`${baseUrl}#results?m=${passedIds.join(',')}`);
      await landed();
      for (const pid of passedIds) {
        await evaluate(`document.querySelector('#matrix .party-btn[data-id="${pid}"]')?.click()`);
        await sheetNote(pid);
      }
      for (const pid of ctx.parties.filter((x) => !ctx.passed(x.id)).map((x) => x.id)) {
        await go(`${baseUrl}#build`);
        await waitFor(() => evaluate(`document.querySelector('details.below [data-id="${pid}"]') !== null`));
        await evaluate(`document.querySelector('details.below').open = true; document.querySelector('details.below [data-id="${pid}"]').click()`);
        await sheetNote(pid);
      }
      log(`  ✓ gov: / and /en/ land on the 38th government (history unchanged), header order and text, the seats card's two counts with their sources, #not-computed, the first screen at 3 sizes × 100/125%, "build your own" and Back, roles in any order, add and undo, the builder's button, the note on ${noted.size} of ${ctx.parties.length} party sheets`);
    }
  }

  // English (#3): every case again with l=en (old-format links are Hebrew-only). The Hebrew pass covers the logic; this
  // one checks the language: lang/dir and title, the translation notice, no Hebrew outside lang="he", the source line
  // before the seats, the same investiture numbers, and links that keep l=en.
  const withLang = (suffix) => { const { search, hash } = splitSuffix(suffix); const h = hash || '#build'; return `${search}${h}${h.includes('?') ? '&' : '?'}l=en`; };
  const enCases = cases.filter(([, suffix]) => !isLegacy(suffix)).map(([name, suffix, v]) => [name, withLang(suffix), v]);
  const EN_SRC = RESULTS ? meta.en.resultsStatus : legal;
  const EN_POLL_TEXT = /\bseats?\b|\bpolls?\b|at the threshold|of 61|\(61\+\)|≈\d/i;
  if (sec('en-views')) for (const z2 of VIEW_SIZES) {
    await setSize(z2);
    for (const [name, suffix, expectView] of enCases) {
      step(`en-${name}@${z2.width}`);
      await go(baseUrl + suffix);
      await waitFor(() => evaluate("document.body.dataset.view !== undefined && document.querySelector('#footer')?.children.length > 0"));
      await settle(250);
      const page = await evaluate(`JSON.stringify({ view: document.body.dataset.view, lang: document.documentElement.lang, dir: document.documentElement.dir, title: document.title,
        note: document.querySelector('#lang-note').hidden ? '' : document.querySelector('#lang-note').innerText.trim(), url: location.search + location.hash,
        overflow: (document.documentElement.scrollWidth > window.innerWidth + 1 || window.innerWidth > screen.width) })`).then(JSON.parse);
      if (page.view !== expectView) errors.push(`[${current}] expected view "${expectView}", got "${page.view}"`);
      if (page.lang !== 'en' || page.dir !== 'ltr') errors.push(`[${current}] expected lang=en dir=ltr, got ${page.lang}/${page.dir}`);
      if (page.title !== EN.pageTitle) errors.push(`[${current}] <title> should be "${EN.pageTitle}", got "${page.title}"`);
      if (page.note !== EN.translatedNote) errors.push(`[${current}] the translation notice is missing (${page.note})`);
      if (page.overflow) errors.push(`[${current}] horizontal page overflow`);
      const exp = parseLocation(splitSuffix(suffix), passedIds);
      const token = ROUTE_TOKENS.includes(exp.route) ? exp.route : expectView;
      const wantUrl = locationFor(ctx, exp.state, token, exp.search, 'en');
      if (page.url !== wantUrl) errors.push(`[${current}] URL should settle on "${wantUrl}", got "${page.url}"`);
      if (expectView === 'method') {
        const bad = await evaluate(methodLinkErrors(exp.route === 'method' ? null : exp.route, z2.height));
        if (bad) errors.push(`[${current}] method page: ${bad}`);
        await evaluate(OPEN_GROUPS_JS);
      }
      const hebrew = await evaluate(HEBREW_OUTSIDE);
      if (hebrew) errors.push(`[${current}] Hebrew text outside lang="he" (untranslated?): ${hebrew}`);
      const entity = await evaluate(ENTITY_JS);
      if (entity) errors.push(`[${current}] an HTML entity shown as text (escaped twice?): ${entity}`);
      const sw = await evaluate(SWITCH_CHECK('en'));
      if (sw !== 'ok') errors.push(`[${current}] language switch: ${sw}`);
      if (expectView === 'method') {
        for (const e of downloadErrors('en', await evaluate(DOWNLOAD_JS))) errors.push(`[${current}] download: ${e}`);
        for (const e of powerErrors('en', await evaluate(POWER_JS))) errors.push(`[${current}] power: ${e}`);
        await waitFor(() => evaluate("document.querySelectorAll('#changes-list li').length > 0")).catch(() => {});
        for (const e of changesErrors('en', await evaluate(CHANGES_JS))) errors.push(`[${current}] changes: ${e}`);
        for (const e of updatedErrors('en', await evaluate(UPDATED_JS))) errors.push(`[${current}] updated date: ${e}`);
        // The list loads after the first check for Hebrew, so check again now that it is there.
        const late = await evaluate(HEBREW_OUTSIDE);
        if (late) errors.push(`[${current}] Hebrew text outside lang="he" in the changes list: ${late}`);
      }
      if (SEATS_HIDDEN) {
        const seatText = await evaluate(`(document.body.innerText.match(${EN_POLL_TEXT}) || [])[0] || ''`);
        if (seatText) errors.push(`[${current}] showSeats is off but poll-derived text is visible: "${seatText}"`);
      } else if (expectView === 'build') {
        const box = await evaluate(`(() => { const b = document.querySelector('#builder .seats-box'); if (!b) return 'missing box'; if (!b.innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(EN_SRC)})) return 'source line missing';
          const l = b.querySelector('${SRC_SEL}'), sl = b.querySelector('.seats-line'); return l.compareDocumentPosition(sl) & Node.DOCUMENT_POSITION_FOLLOWING ? 'ok' : 'source line must come before the numbers'; })()`);
        if (box !== 'ok') errors.push(`[${current}] seats box: ${box}`);
      }
      if (expectView === 'results' && !SEATS_HIDDEN && members_in_url(suffix) && /[?&][oa]=/.test(suffix)) {
        const vote = await evaluate(`(() => { const b = document.querySelector('#results-coalition .seats-compact'); if (!b) return 'no compact line'; const t = b.innerText.replace(/\\s+/g, ' ');
          const m = t.match(/For ≈?(\\d+) · Against ≈?(\\d+) · Abstaining ≈?(\\d+)/); return m ? m.slice(1).join(',') : 'vote line missing'; })()`);
        if (!/^\d+,\d+,\d+$/.test(vote)) errors.push(`[${current}] investiture: ${vote}`);
        if (RESULTS && name === 'results-roles' && vote !== '59,46,15') errors.push(`[${current}] expected For 59 · Against 46 · Abstaining 15, got ${vote}`);
      }
      if (expectView === 'results') {
        const wa = await evaluate("document.querySelector('#results a[href^=\"https://wa.me/\"]')?.href || ''");
        // English share links go through the /en/ entry page (#21).
        const wantShare = `${baseUrl}en/` + locationFor(ctx, exp.state, 'results', '', 'en');
        const text = wa ? new URL(wa).searchParams.get('text') : '';
        if (wa && (!text.endsWith(`\n${wantShare}`) || !text.startsWith('The coalition I built: '))) errors.push(`[${current}] English WhatsApp text should start "The coalition I built:" and end with ${wantShare} (${text})`);
        {
          const got = await evaluate(SEATS_JS);
          for (const e of seatsErrors('en', exp.state, got)) errors.push(`[${current}] English: ${e}`);
          if (RESULTS && name === 'results-scenario-arab' && !got.card?.rows?.includes("If Ra'am votes against: 59 vs 61 · no majority")) errors.push(`[${current}] expected "If Ra'am votes against: 59 vs 61 · no majority"`);
          if (RESULTS && name === 'results-ref' && got.compact?.[0] !== '67 seats · 6 above a majority (source: Central Elections Committee)') errors.push(`[${current}] expected "67 seats · 6 above a majority (source: Central Elections Committee)", got ${got.compact?.[0]}`);
          if (RESULTS && name === 'results-61' && got.compact?.[0] !== '61 seats · exactly a majority (source: Central Elections Committee)') errors.push(`[${current}] expected exactly a majority, got ${got.compact?.[0]}`);
        }
        if (exp.state.members.length) for (const e of cardErrors('en', exp.state, await evaluate(CARD_JS))) errors.push(`[${current}] English: ${e}`);
        for (const e of gapTagErrors('en', exp.state, await evaluate(GAPTAGS_JS))) errors.push(`[${current}] English: ${e}`);
        if (exp.state.members.length >= 2) {
          const got = await evaluate(REDLINES_JS);
          const want = redLinesText('en', exp.state.members);
          if (got !== want) errors.push(`[${current}] English red-line line should be "${want}", got "${got}"`);
        }
        if (wa) {
          const want = shareTextFor('en', exp.state);
          if (!text.startsWith(`${want}\n`)) errors.push(`[${current}] English share text should be "${want}", got "${text}"`);
        }
      }
      await shoot(z2, `${name}-${z2.tag}-en.png`);
    }
    log(`  ✓ English, ${z2.width}px: ${enCases.length} views`);
  }

  // English interactions at phone width: the toggle (both ways, keeping the coalition, the view and focus), a nav link,
  // a pasted English link, and cell sheets with quotes in Hebrew and Arabic.
  if (sec('en-interaction')) {
    await setSize(SIZES[0]);
    step('en-interaction@390');
    await go(`${baseUrl}#results?m=likud,yashar`);
    await waitFor(() => evaluate("document.body.dataset.view === 'results'"));
    await evaluate('window.smokeSameDoc = true');
    const state = () => evaluate("JSON.stringify([document.documentElement.lang, location.hash, document.activeElement?.dataset?.key || '', document.querySelector('#results-coalition').innerText.includes(" + JSON.stringify(parties.find((p) => p.id === 'likud').en.name) + "), window.smokeSameDoc === true])");
    for (const z3 of SIZES) {
      await setSize(z3);
      const sw = await evaluate(SWITCH_CHECK('he'));
      if (sw !== 'ok') errors.push(`[${current}] Hebrew language switch at ${z3.width}: ${sw}`);
    }
    await setSize(SIZES[0]);
    await evaluate("document.querySelector('#lang-switch button').focus(); document.querySelector('#lang-switch button').click()");
    await settle(300);
    if (await state() !== JSON.stringify(['en', `#results${qsOf(['likud', 'yashar'])}&l=en`, 'lang-switch', true, true])) errors.push(`[${current}] the toggle should switch to English in place, keeping the coalition and focus (${await state()})`);
    await evaluate("document.querySelector('#nav-method').click()");
    await settle(300);
    if ((await evaluate('location.hash')) !== `#method${qsOf(['likud', 'yashar'])}&l=en`) errors.push(`[${current}] a nav link should keep l=en (${await evaluate('location.hash')})`);
    await evaluate("history.back()");
    await settle(300);
    await evaluate("document.querySelector('#lang-switch button').click()");
    await settle(300);
    if ((await evaluate("document.documentElement.lang + location.hash")) !== `he#results${qsOf(['likud', 'yashar'])}`) errors.push(`[${current}] the toggle should switch back to Hebrew and drop l= (${await evaluate('location.hash')})`);
    await evaluate("location.hash = '#results?m=together,democrats&l=en'");
    await settle(400);
    const pastedEn = await evaluate("JSON.stringify([document.documentElement.lang, document.querySelector('#results-coalition').innerText, window.smokeSameDoc === true])");
    if (!pastedEn.startsWith('["en",') || !pastedEn.includes('Beyachad') || !pastedEn.endsWith('true]')) errors.push(`[${current}] a pasted English link should switch the language and coalition without a reload (${pastedEn})`);
    for (const [m, pid, tid, ql] of [['yashar,likud', 'yashar', 'draft', 'he'], ['likud,raam', 'raam', 'palestinian', 'ar']]) {
      await go(`${baseUrl}#results?m=${m}&l=en`);
      await waitFor(() => evaluate("document.querySelector('[data-act=\"cell\"]') !== null"));
      await evaluate(`document.querySelector('[data-act="cell"][data-party="${pid}"][data-topic="${tid}"]').click()`);
      await settle(300);
      const sheet = await evaluate(`(() => { const s = document.querySelector('#sheet'); if (!s.open) return 'not open';
        const q = s.querySelector('blockquote .q-text'); const t = s.querySelector('blockquote .q-trans'); const mail = s.querySelector('.correction a')?.href ?? '';
        return JSON.stringify([q?.lang, t?.innerText.endsWith(${JSON.stringify(EN.sheet.siteTranslation)}), new URL(mail).searchParams.get('subject')?.startsWith('Correction: ')]); })()`);
      if (sheet !== JSON.stringify([ql, true, true])) errors.push(`[${current}] ${pid}|${tid} sheet: the quote must stay in its language (${ql}) with the site's translation and an English correction mail (${sheet})`);
      const hebrew = await evaluate(HEBREW_OUTSIDE);
      if (hebrew) errors.push(`[${current}] ${pid}|${tid} sheet: Hebrew text outside lang="he": ${hebrew}`);
    }
    log('  ✓ English interactions');
  }

  // Pair view (#23), every mode, both languages, at 360, 375 and 390: the build view's entry opens #pair with focus on its
  // heading; two pickers that never offer the same party twice; all topics in topic order with the summary, the 🚩 tags
  // and a null cell's dated note; no seat numbers; no horizontal scroll with every row open; a share link carrying the
  // pair and the language only. Then: a fresh load of that link, p=x,x, the coalition kept around the view, the
  // toggle, lists under the threshold (results) and the soft-linked note (polls only).
  if (sec('pair')) {
    const nameIn = (lng, id) => posCtx[lng].byId.get(id).name;
    const pairWant = (lng, a, b) => {
      const T = lng === 'he' ? S : EN;
      const s = pairSummary(posCtx[lng], a, b);
      const sum = T.pair.summary(s.counts.AGREE, s.counts.MINOR, s.counts.MAJOR, s.counts.CLASH, s.n);
      return { sum, share: T.pair.shareText(nameIn(lng, a), nameIn(lng, b), sum) };
    };
    const pick = (slot, id) => evaluate(`(() => { const s = document.querySelector('#pair-view [data-act="pair-pick"][data-slot="${slot}"]');
      s.focus(); s.value = ${JSON.stringify(id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const options = (slot) => evaluate(`[...document.querySelectorAll('#pair-view [data-slot="${slot}"] option')].map((o) => o.value).filter(Boolean)`);
    const allIds = ctx.parties.map((p) => p.id);
    const orderedIds = [...passedIds, ...allIds.filter((id) => !passedIds.includes(id))];
    const [A, B] = ['utj', 'yisrael-beiteinu'];
    const draftIdx = topics.findIndex((t) => t.id === 'draft');
    const nullTopics = topics.filter((t) => loadData().positions.find((p) => p.partyId === A && p.topicId === t.id)?.position == null).map((t) => t.id);
    let n = 0;
    for (const w of [360, 375, 390]) {
      const zp = { tag: `p${w}`, width: w, height: w === 375 ? 667 : 800, mobile: true, dpr: 2 };
      await setSize(zp);
      for (const lng of ['he', 'en']) {
        const T = lng === 'he' ? S : EN;
        const L = lng === 'en' ? 'l=en' : '';
        step(`pair-${lng}@${w}`);
        await go(`${baseUrl}${L ? `#build?${L}` : HOME}`);
        await ready();
        const entry = await evaluate(`(() => { const a = document.querySelector('#tasks a[href="#pair"]'); if (!a) return 'missing';
          const r = a.closest('.task').getBoundingClientRect(); return r.height >= 44 ? a.innerText.trim() : 'under 44px'; })()`);
        if (entry !== T.home.pair) errors.push(`[${current}] entry on the build view: expected "${T.home.pair}", got "${entry}"`);
        await evaluate("document.querySelector('#tasks a[href=\"#pair\"]').click()");
        await waitFor(() => evaluate("document.body.dataset.view === 'pair'"));
        await settle(200);
        const opened = await evaluate("JSON.stringify([location.hash, document.activeElement?.id, document.querySelector('#pair-view .empty')?.innerText.trim()])");
        if (opened !== JSON.stringify([`#pair${L ? `?${L}` : ''}`, 'pair-title', T.pair.pickBoth])) errors.push(`[${current}] opening the pair view: ${opened}`);
        if (JSON.stringify(await options(0)) !== JSON.stringify(orderedIds)) errors.push(`[${current}] picker order: ${await options(0)}`);
        await pick(0, A);
        await settle(150);
        await pick(1, B);
        await settle(250);
        const want = pairWant(lng, A, B);
        const got = await evaluate(`JSON.stringify({ hash: location.hash, focus: document.activeElement?.dataset?.key, rows: document.querySelectorAll('#pair-view .pair-row').length,
          topicsInOrder: [...document.querySelectorAll('#pair-view .pair-topic')].map((e) => e.innerText.trim()),
          sum: document.querySelector('#pair-view .pair > .muted')?.innerText.trim(),
          redTags: document.querySelectorAll('#pair-view .pair-row')[${draftIdx}]?.querySelectorAll('summary .tag-red').length })`).then(JSON.parse);
        const wantGot = { hash: `#pair?p=${A},${B}${L ? `&${L}` : ''}`, focus: 'pair-pick-1', rows: topics.length, topicsInOrder: posCtx[lng].topics.map((t) => t.name), sum: want.sum, redTags: 2 };
        if (JSON.stringify(got) !== JSON.stringify(wantGot)) errors.push(`[${current}] pair view: expected ${JSON.stringify(wantGot)}, got ${JSON.stringify(got)}`);
        if ((await options(0)).includes(B) || (await options(1)).includes(A)) errors.push(`[${current}] a picker offers the party already picked in the other one`);
        // Every row open: the null cells say so and show their dated note; nothing overflows the page.
        await evaluate("document.querySelectorAll('#pair-view details').forEach((d) => { d.open = true; })");
        await settle(150);
        for (const tid of nullTopics) {
          const i = topics.findIndex((t) => t.id === tid);
          const p = posCtx[lng].idx.get(`${A}|${tid}`);
          const row = await evaluate(`(() => { const r = document.querySelectorAll('#pair-view .pair-row')[${i}]; return JSON.stringify([r.querySelector('summary .lv-NONE') !== null, r.querySelector('.pair-detail').innerText.replace(/\\s+/g, ' ').includes(${JSON.stringify(p.summary.replace(/\s+/g, ' ').slice(-60))})]); })()`);
          if (row !== '[true,true]') errors.push(`[${current}] ${A}|${tid}: the null cell must read "${T.levels.NONE.label}" and show what was found (${row})`);
        }
        if (lng === 'he' && !(await evaluate("document.querySelector('#pair-view').innerText.includes('במצע יהדות התורה מ-1999 נכתב')"))) errors.push(`[${current}] the dated note from the 1999 platform is missing`);
        const view = await evaluate(`(() => { const v = document.querySelector('#view-pair').cloneNode(true); v.querySelectorAll('.pair-detail, .pair-sum').forEach((e) => e.remove());
          const t = v.textContent; return JSON.stringify([(document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width), /מנדט|\\bseats?\\b/i.test(t), document.querySelector('#bar').hidden]); })()`);
        if (view !== '[false,false,true]') errors.push(`[${current}] [overflow, seat text, bar shown] should be [false,false,true]: ${view}`);
        if (lng === 'en') { const he = await evaluate(HEBREW_OUTSIDE); if (he) errors.push(`[${current}] Hebrew text outside lang="he": ${he}`); }
        // English share links go through the /en/ entry page (#21); the fresh load below follows its redirect.
        const shareUrl = `${baseUrl}${L ? 'en/' : ''}#pair?p=${A},${B}${L ? `&${L}` : ''}`;
        const wa = await evaluate("document.querySelector('#pair-view a[href^=\"https://wa.me/\"]')?.href || ''");
        const waText = wa ? new URL(wa).searchParams.get('text') : '';
        if (waText !== `${want.share}\n${shareUrl}`) errors.push(`[${current}] WhatsApp text should be "${want.share}\\n${shareUrl}", got "${waText}"`);
        await shoot(zp, `pair-${zp.tag}${lng === 'en' ? '-en' : ''}.png`);
        // A fresh load of the shared link shows the same pair.
        await go(shareUrl);
        await waitFor(() => evaluate("document.querySelectorAll('#pair-view .pair-row').length > 0"));
        const fresh = await evaluate("JSON.stringify([document.documentElement.lang, location.hash, [...document.querySelectorAll('#pair-view select')].map((s) => s.value), document.querySelector('#pair-view .pair > .muted')?.innerText.trim()])");
        if (fresh !== JSON.stringify([lng, `#pair?p=${A},${B}${L ? `&${L}` : ''}`, [A, B], want.sum])) errors.push(`[${current}] the shared link should open the same pair: ${fresh}`);
        n++;
      }
    }
    await setSize(SIZES[0]);
    step('pair-edges@390');
    // The same party twice is one; the second picker is empty and does not offer it.
    await go(`${baseUrl}#pair?p=likud,likud`);
    await waitFor(() => evaluate("document.body.dataset.view === 'pair' && document.querySelector('#pair-view select') !== null"));
    const twice = await evaluate("JSON.stringify([location.hash, [...document.querySelectorAll('#pair-view select')].map((s) => s.value), document.querySelector('#pair-view .pair-row') === null])");
    if (twice !== JSON.stringify(['#pair?p=likud', ['likud', ''], true]) || (await options(1)).includes('likud')) errors.push(`[${current}] p=likud,likud should settle on one party: ${twice}`);
    // The coalition stays in the fragment around the view, but never rides in the share link.
    await go(`${baseUrl}#build?m=likud,yashar`);
    await ready();
    await evaluate("document.querySelector('#tasks a[href=\"#pair\"]').click()");
    await waitFor(() => evaluate("document.body.dataset.view === 'pair'"));
    await pick(0, A);
    await pick(1, B);
    await settle(200);
    const kept = await evaluate("JSON.stringify([location.hash, new URL(document.querySelector('#pair-view a[href^=\"https://wa.me/\"]').href).searchParams.get('text').split('\\n')[1]])");
    if (kept !== JSON.stringify([`#pair${serializeState(ctx, { base: null, members: ['likud', 'yashar'] })}&p=${A},${B}`, `${baseUrl}#pair?p=${A},${B}`])) errors.push(`[${current}] coalition around the pair view: ${kept}`);
    // The toggle keeps the view and the pair; the back link returns to the builder with the coalition.
    await evaluate("document.querySelector('#lang-switch button').click()");
    await settle(300);
    const toggled = await evaluate("JSON.stringify([document.documentElement.lang, location.hash, document.querySelectorAll('#pair-view .pair-row').length])");
    if (toggled !== JSON.stringify(['en', `#pair${serializeState(ctx, { base: null, members: ['likud', 'yashar'] })}&p=${A},${B}&l=en`, topics.length])) errors.push(`[${current}] the toggle on the pair view: ${toggled}`);
    await evaluate("document.querySelector('#pair-view a.back').click()");
    await settle(300);
    const backTo = await evaluate("JSON.stringify([document.body.dataset.view, location.hash, document.querySelectorAll('#builder .prow.is-on').length])");
    if (backTo !== JSON.stringify(['build', `#build${serializeState(ctx, { base: null, members: ['likud', 'yashar'] })}&l=en`, 2])) errors.push(`[${current}] back to the builder: ${backTo}`);
    // Lists under the threshold: their own labelled group (results); a clash made by a red line explains itself.
    const below = allIds.filter((id) => !passedIds.includes(id));
    for (const lng of ['he', 'en']) {
      const T = lng === 'he' ? S : EN;
      step(`pair-edges-${lng}@390`);
      await go(`${baseUrl}#pair?p=amcha-yisrael,likud${lng === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.querySelectorAll('#pair-view .pair-row').length > 0"));
      const group = await evaluate("JSON.stringify([...document.querySelectorAll('#pair-view [data-slot=\"1\"] optgroup')].map((g) => [g.label, [...g.querySelectorAll('option')].map((o) => o.value)]))");
      const wantGroup = below.filter((id) => id !== 'amcha-yisrael').length ? [[T.elected.belowTitle, below.filter((id) => id !== 'amcha-yisrael')]] : [];
      if (group !== JSON.stringify(wantGroup)) errors.push(`[${current}] below-threshold group: expected ${JSON.stringify(wantGroup)}, got ${group}`);
      const note = await evaluate(`document.querySelectorAll('#pair-view .pair-row')[${draftIdx}].querySelector('.pair-detail').textContent.replace(/\\s+/g, ' ').includes(${JSON.stringify(T.sheet.redByLine(nameIn(lng, 'amcha-yisrael')))})`);
      if (!note) errors.push(`[${current}] the red-line note is missing from the draft row`);
      // הציונות הדתית / זהות: the soft-link note in polls mode only (with results they are separate parties).
      await go(`${baseUrl}#pair?p=religious-zionism,zehut${lng === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.querySelectorAll('#pair-view .pair-row').length > 0"));
      const linked = await evaluate("document.querySelector('#pair-view .note-soft')?.innerText.trim() ?? null");
      const wantLinked = RESULTS ? null : T.builder.linkedNote(...['religious-zionism', 'zehut'].sort((a, b) => ctx.order.get(a) - ctx.order.get(b)).map((id) => nameIn(lng, id)));
      if (linked !== wantLinked) errors.push(`[${current}] soft-link note: expected ${JSON.stringify(wantLinked)}, got ${JSON.stringify(linked)}`);
    }
    log(`  ✓ pair view: ${n} runs (360/375/390 × he, en), edge cases`);
  }

  // Task cards (#26): right after the intro, in a fixed order, each title its control (cards 1 and 3 tappable as a whole).
  // First-screen fit (#26), with the purpose line's disclaimer always on screen:
  // - Hebrew: every card fully on screen at 375×667, 375×600 (a phone with real browser chrome) and 390×844.
  // - English: every card at 390×844; at 375×667 the last card's title fully on screen; at 375×600 the first two cards
  //   (English has more fixed text above the cards: the translation notice and longer intro and purpose lines).
  if (sec('tasks')) {
    await c.send('Accessibility.enable');
    const ax = async (sel) => {
      const { root } = await c.send('DOM.getDocument', { depth: 0 });
      const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel });
      if (!nodeId) return null;
      const { nodes } = await c.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
      return { name: nodes[0]?.name?.value ?? '', desc: nodes[0]?.description?.value ?? '' };
    };
    const tap = async (sel) => {
      const pt = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x: pt[0], y: pt[1], button: 'left', clickCount: 1 });
    };
    const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
    const nameIn = (lng, id) => posCtx[lng].byId.get(id).name;
    const nTopics = topics.length;
    const layouts = [
      { w: 375, h: 667, lng: 'he', fit: 'all' }, { w: 375, h: 600, lng: 'he', fit: 'all' }, { w: 390, h: 844, lng: 'he', fit: 'all' }, { w: 360, h: 740, lng: 'he' },
      { w: 390, h: 844, lng: 'en', fit: 'all' }, { w: 375, h: 667, lng: 'en', fit: 'last-title' }, { w: 375, h: 600, lng: 'en', fit: 'first-two' }, { w: 360, h: 740, lng: 'en' },
    ];
    for (const { w, h, lng, fit } of layouts) {
      const T = lng === 'he' ? S : EN;
      const zt = { tag: `t${w}x${h}`, width: w, height: h, mobile: true, dpr: 2 };
      await setSize(zt);
      step(`tasks-${lng}@${w}x${h}`);
      await go(`${baseUrl}${lng === 'en' ? '#build?l=en' : HOME}`);
      await ready();
      await settle(250);
      const want = [[T.home.build, T.home.buildLine(nTopics)], ...(RESULTS ? [[T.home.closest, T.home.closestLine]] : []), [T.home.pair, T.home.pairLine(nTopics)]];
      const got = await evaluate(`JSON.stringify({ h2: document.querySelector('#tasks h2')?.innerText.trim(), intro: [document.querySelector('#intro').tagName, document.querySelector('#intro').innerText.trim()],
        cards: [...document.querySelectorAll('#tasks .task')].map((t) => [t.querySelector('.task-title').innerText.trim(), t.querySelector('.task-line').innerText.trim()]),
        after: document.querySelector('#purpose').compareDocumentPosition(document.querySelector('#tasks')) & Node.DOCUMENT_POSITION_FOLLOWING,
        jump: [document.querySelector('[data-key="home-build"] .task-jump')?.textContent, document.querySelector('[data-key="home-build"] svg') === null],
        order: [...(document.querySelector('#task-closest-pick')?.closest('.task').children ?? [])].map((e) => e.tagName + (e.classList.contains('task-line') ? '.line' : '')),
        contrast: [document.querySelector('#purpose'), ...document.querySelectorAll('#tasks .task-line')].map((e) => {
          const rgb = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number); const lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          let bgEl = e; while (bgEl && getComputedStyle(bgEl).backgroundColor.match(/[\\d.]+/g)?.[3] === '0') bgEl = bgEl.parentElement;
          const a = lum(getComputedStyle(e).color); const b = lum(getComputedStyle(bgEl ?? document.body).backgroundColor);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5; }).every(Boolean),
        overflow: (document.documentElement.scrollWidth > innerWidth + 1 || innerWidth > screen.width) })`).then(JSON.parse);
      const wantGot = { h2: T.home.title, intro: ['H1', T.buildIntro(nTopics)], cards: want, after: 4, jump: ['↓', true],
        order: RESULTS ? ['LABEL', 'P.line', 'SELECT'] : [], contrast: true, overflow: false };
      if (JSON.stringify(got) !== JSON.stringify(wantGot)) errors.push(`[${current}] cards: expected ${JSON.stringify(wantGot)}, got ${JSON.stringify(got)}`);
      if (fit) {
        const pos = await evaluate(`JSON.stringify({ h: innerHeight, scrollY, cards: [...document.querySelectorAll('#tasks .task')].map((t) => { const r = t.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }),
          lastTitle: (() => { const r = document.querySelector('#tasks .task:last-child .task-title').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; })(),
          purpose: Math.round(document.querySelector('#purpose').getBoundingClientRect().bottom), disclaimer: document.querySelector('#purpose').innerText.trim().endsWith(${JSON.stringify(lng === 'he' ? 'זו לא המלצת הצבעה.' : 'This is not a voting recommendation.')}) })`).then(JSON.parse);
        if (pos.scrollY !== 0) errors.push(`[${current}] first load should be at the top (scrollY ${pos.scrollY})`);
        const on = ([t, b]) => t >= 0 && b <= pos.h;
        const ok = { all: () => pos.cards.every(on), 'first-two': () => pos.cards.slice(0, 2).every(on), 'last-title': () => on(pos.lastTitle) }[fit]();
        if (!ok) errors.push(`[${current}] first screen (${pos.h}px), rule "${fit}": cards ${JSON.stringify(pos.cards)}, last title ${JSON.stringify(pos.lastTitle)}`);
        if (!pos.disclaimer || pos.purpose > pos.h) errors.push(`[${current}] the purpose line with its disclaimer must be on the first screen (ends ${pos.purpose}, disclaimer ${pos.disclaimer})`);
        await shoot(zt, `tasks-${w}x${h}${lng === 'en' ? '-en' : ''}.png`, false);
      }
      if (lng === 'en') { const he = await evaluate(HEBREW_OUTSIDE); if (he) errors.push(`[${current}] Hebrew text outside lang="he": ${he}`); }
      // One accessible name per card control: the title alone; the line is its description.
      for (const [sel, i] of [['#tasks [data-key="home-build"]', 0], ...(RESULTS ? [['#tasks [data-key="closest-pick"]', 1]] : []), ['#tasks [data-key="home-pair"]', want.length - 1]]) {
        const a = await ax(sel);
        if (!a || a.name !== want[i][0] || a.desc !== want[i][1]) errors.push(`[${current}] ${sel}: accessible name/description should be "${want[i][0]}" / "${want[i][1]}", got ${JSON.stringify(a)}`);
      }
      // The promise tracker's card (#74), under the three: its title, its line and its accessible name.
      if (RESULTS) {
        const tr = await evaluate("(() => { const t = document.querySelector('#task-tracker'); return [t.querySelector('.task-title')?.innerText.trim(), t.querySelector('.task-line')?.innerText.trim(), document.querySelector('#tasks').compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING]; })()");
        if (JSON.stringify(tr) !== JSON.stringify([T.home.tracker, T.home.trackerLine, 4])) errors.push(`[${current}] the tracker's card, after the others: ${JSON.stringify(tr)}`);
        const a = await ax('[data-key="home-tracker"]');
        if (!a || a.name !== T.home.tracker || a.desc !== T.home.trackerLine) errors.push(`[${current}] the tracker's card: accessible name/description ${JSON.stringify(a)}`);
      }
      // The cards with a link or a button: the whole card is the target (its line answers a hit), with a visible focus ring around the card.
      for (const k of ['home-build', 'home-pair', ...(RESULTS ? ['home-tracker'] : [])]) {
        await key('Shift', 16); // a key press first, so focus set by script counts as keyboard focus (:focus-visible)
        const r = await evaluate(`(() => { const el = document.querySelector('[data-key="${k}"]'); const card = el.closest('.task'); const line = card.querySelector('.task-line');
          card.scrollIntoView({ block: 'center' }); const lr = line.getBoundingClientRect(); const hit = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
          el.focus(); const st = getComputedStyle(el, '::after'); const cr = card.getBoundingClientRect(); const ok = [el.matches(':focus-visible'), st.outlineStyle, st.outlineWidth, st.position, st.content];
          el.blur(); window.scrollTo(0, 0); return JSON.stringify([hit === el || el.contains(hit), ...ok, cr.height >= 44]); })()`);
        if (r !== JSON.stringify([true, true, 'solid', '3px', 'absolute', '""', true])) errors.push(`[${current}] ${k}: whole-card target and focus ring [hit, focus-visible, outline, width, ::after position, content, ≥44px]: ${r}`);
      }
      // Targets and focus moves, once per language at phone width.
      if (w === 390) {
        const L = lng === 'en' ? '?l=en' : '';
        await go(`${baseUrl}#build${L}`);
        await ready();
        await settle(200);
        const h0 = await evaluate('location.hash');
        await tap('#tasks [data-key="home-build"] + .task-line');
        // A smooth scroll: let it end (settle waits for the scroll to stop), so the check sees where it lands and nothing
        // is still moving when the test scrolls back to the top.
        await settle(1500);
        const reached = await waitFor(() => evaluate("(() => { const r = document.querySelector('#builder-title').getBoundingClientRect(); return document.activeElement?.id === 'builder-title' && r.top >= 0 && r.top < 80; })()"), 3000).catch(() => false);
        const hb = await evaluate('JSON.stringify([location.hash, document.querySelector("#builder-title").innerText.trim(), document.body.dataset.view])');
        if (!reached || hb !== JSON.stringify([h0, T.builder.title, 'build'])) errors.push(`[${current}] card 1 should focus the builder heading at the top, URL unchanged (${reached}, ${hb})`);
        if (lng === 'he') await shoot(zt, 'tasks-card1-target-m.png', false);
        await evaluate('window.scrollTo(0, 0)');
        if (RESULTS) {
          await evaluate("(() => { const s = document.querySelector('#tasks [data-act=\"closest-pick\"]'); s.focus(); s.value = 'likud'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
          await settle(300);
          const sheet = await evaluate("JSON.stringify([document.querySelector('#sheet').open, document.querySelector('#sheet h2')?.innerText.trim()])");
          if (sheet !== JSON.stringify([true, T.closest.title(nameIn(lng, 'likud'))])) errors.push(`[${current}] card 2 should open the closest-coalitions sheet: ${sheet}`);
          await key('Escape', 27);
          await settle(250);
          const back = await evaluate("JSON.stringify([document.querySelector('#sheet').open, document.activeElement?.dataset?.key, document.querySelector('#tasks [data-act=\"closest-pick\"]').value])");
          if (back !== JSON.stringify([false, 'closest-pick', ''])) errors.push(`[${current}] closing the sheet should return focus to the card 2 picker, reset: ${back}`);
        }
        await tap('#tasks [data-key="home-pair"] + .task-line');
        await waitFor(() => evaluate("document.body.dataset.view === 'pair'"));
        await settle(200);
        const pv = await evaluate('JSON.stringify([location.hash, document.activeElement?.id])');
        if (pv !== JSON.stringify([`#pair${L}`, 'pair-title'])) errors.push(`[${current}] card 3 should open #pair${L} with focus on its heading: ${pv}`);
        await evaluate('history.back()');
        await waitFor(() => evaluate("document.body.dataset.view === 'build'"));
        // Focus returns once the view has rendered and restored its scroll: wait for that state (up to 3s), not a fixed time.
        const wantBk = JSON.stringify([`#build${L}`, 'home-pair', 0]);
        const bk = await waitFor(async () => ((await evaluate(BK)) === wantBk ? wantBk : null), 3000).catch(() => evaluate(BK));
        if (bk !== wantBk) errors.push(`[${current}] back from the pair view should focus card 3: ${bk}`);
        // The disclosure: collapsed, labelled, opens to the scenarios (results) or presets (polls).
        const disc = await evaluate(`(() => { const d = document.querySelector('#presets details'); const was = d.open; d.querySelector('summary').click();
          return JSON.stringify([was, d.open, d.querySelector('summary').innerText.trim(), d.querySelectorAll('[data-act="scenario"], [data-act="preset"]').length > 0, document.querySelector('#builder-title').compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING]); })()`);
        const sumWant = RESULTS ? T.presets.scenariosStart(loadData().scenarios.scenarios.length, T.presets.shortDate(loadData().scenarios.asOf)) : T.presets.presetsStart;
        if (disc !== JSON.stringify([false, true, sumWant, true, 4])) errors.push(`[${current}] start-from disclosure [was open, opens, summary, has items, after the builder heading]: ${disc}`);
        // Each scenario's source line in this language (a denial carries its party's name, #34).
        if (RESULTS) {
          const lc = posCtx[T === S ? 'he' : 'en'];
          const srcs = await evaluate("Object.fromEntries([...document.querySelectorAll('#presets .scenario')].map((li) => [li.querySelector('[data-act=\"scenario\"]').dataset.id, li.querySelector('.scen-src').innerText.replace(/\\s+/g, ' ').trim()]))");
          for (const sc of loadData().scenarios.scenarios) {
            const want = wantSourceLine(T, sc, lc);
            if (srcs[sc.id] !== want) errors.push(`[${current}] scenario ${sc.id} source line "${srcs[sc.id]}" should read "${want}"`);
          }
        }
      }
    }
    await setSize(SIZES[0]);
    log('  ✓ task cards: he all cards at 375×667/375×600/390×844; en all at 390×844, card 3 title at 375×667, cards 1-2 at 375×600; names, targets, focus, contrast');
  }

  // The undo line (#29): a closest coalition (results mode), a completion (with seats) and removing the friction party each
  // show an in-flow line at the top of the results view, never a toast with a button. It names the change; "undo" restores
  // the exact previous state (route stays #results) and announces it, members then the parties outside with their roles;
  // × only hides it. Focus goes to the results' first heading after the change, undo and ×. Starting from an empty
  // coalition shows no line; leaving the view clears it; a language switch keeps it. At 375×667 and 360×740, both languages.
  if (sec('undo')) {
    const ids = parties.map((p) => p.id);
    // A preset with a friction party, preferably one with supporters (the global ctx has no positions; posCtx does).
    const hasFriction = (p) => analyze(posCtx.he, { base: null, ...p }).friction.length > 0;
    const fric = Object.values(pr).find((p) => p.supporters.length && hasFriction(p)) ?? Object.values(pr).find(hasFriction);
    if (!fric) throw new Error('undo line: no preset with a friction party');
    const pick = (party) => evaluate(`(() => { const s = document.querySelector('[data-act="closest-pick"]'); s.value = ${JSON.stringify(party)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    let cases = 0;
    const loaded = () => waitFor(() => evaluate("document.querySelector('#footer')?.children.length > 0"));
    for (const size of [{ width: 375, height: 667, mobile: true, dpr: 2 }, { width: 360, height: 740, mobile: true, dpr: 2 }]) {
      await setSize(size);
      for (const lng of ['he', 'en']) {
        const T = lng === 'he' ? S : EN;
        const nm = (id) => posCtx[lng].byId.get(id).name;
        const sfx = lng === 'he' ? '' : '&l=en';
        const restoredFor = (qs) => { const st = parseState(qs, ids);
          return T.results.restored(st.members.map(nm), coalitionGroups(st).outside.map((o) => `${nm(o.partyId)} (${T.results.roleName[o.role]})`)); };
        const tagOf = (k) => `undo-${k}-${lng}@${size.width}`;
        const runCase = async (k, start, act, wantText) => {
          for (const mode of ['undo', 'close']) {
            const tag = `${tagOf(k)}-${mode}`;
            await go(`${baseUrl}${start}`);
            await loaded();
            await settle(250);
            const before = await frag();
            const text = await act();
            await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#results h2') !== null"));
            await settle(350);
            const after = await frag();
            let st = JSON.parse(await evaluate(UNDO_STATE));
            if (after === before) errors.push(`[${tag}] the change did not happen`);
            if (st.line !== (text ?? wantText)) errors.push(`[${tag}] line "${st.line}", want "${text ?? wantText}"`);
            if (JSON.stringify(st.btn) !== JSON.stringify([T.results.undo, text ?? wantText])) errors.push(`[${tag}] restore button [name, description] ${JSON.stringify(st.btn)}, want ${JSON.stringify([T.results.undo, text ?? wantText])}`);
            if (st.focus !== 'heading') errors.push(`[${tag}] after the change focus should be on the results heading (${st.focus})`);
            if (st.toastAction) errors.push(`[${tag}] the toast holds an action`);
            if (mode === 'undo') {
              const lay = await evaluate(LINE_LAYOUT);
              if (lay) errors.push(`[${tag}] layout: ${lay}`);
              if (size.width === 375) await shoot(size, `undo-${k}-m${lng === 'he' ? '' : '-en'}.png`, false);
              await evaluate("document.querySelector('#results-undo [data-act=\"undo\"]').click()");
              await settle(350);
              st = JSON.parse(await evaluate(UNDO_STATE));
              if ((await frag()) !== before || st.hash !== '#results') errors.push(`[${tag}] undo should restore ${before} on #results, got ${await frag()} on ${st.hash}`);
              if (st.line !== null) errors.push(`[${tag}] the line should go after undo`);
              if (st.live !== restoredFor(before)) errors.push(`[${tag}] announced "${st.live}", want "${restoredFor(before)}"`);
            } else {
              await evaluate("document.querySelector('#results-undo [data-act=\"undo-close\"]').click()");
              await settle(250);
              st = JSON.parse(await evaluate(UNDO_STATE));
              if ((await frag()) !== after) errors.push(`[${tag}] × must not change the coalition`);
              if (st.line !== null) errors.push(`[${tag}] × should hide the line`);
            }
            if (st.focus !== 'heading') errors.push(`[${tag}] after ${mode} focus should be on the results heading (${st.focus})`);
            cases++;
          }
        };
        // 1. A closest coalition, from the build-view picker with a coalition already chosen (arrives on #results).
        if (RESULTS) {
          await runCase('replaced', `#build?m=likud,yashar${sfx}`, async () => {
            await pick('likud'); await settle(300);
            await evaluate("document.querySelector('#sheet [data-act=\"closest-apply\"]').click()");
            return null;
          }, T.results.undoReplaced);
          // From an empty coalition (the home card): nothing to restore, so no line; focus still on the results heading.
          const tag = tagOf('empty');
          await go(`${baseUrl}#build${lng === 'he' ? '' : '?l=en'}`);
          await loaded();
          await pick('likud'); await settle(300);
          await evaluate("document.querySelector('#sheet [data-act=\"closest-apply\"]').click()");
          await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('#results h2') !== null"));
          await settle(350);
          const st = JSON.parse(await evaluate(UNDO_STATE));
          if (st.line !== null) errors.push(`[${tag}] no undo line when starting from an empty coalition`);
          if (st.focus !== 'heading') errors.push(`[${tag}] focus should be on the results heading (${st.focus})`);
        }
        // 2. A completion ("מה חסר לרוב"), when seats are shown.
        if (!SEATS_HIDDEN) {
          await runCase('added', `#results${serializeState(ctx, { base: null, ...pr.coalition })}${sfx}`, async () => {
            const add = await evaluate("(() => { const b = document.querySelector('#results [data-act=\"complete\"]'); b.click(); return b.dataset.ids; })()");
            return T.results.undoAdded(add.split(',').map(nm));
          });
        }
        // 3. Removing the friction party, from a state with supporters (the announcement names them with their role).
        await runCase('removed', `#results${serializeState(ctx, { base: null, ...fric })}${sfx}`, async () => {
          const id = await evaluate("(() => { const b = document.querySelector('#results [data-act=\"remove-friction\"]'); b.click(); return b.dataset.id; })()");
          return T.results.undoRemoved(nm(id));
        });
        // The line survives a language switch (re-rendered in the other language) and is cleared by leaving the view.
        const tag = tagOf('lifetime');
        await go(`${baseUrl}#results${serializeState(ctx, { base: null, ...fric })}${sfx}`);
        await loaded();
        await settle(250);
        const id = await evaluate("(() => { const b = document.querySelector('#results [data-act=\"remove-friction\"]'); b.click(); return b.dataset.id; })()");
        await settle(300);
        await evaluate("document.querySelector('#lang-switch button').click()");
        await settle(300);
        const O = lng === 'he' ? EN : S;
        const other = (await evaluate("document.querySelector('#results-undo .undo-text')?.innerText ?? null"));
        if (other !== O.results.undoRemoved(posCtx[lng === 'he' ? 'en' : 'he'].byId.get(id).name)) errors.push(`[${tag}] after a language switch the line should read in the other language (${other})`);
        await evaluate("location.hash = '#build'");
        await waitFor(() => evaluate("document.body.dataset.view === 'build'"));
        await evaluate("location.hash = '#results'");
        await waitFor(() => evaluate("document.body.dataset.view === 'results'"));
        await settle(250);
        if (await evaluate("document.querySelector('#results-undo .undo-line') !== null")) errors.push(`[${tag}] leaving the results view should clear the line`);
      }
    }
    await setSize(SIZES[0]);
    log(`  ✓ undo line: ${cases} runs (${RESULTS ? 'closest, ' : ''}${SEATS_HIDDEN ? '' : 'completion, '}friction × undo/close × he/en × 375/360)${RESULTS ? ', empty start' : ''}, lifetime; no toast action`);
  }

  // Phone layout, both languages, also at 360 (a common Android width): at least 16px between the brand and the nav, a
  // header that doesn't overflow, overview topics on one line each (no hyphenation) in a 4×2 grid on phones and one row
  // on wide screens, Hebrew matrix headers visibly apart, and the English translation line on one line on phones.
  if (sec('layout')) {
    for (const w of [360, 390, 1280]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 2, mobile: w < 600 });
      for (const l of ['he', 'en']) {
        step(`layout-${l}@${w}`);
        await go(`${baseUrl}#results?m=likud,yashar,together${l === 'en' ? '&l=en' : ''}`);
        await waitFor(() => evaluate("document.querySelector('#results .seg') !== null && document.querySelector('#matrix .topic-btn') !== null"));
        await settle(250);
        const bad = await evaluate(LAYOUT_CHECK);
        if (bad) errors.push(`[${current}] ${bad}`);
      }
    }
    await setSize(SIZES[0]);
    log('  ✓ phone layout at 360, 390 and 1280 (both languages)');
  }

  // The promise tracker's page (#74, #tracker). Results mode, in each language ('promises' the
  // Hebrew page, 'promises-en' the English one, #76, with the same checks): with "show more" pressed to the end it lists
  // exactly the items of promises.json, and each filter exactly its items, in the one mechanical order (newest first,
  // then id: never by label). 20 items at first, 20 more each time, focus on the first added one, and a filter starts from the
  // top again. The page's own text (headings, buttons, summaries, options, what is announced: not the quotes, reasons,
  // dates or evidence) has no digit, and no text node reads as a count ("N התחייבויות", "N promises"). The topic options are the topics'
  // names and nothing else. Every item has its party, quote, speaker and date, source, exactly one label and a reason, and
  // every label but "can't be determined" has its evidence, visible once opened. The labels differ without color. The
  // summary, the source rows, the filters and every link (box or hit area) are 44px targets. No overflow at 360, nor with
  // 125% text. None of the tracker's files (data, module, strings, stylesheet) loads before its page opens, a sheet
  // included, and in a page load that opens it each loads exactly once: a Hebrew page never loads
  // the English strings or data. The three ways
  // in (the government card, the home card, the party sheet) and Back from each: the same view, scroll, focus and sheet,
  // and Back to the page shows as many items as before. A party with no items has no link (a fixture). No filter reaches
  // the server. The method group shows the same
  // asymmetry sentence, and in English (a direct load, or the language switch on the page) its English one, with the
  // English strings fetched once and neither data file. Polls and hidden: no card, no link, no page, and no fetch.
  // English alone (#76): the "sit with" line under the asymmetry sentence; no Hebrew or Arabic outside its lang; each
  // quote as it was said, then our translation; the evidence's Hebrew originals exactly the quoted words, smaller, with
  // the translation marked once in a block that has a quote and never in one without; every section reference in order on
  // the screen, on one line, its letter in Hebrew; and the language switch, both ways, keeps the filter and the number of
  // items shown, and the list never goes away while the files load.
  for (const L of /** @type {const} */ (['he', 'en'])) {
    if (!sec(L === 'he' ? 'promises' : 'promises-en')) continue;
    const P = /** @type {{ asOf: string, items: { kind: string, date: string, id: string, party: string, status: string, topic: string | null, context: string | null, contextAfter: string | null }[] }} */ (loadData().promises);
    const F = L === 'en' ? EN : S;
    const T = F.promises;
    // The texts as this language shows them.
    const D = /** @type {any} */ (L === 'en' ? localizePromises(P, loadData().promisesEn) : P);
    const withL = (hash) => (L === 'he' ? hash : `${hash}${hash.includes('?') ? '&' : '?'}l=en`);
    const Q = L === 'he' ? '' : 'l=en';
    const LABEL_KEYS = Object.keys(PROMISE_LABELS);
    const NO_FILTER = { party: null, label: null, topic: null };
    const openSheetOf = async (id, query = '') => {
      const btn = `document.querySelector('[data-act="party"][data-id="${id}"]')`;
      if (!(await evaluate(`${btn} !== null`))) {
        await go(`${baseUrl}#build${query ? `?${query}` : ''}`);
        await waitFor(() => evaluate(`${btn} !== null`));
      }
      await evaluate(`${btn}.click()`);
      await waitFor(() => evaluate("document.querySelector('#sheet').open && document.querySelector('#sheet .profile') !== null"));
    };
    const closeSheet = async () => {
      await evaluate("document.querySelector('#sheet .sheet-close').click()");
      await waitFor(() => evaluate("!document.querySelector('#sheet').open"));
    };
    // The tracker's files: its data, its module, the module's strings and its stylesheet (#74). None loads with the
    // first screen, and none with a sheet.
    const PROMISE_FILES = /\/(data\/promises(\.en)?\.json|js\/promises\.js|js\/strings\.promises(\.en)?\.js|css\/promises\.css)$/;
    // What both pages load, and what only the English one does (the method page: the strings alone).
    const HE_FILES = ['/data/promises.json', '/js/promises.js', '/js/strings.promises.js', '/css/promises.css'];
    const EN_STRINGS = '/js/strings.promises.en.js';
    const EN_FILES = [EN_STRINGS, '/data/promises.en.json'];
    const count = (reqs, f) => reqs.filter((p) => p.endsWith(f)).length;
    // The requests of each page load: go() always loads afresh, so one step can span several. A load starts with the
    // document's own request ('/').
    const perLoad = (reqs) => reqs.reduce((loads, p) => { if (p === '/' || p === '/index.html') loads.push([]); else loads.at(-1)?.push(p); return loads; }, /** @type {string[][]} */ ([]));
    const allIds = posCtx[L].parties.map((p) => p.id);
    const passed = allIds.filter((id) => posCtx[L].passed(id));
    const wantIds = (filter) => filterPromises(P, { ...NO_FILTER, ...filter }).map((i) => i.id);
    const onPage = "document.documentElement.classList.contains('ready') && document.body.dataset.view === 'tracker' && document.querySelector('#tracker .promise-list, #tracker .promises-empty') !== null";
    const goTracker = async (query = '') => { await go(`${baseUrl}${withL(`#tracker${query}`)}`); await waitFor(() => evaluate(onPage)); await settle(150); };
    const shownIds = () => evaluate("[...document.querySelectorAll('#tracker li.promise')].map((l) => l.dataset.id)");
    const click = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    // Chrome keeps 50 history entries a tab and drops the rest, and earlier sections use this tab too: the checks of
    // Back and of history.length start from an empty history. Chrome refuses while a navigation is pending (a sheet just
    // closed goes back over its own entry, asynchronously, #41), so wait for that to land.
    const freshHistory = () => waitFor(() => c.send('Page.resetNavigationHistory').then(() => true));
    // Presses "show more" to the end: 20 more each time, focus on the first added item.
    const showAll = async (at, want) => {
      for (let n = PROMISES_PAGE; ; n += PROMISES_PAGE) {
        const ids = await shownIds();
        if (JSON.stringify(ids) !== JSON.stringify(want.slice(0, n))) { errors.push(`${at}: items ${ids.join(',')}, want the first ${n} of ${want.join(',')}`); return; }
        const more = await evaluate("document.querySelector('#tracker .tracker-more')?.textContent.trim() ?? null");
        if (more !== (want.length > n ? T.more : null)) errors.push(`${at}: with ${Math.min(n, want.length)} of ${want.length} items shown, the "show more" button is ${JSON.stringify(more)}`);
        if (more === null || n >= want.length) return;
        await click('#tracker .tracker-more');
        const focus = await evaluate('document.activeElement?.dataset?.id ?? null');
        if (focus !== want[n]) errors.push(`${at}: after "show more" the focus is on ${focus}, want the first added item ${want[n]}`);
      }
    };
    const PAGE_JS = `(() => {
      const s = document.querySelector('#tracker');
      const own = s.cloneNode(true);
      own.querySelectorAll('blockquote, .promise-reason, .promise-ev-body, time, .promise-mk, .promise-related, .source, .seat-src, select').forEach((e) => e.remove());
      const lis = [...s.querySelectorAll('li.promise')];
      const h = (e) => Math.round(e.getBoundingClientRect().height);
      return {
        keys: lis.map((l) => [l.dataset.date, l.dataset.id]),
        heads: [...s.querySelectorAll('h1, h2, h3, summary, button')].map((e) => e.textContent.trim()),
        ownText: own.textContent.replace(/\\s+/g, ' ').trim(),
        // Each text node on its own: textContent would glue a date ending one block ("10.12") to the next heading.
        counts: (() => { const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT), out = [];
          for (let n = w.nextNode(); n; n = w.nextNode()) if (/\\d+\\s*(הבטחות|התחייבויות|קוימו|הופרו|promises|commitments|kept|broken)/i.test(n.nodeValue)) out.push(n.nodeValue.trim().slice(0, 80));
          return out; })(),
        options: [...s.querySelectorAll('select')].map((x) => [...x.options].map((o) => o.textContent)),
        labelBtns: [...s.querySelectorAll('.tracker-label')].map((b) => [b.dataset.id, b.textContent.replace(/\\s+/g, ' ').trim(), b.getAttribute('aria-pressed')]),
        asym: s.querySelector('.promises-asym')?.textContent.trim() ?? null,
        time: s.querySelector('.promises-asof time') ? [s.querySelector('.promises-asof time').getAttribute('datetime'), s.querySelector('.promises-asof time').textContent] : null,
        items: lis.map((l) => ({ id: l.dataset.id,
          party: l.querySelector('.promise-party')?.textContent.trim() ?? '',
          quote: (l.querySelector('blockquote .q-text')?.textContent.trim().length ?? 0) > 2,
          by: (l.querySelector('.q-by')?.textContent.trim() ?? '') !== '',
          // The lines around the quote: [text, whether it comes after the quote].
          around: [...l.querySelectorAll('blockquote .promise-context')].map((p) => [p.textContent.replace(/[\\u2066-\\u2069]/g, '').trim(), Boolean(l.querySelector('.q-text').compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING)]),
          src: /^https?:/.test(l.querySelector(':scope > .source a')?.getAttribute('href') ?? ''),
          labels: [...l.querySelectorAll('.tag-status')].map((t) => t.textContent.replace(/\\s+/g, ' ').trim()),
          reason: (l.querySelector('.promise-reason')?.textContent.trim() ?? '') !== '' })),
        summaryH: [...s.querySelectorAll('details.promise-ev > summary')].map(h),
        rowH: [...s.querySelectorAll('.ev > .source')].filter((e) => e.getBoundingClientRect().height > 0).map(h),
        filterH: [...s.querySelectorAll('.tracker-filters button, .tracker-filters select, .tracker-more')].map(h),
        // Every visible link's target: its own box, or its ::after hit area (.source a::after and the like), at least 44px.
        smallLinks: [...s.querySelectorAll('a')].filter((a) => a.getBoundingClientRect().height > 0).map((a) => {
          const af = getComputedStyle(a, '::after');
          const area = af.content !== 'none' && af.position === 'absolute' ? parseFloat(af.height) || 0 : 0;
          return [a.textContent.trim().slice(0, 30), Math.round(Math.max(h(a), area))];
        }).filter(([, x]) => x < 44),
      };
    })()`;
    // Opens every item's evidence and reports what shows in it.
    const EVIDENCE_JS = `[...document.querySelectorAll('#tracker li.promise')].map((l) => {
      const d = l.querySelector('details.promise-ev');
      const unknown = l.querySelector('.st-unknown') !== null;
      if (!d) return { id: l.dataset.id, unknown, details: false };
      d.open = true;
      const shown = (e) => e.getBoundingClientRect().height > 0;
      return { id: l.dataset.id, unknown, details: true, blocks: [...d.querySelectorAll('.ev')].filter(shown).length,
        links: [...d.querySelectorAll('.ev a')].filter((a) => /^https?:/.test(a.getAttribute('href') ?? '') && shown(a)).length };
    })`;
    const nameOf = (id) => posCtx[L].byId.get(id).name;
    const checkPage = async (at, { evidence = true } = {}) => {
      const got = await evaluate(PAGE_JS);
      const sorted = got.keys.map(([date, id]) => ({ date, id })).sort(promiseOrder).map((x) => [x.date, x.id]);
      if (JSON.stringify(sorted) !== JSON.stringify(got.keys)) errors.push(`${at}: not in the order newest first, then id`);
      if (got.asym !== T.asymmetry) errors.push(`${at}: the asymmetry sentence: ${got.asym}`);
      if (!got.time || got.time[0] !== P.asOf || got.time[1] !== F.fmtDate(P.asOf)) errors.push(`${at}: the asOf date: ${JSON.stringify(got.time)}, want ${P.asOf} shown as ${F.fmtDate(P.asOf)}`);
      const numbered = got.heads.filter((x) => /\d/.test(x));
      if (numbered.length) errors.push(`${at}: a heading, button or summary has a number: ${numbered.join(' | ')}`);
      if (/\d/.test(got.ownText)) errors.push(`${at}: the page's own text has a number: ${got.ownText.match(/.{0,40}\d.{0,40}/)?.[0]}`);
      if (got.counts.length) errors.push(`${at}: a count on the page: ${got.counts.join(' | ')}`);
      const wantOptions = [[T.all, ...allIds.filter((id) => P.items.some((i) => i.party === id)).map(nameOf)], [T.all, T.govTopic, ...posCtx[L].topics.map((t) => t.name)]];
      if (JSON.stringify(got.options) !== JSON.stringify(wantOptions)) errors.push(`${at}: the filters' options ${JSON.stringify(got.options)}, want ${JSON.stringify(wantOptions)}`);
      for (const it of got.items) {
        const src = P.items.find((i) => i.id === it.id);
        const said = D.items.find((i) => i.id === it.id);
        if (!it.party || it.party !== nameOf(src.party) || !it.quote || !it.by || !it.src) errors.push(`${at} ${it.id}: needs the party, the quote, the speaker and date line, and the source link: ${JSON.stringify(it)}`);
        const key = LABEL_KEYS.find((k) => PROMISE_LABELS[k] === src.status);
        const around = [[said.context, false], [said.contextAfter, true]].filter(([t]) => t);
        if (JSON.stringify(it.around) !== JSON.stringify(around)) errors.push(`${at} ${it.id}: want the question asked before the quote and an explanation after it, ${JSON.stringify(around)}, got ${JSON.stringify(it.around)}`);
        if (JSON.stringify(it.labels) !== JSON.stringify([`${T.icons[key]} ${T.labels[key]}`])) errors.push(`${at} ${it.id}: want exactly one label, "${T.icons[key]} ${T.labels[key]}", got ${JSON.stringify(it.labels)}`);
        if (!it.reason) errors.push(`${at} ${it.id}: no reason next to the label`);
      }
      if (evidence) for (const e of await evaluate(EVIDENCE_JS)) if (e.details ? !e.blocks || !e.links : !e.unknown) errors.push(`${at} ${e.id}: the label's evidence is not visible when opened: ${JSON.stringify(e)}`);
      const open = await evaluate(PAGE_JS);
      if (open.summaryH.some((x) => x < 44)) errors.push(`${at}: an evidence summary under 44px: ${open.summaryH.join(',')}`);
      if (open.rowH.some((x) => x < 44)) errors.push(`${at}: a source row under 44px: ${open.rowH.join(',')}`);
      if (open.filterH.some((x) => x < 44)) errors.push(`${at}: a filter or "show more" under 44px: ${open.filterH.join(',')}`);
      if (open.smallLinks.length) errors.push(`${at}: links with a target under 44px: ${JSON.stringify(open.smallLinks)}`);
    };
    const setPick = (kind, v) => evaluate(`(() => { const s = document.querySelector('#tracker select[data-kind="${kind}"]'); s.focus(); s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change', { bubbles: true })); return document.activeElement?.dataset?.kind; })()`);
    const LINK = "document.querySelector('#sheet a.sheet-tracker')";
    // English alone (#76). Every section reference as measured on the screen: its characters from left to right, on one
    // line, its letter in Hebrew, and exactly the references of the item's texts, in their order.
    const refsOf = (t) => String(t ?? '').match(SECTION_REF) ?? [];
    const checkRefs = async () => {
      const got = await evaluate(`[...document.querySelectorAll('#tracker li.promise')].map((l) => ({ id: l.dataset.id, refs: [...l.querySelectorAll('.sec-ref')].map((r) => {
        const xs = [], w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
        let letters = true;
        for (let n = w.nextNode(); n; n = w.nextNode()) for (let i = 0; i < n.length; i++) {
          const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + 1);
          const b = g.getBoundingClientRect(); xs.push([b.left, b.right, b.top, b.bottom]);
          if (/[\\u05D0-\\u05EA]/.test(n.data[i]) && !n.parentElement.closest('[lang="he"]')) letters = false;
        }
        return { text: r.textContent, letters, shown: xs.every((x) => x[1] > x[0]), order: xs.every((x, i) => !i || x[0] >= xs[i - 1][1] - 1), line: xs.every((x) => x[2] < xs[0][3] && x[3] > xs[0][2]) };
      }) }))`);
      for (const { id, refs } of got) {
        const it = D.items.find((i) => i.id === id);
        const want = [it.reason, it.note, ...it.evidence.flatMap((e) => [D.evidence[e].he, D.evidence[e].clause?.section])].flatMap(refsOf);
        if (JSON.stringify(refs.map((x) => x.text)) !== JSON.stringify(want)) errors.push(`[${current}] ${id}: section references ${JSON.stringify(refs.map((x) => x.text))}, want ${JSON.stringify(want)}`);
        for (const x of refs) if (!x.shown || !x.letters || !x.order || !x.line) errors.push(`[${current}] ${id}: a section reference must read left to right, on one line, with its letter in Hebrew: ${JSON.stringify(x)}`);
      }
      if (!got.some((g) => g.refs.some((x) => /^19\(.\)\(1\)$/.test(x.text)))) errors.push(`[${current}] no item shows section 19(ז)(1)`);
    };
    const checkEnglish = async () => {
      step('promises-en-text');
      await setSize(SIZES[0]);
      await goTracker();
      await showAll(`[${current}]`, wantIds({}));
      const got = await evaluate(`(() => {
        const s = document.querySelector('#tracker');
        s.querySelectorAll('details').forEach((d) => { d.open = true; });
        const stray = [], w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) for (const [re, l] of [[/[\\u0590-\\u05FF]/, 'he'], [/[\\u0600-\\u06FF]/, 'ar']]) if (re.test(n.data) && !n.parentElement.closest('[lang="' + l + '"]')) stray.push(n.data.trim().slice(0, 60));
        const px = (e) => parseFloat(getComputedStyle(e).fontSize);
        return { stray, items: [...s.querySelectorAll('li.promise')].map((l) => {
          const [q, t, more] = l.querySelectorAll('blockquote .q-text');
          return { id: l.dataset.id, quote: q.textContent, lang: q.lang, dir: q.dir, trans: t?.textContent ?? null, below: t ? t.getBoundingClientRect().top >= q.getBoundingClientRect().bottom - 1 : false, more: Boolean(more),
            notes: [...l.querySelectorAll('.ev-note')].map((n) => n.textContent), noteFirst: l.querySelector('.ev-note')?.previousElementSibling?.localName ?? null,
            ev: [...l.querySelectorAll('.ev')].map((e) => { const o = e.querySelector('.ev-original'); return { text: e.querySelector('p').textContent, original: o?.textContent ?? null, attrs: o ? [o.lang, o.dir] : null, smaller: o ? px(o) < px(e.querySelector('p')) : true }; }) };
        }) };
      })()`);
      if (got.stray.length) errors.push(`[${current}] Hebrew or Arabic outside its lang: ${got.stray.join(' | ')}`);
      const plain = (t) => t.replace(/[\u2066-\u2069]/g, '');
      const fillEn = (t) => t.replace(/\{party:([^}]*)\}/g, (_, id) => nameOf(id));
      for (const g of got.items) {
        const src = P.items.find((i) => i.id === g.id), it = D.items.find((i) => i.id === g.id);
        const ar = /[\u0600-\u06FF]/.test(/** @type {any} */ (src).quote);
        const wantQ = [ar ? `“${it.quote}”` : `״${it.quote}״`, ar ? 'ar' : 'he', 'rtl', `“${it.quoteTranslationEn}” ${EN.sheet.siteTranslation}`, true, false];
        if (JSON.stringify([g.quote, g.lang, g.dir, g.trans, g.below, g.more]) !== JSON.stringify(wantQ)) errors.push(`[${current}] ${g.id}: want the quote as it was said and our translation under it, ${JSON.stringify(wantQ)}, got ${JSON.stringify([g.quote, g.lang, g.dir, g.trans, g.below, g.more])}`);
        const evs = it.evidence.map((e) => ({ en: fillEn(D.evidence[e].he), he: [.../** @type {any} */ (P).evidence[e].he.matchAll(/״([^״]+)״/g)].map((m) => m[0]).join(' … ') || null }));
        const wantNotes = evs.some((e) => e.he) ? [T.quotesNote] : [];
        if (JSON.stringify(g.notes) !== JSON.stringify(wantNotes) || (wantNotes.length && g.noteFirst !== 'summary')) errors.push(`[${current}] ${g.id}: the translation is marked once, first in an evidence block with a quote: ${JSON.stringify([g.notes, g.noteFirst])}`);
        if (JSON.stringify(g.ev.map((e) => [plain(e.text), e.original])) !== JSON.stringify(evs.map((e) => [e.en, e.he]))) errors.push(`[${current}] ${g.id}: the evidence and its Hebrew originals: ${JSON.stringify(g.ev)}, want ${JSON.stringify(evs)}`);
        if (g.ev.some((e) => !e.smaller || (e.attrs && e.attrs.join() !== 'he,rtl'))) errors.push(`[${current}] ${g.id}: an original must be smaller than the English, in Hebrew and right to left: ${JSON.stringify(g.ev)}`);
      }
      // The language switch, from the Hebrew page and back: the same filter, as many items, each file once, and the list
      // stays on the screen while the English files load.
      step('promises-en-switch');
      const label = LABEL_KEYS.find((k) => wantIds({ label: k }).length > PROMISES_PAGE);
      const wantN = wantIds({ label }).slice(0, 2 * PROMISES_PAGE);
      siteRequests = [];
      await go(`${baseUrl}#tracker?label=${label}`);
      await waitFor(() => evaluate(onPage));
      await click('#tracker .tracker-more');
      if (EN_FILES.some((f) => count(siteRequests ?? [], f))) errors.push(`[${current}] the Hebrew page fetched an English file before the switch`);
      await evaluate("(() => { window.__gone = 0; new MutationObserver(() => { if (!document.querySelector('#tracker .promise-list')) window.__gone++; }).observe(document.querySelector('#tracker'), { childList: true, subtree: true }); })()");
      for (const [to, hash] of [['en', `#tracker?label=${label}&l=en`], ['he', `#tracker?label=${label}`]]) {
        await click('#lang-switch button');
        await waitFor(() => evaluate(`document.documentElement.lang === '${to}' && ${onPage}`), 5000).catch(() => {});
        const st = await evaluate("({ lang: document.documentElement.lang, hash: location.hash, h1: document.querySelector('#tracker h1').textContent, gone: window.__gone, focus: document.activeElement?.closest('#lang-switch') !== null })");
        const w = { lang: to, hash, h1: (to === 'en' ? EN : S).promises.title, gone: 0, focus: true };
        if (JSON.stringify(st) !== JSON.stringify(w) || JSON.stringify(await shownIds()) !== JSON.stringify(wantN)) errors.push(`[${current}] the switch to ${to}: want ${JSON.stringify(w)} with the same items, got ${JSON.stringify(st)}`);
      }
      for (const f of [...HE_FILES, ...EN_FILES]) if (count(siteRequests, f) !== 1) errors.push(`[${current}] ${f} fetched ${count(siteRequests, f)} times over both switches, want once`);
      siteRequests = null;
    };
    if (RESULTS && P) {
      for (const size of SIZES) {
        step(`promises-${L}-${size.tag}`);
        await setSize(size);
        siteRequests = [];
        await go(`${baseUrl}${withL(`#results?m=${passed.join(',')}`)}`);
        await waitFor(() => evaluate("document.querySelector('.party-btn') !== null"));
        await settle(300);
        // The first screen carries none of it, and neither does a sheet: each party with items has its link, and the
        // section is no longer there.
        for (const id of allIds) {
          await openSheetOf(id, Q);
          const sh = await evaluate(`(() => { const a = ${LINK}; const s = document.querySelector('#sheet');
            return { href: a?.getAttribute('href') ?? null, text: a?.textContent.trim() ?? null, h: a ? Math.round(a.getBoundingClientRect().height) : 0, top: a ? Boolean(a.compareDocumentPosition(s.querySelector('.profile')) & Node.DOCUMENT_POSITION_FOLLOWING) : false, sec: s.querySelector('li.promise, .promises') !== null }; })()`);
          const w = wantIds({ party: id }).length ? { href: withL(`#tracker?party=${id}`), text: T.ofParty, top: true } : { href: null, text: null, top: false };
          if (sh.href !== w.href || sh.text !== w.text || sh.top !== w.top || sh.sec || (w.href && sh.h < 44)) errors.push(`[${current}] ${id}: the sheet's link: want ${JSON.stringify(w)} at least 44px high and no section, got ${JSON.stringify(sh)}`);
          await closeSheet();
        }
        const early = siteRequests.filter((p) => PROMISE_FILES.test(p));
        if (early.length) errors.push(`[${current}] loaded before the page opened: ${early.join(', ')}`);
        siteRequests = [];
        await goTracker();
        await showAll(`[${current}] all`, wantIds({}));
        await checkPage(`[${current}] all`);
        for (const id of allIds) {
          await setPick('party', id);
          await showAll(`[${current}] ${id}`, wantIds({ party: id }));
          await checkPage(`[${current}] ${id}`);
          const hash = await evaluate('location.hash');
          if (hash !== withL(`#tracker?party=${id}`)) errors.push(`[${current}] ${id}: the address is ${hash}`);
        }
        // One load opened the page: every file once, and the English ones only on the English page.
        const loads = perLoad(siteRequests);
        if (loads.length !== 1) errors.push(`[${current}] want one page load, got ${loads.length}`);
        for (const [i, r] of loads.entries()) {
          for (const f of HE_FILES) if (count(r, f) !== 1) errors.push(`[${current}] page load ${i + 1} of ${loads.length}: ${f} fetched ${count(r, f)} times, want once`);
          for (const f of EN_FILES) if (count(r, f) !== (L === 'en' ? 1 : 0)) errors.push(`[${current}] page load ${i + 1} of ${loads.length}: ${f} fetched ${count(r, f)} times, want ${L === 'en' ? 'once' : 'never on a Hebrew page'}`);
        }
        siteRequests = null;
      }
      // The filters: the label buttons (the labels in use, in the fixed order, the pressed one told apart without color),
      // the topics, a combination, a reload, the start from the top, the announcement, and one Back out of all of it.
      step(`promises-${L}-filters`);
      await setSize(SIZES[0]);
      await goTracker();
      const used = LABEL_KEYS.filter((k) => P.items.some((i) => i.status === PROMISE_LABELS[k]));
      const btns = (await evaluate(PAGE_JS)).labelBtns;
      const wantBtns = [['', T.all, 'true'], ...used.map((k) => [k, `${T.icons[k]} ${T.labels[k]}`, 'false'])];
      if (JSON.stringify(btns) !== JSON.stringify(wantBtns)) errors.push(`[${current}] the label buttons ${JSON.stringify(btns)}, want ${JSON.stringify(wantBtns)}`);
      await freshHistory();
      const histBefore = await evaluate('history.length');
      for (const k of used) {
        await evaluate("document.querySelector('#tracker .tracker-more')?.click()");
        await evaluate(`(() => { const b = document.querySelector('#tracker [data-key="tracker-label-${k}"]'); b.focus(); b.click(); })()`);
        const st = await evaluate(`(() => { const s = (e) => { const c = getComputedStyle(e); return [c.borderTopWidth, c.fontWeight]; };
          const on = [...document.querySelectorAll('#tracker .tracker-label[aria-pressed="true"]')]; const off = document.querySelector('#tracker .tracker-label[aria-pressed="false"]');
          return { on: on.map((b) => b.dataset.id), style: [s(on[0]), s(off)], hash: location.hash, focus: document.activeElement?.dataset?.id }; })()`);
        if (JSON.stringify(st.on) !== JSON.stringify([k]) || st.style[0][0] === st.style[1][0] || st.style[0][1] === st.style[1][1] || st.hash !== withL(`#tracker?label=${k}`) || st.focus !== k) errors.push(`[${current}] ${k}: want only this button pressed, with another border width and weight, and its filter in the address: ${JSON.stringify(st)}`);
        await showAll(`[${current}] ${k}`, wantIds({ label: k }));
        await checkPage(`[${current}] ${k}`, { evidence: false });
      }
      const live = await waitFor(async () => (await evaluate("document.querySelector('#live').textContent")) || null).catch(() => null);
      if (live !== T.updated) errors.push(`[${current}] a filter change announces ${JSON.stringify(live)}, want ${T.updated}`);
      await click('#tracker [data-key="tracker-clear"]');
      for (const t of ['government', ...posCtx[L].topics.map((x) => x.id)]) {
        const focus = await setPick('topic', t);
        if (focus !== 'topic') errors.push(`[${current}] topic ${t}: the focus left the filter (${focus})`);
        await showAll(`[${current}] topic ${t}`, wantIds({ topic: t }));
      }
      // Party, label and topic together, then a reload keeps them.
      const pick = P.items.find((i) => i.kind === 'C' && i.status === PROMISE_LABELS.broken);
      const combo = { party: pick.party, label: 'broken', topic: pick.topic };
      await setPick('party', combo.party);
      await setPick('topic', combo.topic);
      await click('#tracker [data-key="tracker-label-broken"]');
      await showAll(`[${current}] together`, wantIds(combo));
      if ((await evaluate('history.length')) !== histBefore) errors.push(`[${current}] the filters added history entries`);
      const comboHash = await evaluate('location.hash');
      await evaluate("window.__beforeReload = true; location.reload()").catch(() => {});
      await waitFor(() => evaluate(`!window.__beforeReload && ${onPage}`).catch(() => false));
      const after = await evaluate("({ hash: location.hash, picks: [...document.querySelectorAll('#tracker select')].map((s) => s.value), on: document.querySelector('#tracker .tracker-label[aria-pressed=\"true\"]').dataset.id })");
      if (after.hash !== comboHash || JSON.stringify(after.picks) !== JSON.stringify([combo.party, combo.topic]) || after.on !== 'broken' || JSON.stringify(await shownIds()) !== JSON.stringify(wantIds(combo))) errors.push(`[${current}] a reload should keep the filters: ${JSON.stringify(after)}`);
      // A filter with no match: one plain line.
      const none = passed.flatMap((id) => used.map((k) => ({ party: id, label: k }))).find((f) => !wantIds(f).length);
      await goTracker(`?party=${none.party}&label=${none.label}`);
      const empty = await evaluate("({ line: document.querySelector('#tracker .promises-empty')?.textContent.trim() ?? null, items: document.querySelectorAll('#tracker li.promise, #tracker .tracker-more').length })");
      if (empty.line !== T.noMatch || empty.items) errors.push(`[${current}] no match (${none.party}, ${none.label}): want one plain line, got ${JSON.stringify(empty)}`);
      // The labels without color: each has its own text, icon and frame (the look with every color turned to its lightness).
      step(`promises-${L}-labels`);
      await goTracker();
      await showAll(`[${current}] all`, wantIds({}));
      const looks = await evaluate(`(() => { const dark = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return m.length > 3 && m[3] === 0 ? 'none' : (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) < 128 ? 'dark' : 'light'; };
        const out = {}; for (const t of document.querySelectorAll('#tracker .tag-status')) { const c = getComputedStyle(t);
          out[t.className.match(/st-(\\w+)/)[1]] = [t.querySelector('.st-icon').textContent, dark(c.backgroundColor), c.borderTopStyle, dark(c.borderTopColor), dark(c.borderBottomColor)]; } return out; })()`);
      const sigs = used.map((k) => JSON.stringify(looks[k]?.slice(1)));
      if (new Set(sigs).size !== used.length || new Set(used.map((k) => looks[k]?.[0])).size !== used.length) errors.push(`[${current}] the labels must differ without color, in their icon and in their frame: ${JSON.stringify(looks)}`);
      // A party with no items (dropped from meta.json's list, a test fixture): no link in its sheet.
      step(`promises-${L}-empty`);
      const fixture = await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const f = window.fetch; window.fetch = (u, ...a) => (String(u).endsWith('data/meta.json')
        ? f(u, ...a).then((r) => r.json()).then((m) => { m.promiseParties = m.promiseParties.filter((p) => p !== 'likud'); return new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }); })
        : f(u, ...a)); })()` });
      await go(`${baseUrl}${withL(`#results?m=${passed.join(',')}`)}`);
      await waitFor(() => evaluate("document.querySelector('.party-btn') !== null"));
      for (const [id, want] of [['likud', false], ['shas', true]]) {
        await openSheetOf(id, Q);
        if ((await evaluate(`${LINK} !== null`)) !== want) errors.push(`[${current}] ${id}: with ${want ? '' : 'no '}items, its sheet ${want ? 'needs' : 'must not have'} the link`);
        await closeSheet();
      }
      await c.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: fixture.identifier });
      // The ways in, and Back from each.
      const PLACE = "JSON.stringify([document.body.dataset.view, Math.round(scrollY), document.activeElement?.dataset?.key ?? null, document.querySelector('#sheet').open])";
      const place = async (want) => (await waitFor(async () => ((await evaluate(PLACE)) === want ? want : null), 3000).catch(() => evaluate(PLACE)));
      const follow = async (sel) => { await evaluate(`(() => { const a = document.querySelector(${JSON.stringify(sel)}); a.focus({ preventScroll: true }); a.click(); })()`); await waitFor(() => evaluate(onPage)); await settle(200); };
      const top = async (at) => { const t = JSON.parse(await evaluate("JSON.stringify([Math.round(scrollY), document.activeElement?.id])")); if (t[0] !== 0 || t[1] !== 'tracker-title') errors.push(`${at}: the page should open at its top with its heading focused, got ${JSON.stringify(t)}`); };
      for (const [how, start, sel, y] of [['government', L === 'en' ? '#?l=en' : '', '[data-key="gov-tracker"]', 60], ['home', withL('#build'), '[data-key="home-tracker"]', 120]]) {
        step(`promises-${L}-back-${how}`);
        await freshHistory();
        await go(baseUrl + start);
        await waitFor(() => evaluate(`document.documentElement.classList.contains('ready') && document.querySelector(${JSON.stringify(sel)}) !== null`));
        await settle(300);
        await evaluate(`window.scrollTo(0, ${y})`);
        await settle(100);
        await follow(sel);
        await top(`[${current}]`);
        // Two pages of items, a visit to the rules, and Back: as many items, the same place.
        await click('#tracker .tracker-more');
        await settle(100);
        await evaluate("document.querySelector('#tracker [data-key=\"tracker-how\"]').focus({ preventScroll: true }); window.scrollTo(0, 500)");
        await settle(100);
        await click('#tracker [data-key="tracker-how"]');
        await waitFor(() => evaluate("document.body.dataset.view === 'method'"));
        await settle(200);
        await evaluate('history.back()');
        const wantT = JSON.stringify(['tracker', 500, 'tracker-how', false]);
        const gotT = await place(wantT);
        const n = (await shownIds()).length;
        if (gotT !== wantT || n !== Math.min(2 * PROMISES_PAGE, P.items.length)) errors.push(`[${current}] Back to the page: want ${wantT} with two pages of items, got ${gotT} with ${n}`);
        // A filter change adds no entry: one Back leaves the page.
        await click('#tracker [data-key="tracker-label-kept"]');
        await evaluate('history.back()');
        const wantB = JSON.stringify([how === 'home' ? 'build' : 'results', y, how === 'home' ? 'home-tracker' : 'gov-tracker', false]);
        const gotB = await place(wantB);
        if (gotB !== wantB) errors.push(`[${current}] Back from the page: want ${wantB}, got ${gotB}`);
      }
      step(`promises-${L}-back-sheet`);
      await freshHistory();
      await go(`${baseUrl}${withL(`#results?m=${passed.join(',')}`)}`);
      await waitFor(() => evaluate("document.querySelector('.party-btn') !== null"));
      await settle(300);
      await evaluate("(() => { const b = document.querySelector('.party-btn[data-id=\"yisrael-beiteinu\"]'); b.scrollIntoView({ block: 'center', behavior: 'instant' }); b.focus({ preventScroll: true }); })()");
      await settle(200);
      const yBefore = await evaluate('Math.round(scrollY)');
      await openSheetOf('yisrael-beiteinu', Q);
      await follow('#sheet a.sheet-tracker');
      const from = await evaluate("[document.querySelector('#sheet').open, new URLSearchParams(location.hash.split('?')[1]).get('party')]");
      if (JSON.stringify(from) !== JSON.stringify([false, 'yisrael-beiteinu'])) errors.push(`[${current}] the sheet's link should close it and open the page for its party: ${JSON.stringify(from)}`);
      await top(`[${current}]`);
      if (JSON.stringify(await shownIds()) !== JSON.stringify(wantIds({ party: 'yisrael-beiteinu' }).slice(0, PROMISES_PAGE))) errors.push(`[${current}] the page opened from the sheet should list its party's items`);
      await evaluate('history.back()');
      const wantS = JSON.stringify(['results', yBefore, 'sheet-tracker', true]);
      const gotS = await place(wantS);
      const h2 = await evaluate("document.querySelector('#sheet h2')?.textContent");
      if (gotS !== wantS || h2 !== nameOf('yisrael-beiteinu')) errors.push(`[${current}] Back from the page: want ${wantS} with the same sheet open, got ${gotS} (${h2})`);
      await closeSheet();
      const wantC = JSON.stringify(['results', yBefore, 'party-yisrael-beiteinu', false]);
      const gotC = await place(wantC);
      if (gotC !== wantC) errors.push(`[${current}] closing the reopened sheet: want ${wantC}, got ${gotC}`);
      // Fit: every disclosure open, at 360 and at 360 with 125% text. The sheet keeps its own check.
      for (const pct of [100, 125]) {
        step(`promises-fit-${L}-360-${pct}`);
        await c.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
        await goTracker();
        await showAll(`[${current}]`, wantIds({}));
        await evaluate(ENLARGE(pct));
        await evaluate("document.querySelectorAll('#tracker details').forEach((d) => { d.open = true; }), true");
        await settle(200);
        const page = await evaluate("({ iw: innerWidth, sw: screen.width, doc: document.documentElement.scrollWidth })");
        if (page.iw > page.sw || page.doc > page.iw + 1) errors.push(`[${current}] the page with its evidence open overflows: ${JSON.stringify(page)}`);
        if (L === 'en') await checkRefs();
        await evaluate(ENLARGE(100));
        await go(`${baseUrl}${withL(`#results?m=${passed.join(',')}`)}`);
        await waitFor(() => evaluate("document.querySelector('.party-btn') !== null"));
        await evaluate(ENLARGE(pct));
        await openSheetOf('yisrael-beiteinu', Q);
        await evaluate("document.querySelectorAll('#sheet details').forEach((d) => { d.open = true; }), true");
        await settle(200);
        const fit = await evaluate("JSON.stringify({ iw: innerWidth, sw: screen.width, doc: document.documentElement.scrollWidth, sheetW: document.querySelector('#sheet').scrollWidth, sheetC: document.querySelector('#sheet').clientWidth })");
        const f = JSON.parse(fit);
        if (f.iw > f.sw || f.doc > f.iw + 1 || f.sheetW > f.sheetC + 1) errors.push(`[${current}] the sheet overflows: ${fit}`);
        await evaluate(ENLARGE(100));
        await closeSheet();
      }
      await setSize(SIZES[0]);
      const routed = "document.documentElement.classList.contains('ready') && document.body.dataset.view === 'method' && document.querySelector('#method #promises') !== null";
      const sit = await (async () => { await goTracker(); return evaluate("(() => { const a = document.querySelector('#tracker .promises-asym').nextElementSibling; return [a.classList.contains('promises-sit') ? a.textContent.trim() : null, document.querySelectorAll('#tracker .promises-sit').length]; })()"); })();
      if (JSON.stringify(sit) !== JSON.stringify(L === 'en' ? [T.sitWith, 1] : [null, 0])) errors.push(`[${current}] the "sit with" line belongs right under the asymmetry sentence, on the English page alone: ${JSON.stringify(sit)}`);
      if (L === 'en') await checkEnglish();
      if (L === 'he') {
      // The method page's group: the same asymmetry sentence and the rules' anchor, opened by #promises-rule, and by the
      // older #promises.
      for (const anchor of ['promises-rule', 'promises']) {
        step(anchor === 'promises' ? 'promises-method-anchor' : 'promises-method');
        await go(`${baseUrl}#${anchor}`);
        // Shown and routed: the group exists (as its loading line) before main() awaits the module and routes.
        await waitFor(() => evaluate(routed));
        const m = await evaluate("JSON.stringify({ open: document.querySelector('#method #promises')?.open, asym: document.querySelector('#method #promises .note')?.textContent.trim(), rule: !!document.querySelector('#method #promises #promises-rule') })");
        const mm = JSON.parse(m);
        if (!mm.open || mm.asym !== T.asymmetry || !mm.rule) errors.push(`[${current}] the method page's promises group: ${m}`);
      }
      }
      // English: the group's strings load for an English method page only, once, on a direct load and after the language
      // switch on a Hebrew method page (the Hebrew page fetches none of them). The data files are not needed there.
      if (L === 'en') for (const how of ['load', 'switch']) {
        step(`promises-method-en-${how}`);
        siteRequests = [];
        await go(`${baseUrl}#promises-rule${how === 'load' ? '?l=en' : ''}`);
        await waitFor(() => evaluate(routed));
        if (how === 'switch') {
          if (count(siteRequests, EN_STRINGS)) errors.push(`[${current}] the Hebrew method page fetched ${EN_STRINGS}`);
          await evaluate("document.querySelector('#lang-switch button').click()");
        }
        const enAsym = JSON.stringify(EN.promises.asymmetry);
        await waitFor(() => evaluate(`document.documentElement.lang === 'en' && document.querySelector('#method #promises .note')?.textContent.trim() === ${enAsym}`), 5000).catch(() => {});
        const g = await evaluate("JSON.stringify({ lang: document.documentElement.lang, open: document.querySelector('#method #promises')?.open, asym: document.querySelector('#method #promises .note')?.textContent.trim() ?? null })");
        const gg = JSON.parse(g);
        if (gg.lang !== 'en' || !gg.open || gg.asym !== EN.promises.asymmetry) errors.push(`[${current}] the English method page's promises group: want it open with "${EN.promises.asymmetry}", got ${g}`);
        if (count(siteRequests, EN_STRINGS) !== 1) errors.push(`[${current}] ${EN_STRINGS} fetched ${count(siteRequests, EN_STRINGS)} times, want once`);
        for (const f of ['/data/promises.json', '/data/promises.en.json']) if (count(siteRequests, f)) errors.push(`[${current}] the method page fetched ${f}`);
        const sitRule = await evaluate(`[...document.querySelectorAll('#promises-rule li')].filter((l) => l.textContent.includes(${JSON.stringify(EN.promises.sitWith)})).length`);
        if (sitRule !== 1) errors.push(`[${current}] the "sit with" sentence should open one rule, found in ${sitRule}`);
        siteRequests = null;
      }
    } else {
      // No card, no link, no page, and no file of the tracker is fetched: by the build view, by a sheet (from the matrix:
      // polls mode lists no party button on an empty #build), by the page's address or by the method page.
      step(`promises-none-${L}`);
      await setSize(SIZES[0]);
      siteRequests = [];
      const shown = passed.slice(0, 3);
      await go(`${baseUrl}${withL(`#results?m=${shown.join(',')}`)}`);
      await waitFor(() => evaluate("document.querySelector('.party-btn') !== null"));
      await openSheetOf(shown[0], Q);
      // Any fetch the sheet would start has started by now.
      await settle(300);
      if (await evaluate("!!document.querySelector('#sheet .promises, #sheet li.promise')")) errors.push(`[${current}] ${MODE} mode: the promises section must not show`);
      const WAYS = "document.querySelectorAll('.sheet-tracker, [data-key=\"gov-tracker\"], [data-key=\"home-tracker\"], a[href^=\"#tracker\"]').length";
      if (await evaluate(WAYS)) errors.push(`[${current}] ${MODE} mode: a link to the tracker shows`);
      await go(`${baseUrl}${withL('#tracker?party=likud')}`);
      await ready();
      await settle(300);
      const off = await evaluate(`JSON.stringify([document.body.dataset.view, document.querySelector('#tracker').children.length, ${WAYS}])`);
      if (off !== JSON.stringify(['build', 0, 0])) errors.push(`[${current}] ${MODE} mode: #tracker should open the build view, with no card and no page: ${off}`);
      if (siteRequests.some((p) => PROMISE_FILES.test(p))) errors.push(`[${current}] ${MODE} mode: a promises file was fetched: ${siteRequests.filter((p) => PROMISE_FILES.test(p)).join(', ')}`);
      await go(`${baseUrl}${withL('#method')}`);
      await waitFor(() => evaluate("document.querySelector('#method .mgroup') !== null"));
      if (await evaluate("!!document.querySelector('#method #promises')")) errors.push(`[${current}] ${MODE} mode: the method page must not have the promises group`);
      siteRequests = null;
    }
  }

  // Party sheet (#30): the sticky bar and its 44px close button stay fully inside the visible viewport at rest, mid-
  // scroll, at the end, after the viewport grows (the browser's bars hide: the sheet "expands") and after it shrinks
  // back (the bars return). Headless Chrome has no address bar, so resizing the viewport stands in for it. Also: the
  // "why this color" rows (badge line, then the sentence) in the cell sheet and in expanded pair rows (pair view and
  // the 2-member card), and the votes line's segments, each on one line, at normal and enlarged text.
  if (sec('party-sheet')) {
    // The one check without the reduced-motion emulation: with motion allowed the sheet slides in (animation "up") and
    // the gap chevron turns (.15s), and the sheet's ✕ is in place once it lands. Under reduce neither moves.
    for (const pref of ['no-preference', 'reduce']) {
      step(`sheet-motion-${pref}`);
      await motion(pref);
      await setSize(SIZES[0]);
      await go(`${baseUrl}#results?m=likud,yashar,together,otzma-yehudit,shas,utj`);
      await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"likud\"]') !== null && document.querySelector('#results .gap .chev') !== null"));
      await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
      await waitFor(() => evaluate("document.querySelector('#sheet').getAnimations().every((a) => a.playState !== 'running')"), 3000).catch(() => {});
      const m = JSON.parse(await evaluate(MOTION_JS));
      const slid = m.anims.filter((a) => a === 'sheet:up').length;
      const want = pref === 'reduce' ? { slid: 0, chev: '0s' } : { slid: 1, chev: '0.15s' };
      if (!m.open || slid !== want.slid || m.chev !== want.chev) errors.push(`[${current}] want the sheet open, ${want.slid} slide-in and a ${want.chev} chevron transition; got ${JSON.stringify(m)}`);
      if (pref === 'no-preference') { const x = await evaluate(SHEET_X); if (x !== 'ok') errors.push(`[${current}] sheet ✕ after the slide-in: ${x}`); }
    }
    let sheetRuns = 0;
    for (const w of [360, 375, 390]) {
      for (const l of ['he', 'en']) {
        const T = l === 'he' ? S : EN;
        const nmL = (id) => posCtx[l].byId.get(id).name;
        const sfx = l === 'en' ? '&l=en' : '';
        step(`sheet-${l}@${w}`);
        sheetRuns++;
        const metrics = (height) => c.send('Emulation.setDeviceMetricsOverride', { width: w, height, deviceScaleFactor: 2, mobile: true });
        await metrics(700);
        await go(`${baseUrl}#results?m=likud,yashar,together,otzma-yehudit,shas,utj${sfx}`);
        await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"likud\"]') !== null"));
        await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
        await settle(300);
        const sheetCheck = async (what) => { const r = await evaluate(SHEET_X); if (r !== 'ok') errors.push(`[${current}] ${what}: ${r}`); };
        await sheetCheck('at rest');
        await evaluate("(() => { const d = document.querySelector('#sheet'); d.scrollTop = 120; return true; })()");
        await settle(150);
        await sheetCheck('after a short scroll');
        await metrics(800); // the bars hide
        await settle(250);
        await sheetCheck('after the viewport grows');
        await evaluate("(() => { const d = document.querySelector('#sheet'); d.scrollTop = d.scrollHeight / 2; return true; })()");
        await settle(150);
        await sheetCheck('mid-scroll');
        await metrics(744); // the address bar returns
        await settle(250);
        await sheetCheck('after the viewport shrinks back');
        await metrics(632); // and a bottom bar too (Brave)
        await settle(250);
        await sheetCheck('after the viewport shrinks by both bars');
        await evaluate("(() => { const d = document.querySelector('#sheet'); d.scrollTop = d.scrollHeight; return true; })()");
        await settle(150);
        await sheetCheck('at the end');
        if (w === 375) await shoot({ width: w, height: 632, dpr: 2, mobile: true }, `sheet-party-scrolled-${l}.png`, false);
        // The votes line: three segments, none broken across lines, also with enlarged text.
        for (const pct of [100, 125]) {
          await evaluate(ENLARGE(pct));
          await settle(150);
          // #H3: the seats and its source on the main line, the vote share and the votes on the muted line.
          const segs = await evaluate(lineCount('#sheet .party-main .nw, #sheet .party-meta .nw'));
          if (RESULTS && (segs.length !== 5 || segs.some((n) => n > 1))) errors.push(`[${current}] the sheet's main and muted lines at ${pct}%: segments ${JSON.stringify(segs)} (want 5: seats, 2 sources, vote share, votes; one line each)`);
        }
        await evaluate(ENLARGE(100));
        // "Compare with…" (#6): choosing a party re-renders the sheet, and keyboard focus stays on the select.
        const cmp = await evaluate(`(() => { const s = document.querySelector('#sheet select[data-act="compare"]'); s.focus(); s.value = 'yashar';
          s.dispatchEvent(new Event('change', { bubbles: true })); const a = document.activeElement;
          return a?.matches('#sheet select[data-act="compare"]') && a.value === 'yashar' ? 'ok' : 'focus on ' + (a?.dataset?.act || a?.tagName) + ', value ' + a?.value; })()`);
        if (cmp !== 'ok') errors.push(`[${current}] party sheet "compare with": ${cmp}`);
        await evaluate("document.querySelector('#sheet').close()");
        await metrics(800);
        // Cell sheet: the why row.
        // No base: always the full cell (level, d, red, ref).
        const cell = /** @type {any} */ (matrixCell(posCtx[l], 'yashar', 'draft', ['likud', 'yashar', 'together', 'otzma-yehudit', 'shas', 'utj'], null));
        await evaluate("document.querySelector('.cell[data-party=\"yashar\"][data-topic=\"draft\"]').click()");
        await settle(250);
        const why = await evaluate(WHY_JS('#sheet'));
        const wantWhy = cell.d === 0 ? T.sheet.agree(nmL('yashar'), nmL(cell.ref)) : T.sheet.gapTitle(nmL('yashar'), nmL(cell.ref), cell.d);
        if (!why || !why.below || why.text !== wantWhy) errors.push(`[${current}] cell sheet why row: ${JSON.stringify(why)}, want "${wantWhy}" under the badge`);
        await evaluate("document.querySelector('#sheet').close()");
        // 2-member card and pair view: the first expanded row starts with the why row.
        const pr2 = pairSummary(posCtx[l], 'together', 'democrats').rows;
        const placed = pr2.findIndex((r) => r.level !== 'NONE');
        for (const [where, url, scope] of [['2-member card', `#results?m=together,democrats${sfx}`, '#results'], ['pair view', `#pair?p=together,democrats${sfx}`, '#pair-view']]) {
          await go(`${baseUrl}${url}`);
          await waitFor(() => evaluate(`document.querySelectorAll('${scope} .pair-row').length === 8`));
          await evaluate(`(() => { document.querySelectorAll('${scope} .pair-row')[${placed}].open = true; return true; })()`);
          await settle(150);
          const got = await evaluate(WHY_JS(`${scope} .pair-row[open] .pair-detail`));
          const r = pr2[placed];
          // The card lists its members in party order (by ballot letters when seats are hidden); the pair view keeps p=.
          const [x1, x2] = where === '2-member card' ? sortP(posCtx[l], ['together', 'democrats']) : ['together', 'democrats'];
          const want = r.d === 0 ? T.sheet.agree(nmL(x1), nmL(x2)) : T.sheet.gapTitle(nmL(x1), nmL(x2), r.d);
          if (!got || !got.below || got.text !== want) errors.push(`[${current}] ${where} why row: ${JSON.stringify(got)}, want "${want}" under the badge`);
          const first = await evaluate(`document.querySelector('${scope} .pair-row[open] .pair-detail').firstElementChild?.className`);
          if (first !== 'why-row') errors.push(`[${current}] ${where}: the why row must open the expanded row (first: ${first})`);
        }
      }
    }
    await setSize(SIZES[0]);
    // Mixed direction and one date format (#42), over every party's sheet (each topic's summary, quote attribution and
    // source line) and every party's pair view: in Hebrew, no Latin run outside a <bdi> in the attributions, summaries
    // and pair sentences (an outlet like "ynet" would otherwise flip the attribution's order). In both languages, no
    // zero-padded date (04.11.2026) next to the hand-written ones (4.11.2026).
    const allIds = posCtx.he.parties.map((p) => p.id);
    const passedIds = allIds.filter((id) => posCtx.he.passed(id));
    let sheetsScanned = 0;
    for (const l of ['he', 'en']) {
      step(`bidi-dates-${l}`);
      const sfx = l === 'en' ? '&l=en' : '';
      await go(`${baseUrl}#results?m=${passedIds.join(',')}${sfx}`);
      await waitFor(() => evaluate("document.querySelector('.party-btn') !== null && document.querySelector('#footer')?.children.length > 0"));
      const footerPadded = await evaluate(PADDED('#footer'));
      if (footerPadded.length) errors.push(`[${current}] the footer has zero-padded dates: ${footerPadded.join(' | ')}`);
      for (const id of allIds) {
        // A list under the threshold has its sheet button on the build view only (the below-threshold list).
        const btn = `document.querySelector('[data-act="party"][data-id="${id}"]')`;
        if (!(await evaluate(`${btn} !== null`))) {
          await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
          await waitFor(() => evaluate(`${btn} !== null`));
        }
        await evaluate(`${btn}.click()`);
        await waitFor(() => evaluate("document.querySelector('#sheet').open && document.querySelector('#sheet .profile') !== null"));
        const [latin, padded] = [l === 'he' ? await evaluate(LATIN_OUT('#sheet .q-by, #sheet .pos > p, #sheet .pair-sum')) : [], await evaluate(PADDED('#sheet'))];
        if (latin.length) errors.push(`[${current}] ${id}'s sheet: Latin outside <bdi>: ${latin.join(' | ')}`);
        if (padded.length) errors.push(`[${current}] ${id}'s sheet: zero-padded dates: ${padded.join(' | ')}`);
        await evaluate("document.querySelector('#sheet .sheet-close').click()");
        await waitFor(() => evaluate("!document.querySelector('#sheet').open"));
        sheetsScanned++;
      }
    }
    step('bidi-pair');
    for (const id of allIds) {
      const other = allIds.find((x) => x !== id);
      await go(`${baseUrl}#pair?p=${id},${other}`);
      await waitFor(() => evaluate("document.querySelectorAll('#pair-view .pair-row').length === 8"));
      await evaluate("document.querySelectorAll('#pair-view .pair-row').forEach((r) => { r.open = true; }), true");
      const latin = await evaluate(LATIN_OUT('#pair-view .pair-sum, #pair-view .q-by, #pair-view .pos > p'));
      if (latin.length) errors.push(`[${current}] the pair view ${id}+${other}: Latin outside <bdi>: ${latin.join(' | ')}`);
    }
    // Back and the sheet (#41). A sheet has its own history entry with the same URL: Back closes it and stays on the
    // view; a close (✕) goes back over the entry, so one Back then leaves the view; a reload with a sheet open does
    // the same. A link inside a sheet (the closest rule) leaves no entry behind it. The history here starts on #build,
    // so "leaves the view" is a same-document move back to it. Chrome keeps 50 entries per tab and, once full, drops the
    // oldest entry left without a user gesture (every scripted click here): each case starts from a fresh history.
    const backMembers = ['likud', 'yashar', 'together'];
    const backHash = `#results${qsOf(backMembers)}`;
    const toResults = async () => {
      await go(`${baseUrl}#build`);
      await ready();
      await c.send('Page.resetNavigationHistory');
      await evaluate(`location.hash = '${backHash}'`);
      await waitFor(() => evaluate("document.body.dataset.view === 'results' && document.querySelector('.party-btn[data-id=\"likud\"]') !== null"));
    };
    const openLikud = async () => {
      await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
      await waitFor(() => evaluate("document.querySelector('#sheet').open && history.state?.sheet === true"));
    };
    const backTo = async (want, what) => {
      await evaluate('history.back()');
      await waitFor(() => evaluate(`${SHEET_STATE} === ${JSON.stringify(JSON.stringify(want))}`), 3000).catch(() => {});
      const got = await evaluate(SHEET_STATE);
      if (got !== JSON.stringify(want)) errors.push(`[${current}] ${what}: want ${JSON.stringify(want)}, got ${got}`);
    };
    step('sheet-back');
    await toResults();
    await openLikud();
    await backTo(['results', backHash, false], 'Back with a sheet open should close it and stay on the view');
    await openLikud();
    await evaluate("document.querySelector('#sheet .sheet-close').click()");
    await waitFor(() => evaluate('!history.state?.sheet'), 3000).catch(() => {});
    await backTo(['build', `#build${qsOf(backMembers)}`, false], 'after ✕, one Back should leave the view');
    // Sheets opened and closed one after another, each before the last close's history.back() lands: no entries pile
    // up, so one Back still leaves the view.
    await toResults();
    for (const id of ['likud', 'yashar', 'together']) {
      await evaluate(`document.querySelector('.party-btn[data-id="${id}"]').click()`);
      await waitFor(() => evaluate('document.querySelector(\'#sheet\').open'));
      await evaluate("document.querySelector('#sheet .sheet-close').click()");
    }
    await waitFor(() => evaluate('!history.state?.sheet'), 3000).catch(() => {});
    await backTo(['build', `#build${qsOf(backMembers)}`, false], 'three sheets opened and closed in a row, then one Back, should leave the view');
    step('sheet-reload');
    await toResults();
    await openLikud();
    await c.send('Page.reload');
    await waitFor(() => evaluate("document.querySelector('.party-btn[data-id=\"likud\"]') !== null && !history.state?.sheet"));
    await settle(200);
    await backTo(['build', `#build${qsOf(backMembers)}`, false], 'a reload with a sheet open, then one Back, should leave the view');
    if (RESULTS) {
      step('sheet-link');
      await toResults();
      await evaluate("document.querySelector('.party-btn[data-id=\"likud\"]').click()");
      await waitFor(() => evaluate("document.querySelector('#sheet [data-act=\"closest\"]') !== null"));
      await evaluate("document.querySelector('#sheet [data-act=\"closest\"]').click()");
      await waitFor(() => evaluate("document.querySelector('#sheet a[href=\"#closest-rule\"]') !== null"));
      await evaluate("document.querySelector('#sheet a[href=\"#closest-rule\"]').click()");
      await waitFor(() => evaluate("document.body.dataset.view === 'method' && !document.querySelector('#sheet').open"), 3000).catch(() => {});
      const onMethod = await evaluate(SHEET_STATE);
      if (!onMethod.startsWith('["method","#closest-rule')) errors.push(`[${current}] the closest-rule link should close the sheet and open the method page, got ${onMethod}`);
      await backTo(['results', backHash, false], 'Back from a link followed inside a sheet should return to the view');
    }
    // The share fallback (#41): without Web Share, the clipboard gets the text and the link, as the WhatsApp link sends
    // them, in both languages (and in hidden mode, the same text with no seats: it never had any).
    step('share-fallback');
    for (const l of ['he', 'en']) {
      await go(`${baseUrl}#results${qsOf(backMembers)}${l === 'en' ? '&l=en' : ''}`);
      await waitFor(() => evaluate("document.querySelector('[data-act=\"share\"]') !== null"));
      await evaluate("(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); window.__copied = null; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__copied = t; } }, configurable: true }); return true; })()");
      await evaluate("document.querySelector('[data-act=\"share\"]').click()");
      await waitFor(() => evaluate('window.__copied !== null'), 3000).catch(() => {});
      const [copied, wa, toastText] = await evaluate("JSON.stringify([window.__copied, document.querySelector('#results a[href^=\"https://wa.me/\"]')?.href ?? '', document.querySelector('#toast, .toast')?.textContent ?? ''])").then(JSON.parse);
      const want = shareTextFor(l, { base: null, members: backMembers, supporters: [], abstainers: [] });
      const waText = wa ? new URL(wa).searchParams.get('text') : null;
      if (!copied?.startsWith(`${want}\n`) || copied !== waText) errors.push(`[${current}] the share fallback (${l}) should copy the text and the link, as WhatsApp sends them: ${JSON.stringify(copied)} vs ${JSON.stringify(waText)}`);
      const T = l === 'he' ? S : EN;
      if (!toastText.includes(T.share.copied)) errors.push(`[${current}] the share fallback (${l}) toast should say "${T.share.copied}", got "${toastText}"`);
    }
    log(`  ✓ party sheet: ${sheetRuns} runs (360/375/390 × he/en): close inside the visible viewport at rest, scrolled, grown and shrunk; why rows; votes line; compare-with focus`);
    log(`  ✓ sheets and Back (#41): Back closes, ✕ then Back leaves, no entries pile up, reload then Back leaves${RESULTS ? ', an in-sheet link leaves none' : ''}; the share fallback copies the text and the link (he/en)`);
    log(`  ✓ bidi and dates (#42): ${sheetsScanned} party sheets (he/en) and ${allIds.length} pair views: no Latin outside <bdi> in Hebrew, no zero-padded date`);
  }

  // Fit (#35): at phone widths, with normal and enlarged text (root and body at 125%, standing in for a wider device
  // font such as Samsung's Hebrew one, or user text scaling): every matrix header's text stays inside its column and the
  // viewport, is vertical with its text next to the cells, the matrix and the page never scroll sideways, the overview
  // labels stay inside their tiles, the vote line breaks only between its segments, the header bar neither overflows nor
  // overlaps, and the task cards hold their content.
  const FIT_MEMBERS = 'm=likud,yashar,together,otzma-yehudit,shas,utj';
  if (sec('fit')) {
    let fitRuns = 0;
    for (const w of [360, 375, 390, 412]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 2, mobile: true });
      for (const l of ['he', 'en']) {
        for (const pct of [100, 125]) {
          step(`fit-${l}@${w}-${pct}%`);
          fitRuns++;
          await go(`${baseUrl}#results?${FIT_MEMBERS}${l === 'en' ? '&l=en' : ''}`);
          await waitFor(() => evaluate("document.querySelectorAll('#matrix .topic-btn').length === 8 && document.querySelector('#results .seg') !== null"));
          await evaluate(ENLARGE(pct));
          await settle(250);
          for (const b of await evaluate(FIT_RESULTS)) errors.push(`[${current}] ${b}`);
          // The header on one line at normal text size (#35), also with a wider device font (simulated: +0.08em letter
          // spacing, about 15% wider), which the CSS-only tightening absorbs (#36, no fit script). It may wrap only with enlarged text.
          if (pct === 100) {
            const oneLine = async (ls) => evaluate(`(() => { const bar = document.querySelector('.topbar-in'); bar.style.setProperty('letter-spacing', '${ls}em'); dispatchEvent(new Event('resize'));
              const [a, b] = [bar.querySelector('.brand'), bar.querySelector('.topnav')].map((e) => e.getBoundingClientRect()); const one = !(b.top >= a.bottom - 1 || a.top >= b.bottom - 1);
              const fits = bar.scrollWidth <= bar.clientWidth + 1; bar.style.removeProperty('letter-spacing'); dispatchEvent(new Event('resize')); return one && fits; })()`);
            if (!(await oneLine(0))) errors.push(`[${current}] the header bar wraps at normal text size`);
            if (!(await oneLine(0.08))) errors.push(`[${current}] the header bar wraps with a slightly wider font (the header's tightening should absorb it)`);
          }
          if (SHOTS && w === 375 && pct === 100) {
            // The matrix at 375 in each language, for the report (smoke/matrix-<lang>-375.png).
            const clip = await evaluate("(() => { const t = document.querySelector('#matrix .table-wrap'); const r = t.getBoundingClientRect(); return { x: 0, y: r.top + scrollY - 8, width: innerWidth, height: Math.ceil(r.height) + 16, scale: 1 }; })()");
            const shot = await c.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
            writeFileSync(join(OUT, `matrix-${l}-375.png`), Buffer.from(shot.data, 'base64'));
          }
          await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
          await waitFor(() => evaluate("document.querySelectorAll('.task').length > 0"));
          await evaluate(ENLARGE(pct));
          await settle(250);
          for (const b of await evaluate(FIT_BUILD)) errors.push(`[${current} build] ${b}`);
        }
      }
    }
    // #H1: what the reader came for comes first. On the members-only reference link, the gap cards' title starts within
    // the first screen on a phone and on a desktop, in both languages.
    for (const [w, h, mobile] of /** @type {[number, number, boolean][]} */ ([[390, 844, true], [1280, 800, false]])) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
      for (const l of ['he', 'en']) {
        step(`fit-first-screen-${l}@${w}x${h}`);
        fitRuns++;
        await go(`${baseUrl}#results?b=together&m=likud,yashar,otzma-yehudit${l === 'en' ? '&l=en' : ''}`);
        await waitFor(() => evaluate("document.querySelector('#results .overall + .card h3') !== null"));
        await settle(250);
        const top = await evaluate("(() => { window.scrollTo(0, 0); return Math.round(document.querySelector('#results .overall + .card h3').getBoundingClientRect().top); })()");
        if (!(Number(top) < h - 24)) errors.push(`[${current}] the gap cards' title starts at ${top}px, below the first screen (${h}px)`);
      }
    }
    await setSize(SIZES[0]);
    log(`  ✓ fit: ${fitRuns} runs (360/375/390/412 × he/en × text 100%/125%): matrix headers (one card per column), overview, header bar (one line at 100%, also with a wider font), task cards; the gap cards within the first screen (390×844, 1280×800)`);
  }

  // Never broken inside (#30/#31/#34): a party name, an outlet or person's name, or a number pair ("53 מול 67", "53 מתוך
  // 61", "59 vs 61") stays on one line in the red-line lines, the "בלי X" rows, the completions card and the scenario
  // sources, at 360/375 in both languages with normal and enlarged text. The pattern is built here and passed as JSON.
  let nbRuns = 0;
  let nbSeen = 0;
  if (RESULTS && sec('nobreak')) {
    const { scenarios } = loadData();
    for (const w of [360, 375, 390]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 2, mobile: true });
      for (const l of ['he', 'en']) {
        const loc = (x) => (l === 'en' ? { ...x, ...x.en } : x);
        const T = l === 'en' ? EN : S;
        // A party's reply prefix stays whole up to its colon ("תגובת יהדות התורה:").
        const replyPrefix = (x) => { const r = sourceReply(x); return r && T.presets.replyBy[r.kind](posCtx[l].byId.get(r.party).name).trim(); };
        // #H2: the header's base tag ("★ ביחד (הבסיס במפה)") stays whole too.
        // #57: the government's lines too (its sources' outlets, and a person named in its note, e.g. a list's leader).
        const govSources = GOV ? [...GOV.sources, ...GOV.notes.flatMap((n) => n.sources)].map(loc) : [];
        const names = [...posCtx[l].parties.map((p) => p.name), ...posCtx[l].parties.map((p) => T.results.baseTag(p.name)), ...scenarios.scenarios.flatMap((sc) => sc.sources.map(loc)).flatMap((x) => [x.outlet, x.by, replyPrefix(x)]).filter(Boolean),
          ...govSources.map((x) => x.outlet), ...(GOV ? posCtx[l].parties.map((p) => p.leader) : [])];
        const L = l === 'en' ? '&l=en' : '';
        for (const pct of [100, 125]) {
          step(`nobreak-${l}@${w}-${pct}%`);
          nbRuns++;
          for (const [url, sels, ready] of /** @type {[string, string[], string][]} */ ([
            [`#results?m=yashar,together,democrats,yisrael-beiteinu,utj,shas${L}`, ['#results .redlines-line', '#results .seats-card .dep-list', '#results-coalition .seats-compact'], "document.querySelector('#results .seats-card .dep-list li') !== null"],
            [`#results?m=yashar,together,democrats,yisrael-beiteinu${L}`, ['#results .completions'], "document.querySelector('#results .completions li') !== null"],
            // The base tag in the coalition header: the reported case (390px) and a long name.
            [`#results?b=together&m=likud,yashar,otzma-yehudit${L}`, ['#results-coalition .coalition-line'], "document.querySelector('#results-coalition .coalition-line')?.textContent.includes('★') === true"],
            [`#results?b=religious-zionism&m=likud,religious-zionism,otzma-yehudit,shas,utj${L}`, ['#results-coalition .coalition-line'], "document.querySelector('#results-coalition .coalition-line')?.textContent.includes('★') === true"],
            [`#build${l === 'en' ? '?l=en' : ''}`, ['#presets .scen-src'], "document.querySelector('#presets .scen-src') !== null"],
            // #57: the government's header and its lines in the seats card.
            ...(GOV ? [[`${at('results', serializeState(ctx, govState(GOV)))}${L}`, ['#results-coalition .gov-head', '#results .gov-vote'], "document.querySelector('#results .gov-vote') !== null"]] : []),
          ])) {
            await go(`${baseUrl}${url}`);
            await waitFor(() => evaluate(ready));
            await evaluate("(() => { document.querySelectorAll('#presets details, details.dep').forEach((d) => { d.open = true; }); return true; })()");
            await evaluate(ENLARGE(pct));
            await settle(250);
            const r = await evaluate(NOBREAK_JS(sels, names));
            nbSeen += r.seen;
            for (const b of r.bad) errors.push(`[${current} ${url.split('?')[0]}] ${b}`);
          }
          // Each scenario source's "<ב/ב-><outlet>, <d.m>" (several text nodes, so checked as an element) is on one line.
          const split = await evaluate("[...document.querySelectorAll('#presets .scen-src .nw')].filter((e) => new Set([...e.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size > 1).map((e) => e.innerText)");
          for (const t of split) errors.push(`[${current} #build] "${t}" breaks across lines`);
        }
      }
    }
    if (!nbSeen) errors.push('[nobreak] the check found no names or number pairs to check');
    await setSize(SIZES[0]);
    log(`  ✓ never broken inside: ${nbRuns} runs (360/375/390 × he/en × 100%/125%), ${nbSeen} names and number pairs checked`);
  }
  // The factions' recommendations to the President (#4). Results mode: in the build section's seats box, the line comes
  // right after the CEC results line and its positions-as-of line (before any number) and opens the sheet. The sheet: the source line first, then the mandate sentence,
  // the office's tally (verbatim, attributed), then one row per list in the Knesset in party order, each with its own
  // president.gov.il release (the /en/ page in English), no candidate colors, no Hebrew in English, the ✕ in view (#30),
  // focus back on the line after closing. Each party sheet carries its faction's line; a list outside the Knesset has
  // none. Polls modes: nothing of this anywhere.
  // Loading (#45). A shared results link and the method page land without a layout shift (the shell waits for the first
  // render), with each data file fetched once (the preloads are the ones the app uses). When the data can't load, the
  // message shows in the link's language; when app.js never runs, the CSS shows the shell after 3s (no blank page).
  if (sec('load')) {
    await setSize(SIZES[0]);
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}` });
    // A slow phone (4× CPU, a 150ms round trip, as Lighthouse's mobile run): on a fast machine the old skeleton moved before
    // the first paint, so no shift was measured. Throttled, the old shell measures 0.95 here, as Lighthouse did.
    const throttle = async (on) => {
      await c.send('Emulation.setCPUThrottlingRate', { rate: on ? 4 : 1 });
      await c.send('Network.emulateNetworkConditions', on ? { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 } : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    };
    for (const [name, hash] of [['results', `#results?m=likud,yashar,together,democrats,yisrael-beiteinu`], ['method', '#method']]) {
      step(`load-${name}`);
      await throttle(true);
      siteRequests = [];
      await go(`${baseUrl}${hash}`);
      await waitFor(() => evaluate("document.documentElement.classList.contains('ready') && document.querySelector('#footer')?.children.length > 0"), 30000).finally(() => throttle(false));
      await settle(600);
      const [cls, visible] = await evaluate(`JSON.stringify([window.__cls, ${SHELL_SHOWN_JS}])`).then(JSON.parse);
      if (!(cls < 0.1)) errors.push(`[${current}] ${name}: layout shift ${cls.toFixed(3)} on load (want < 0.1)`);
      if (!visible) errors.push(`[${current}] ${name}: the shell is still hidden after the first render`);
      const twice = ['parties', 'topics', 'positions', 'meta'].map((f) => [f, siteRequests.filter((p) => p.endsWith(`/data/${f}.json`)).length]).filter(([, n]) => n !== 1);
      if (twice.length) errors.push(`[${current}] ${name}: each data file is fetched once (the preload is used): ${twice.map(([f, n]) => `${f}.json × ${n}`).join(', ')}`);
      siteRequests = null;
    }
    // The failures are deliberate: their own blocked-request and failed-fetch errors are expected, nothing else.
    const blocked = async (urls, fn) => {
      const keep = errors.length;
      await c.send('Network.setBlockedURLs', { urls });
      try { await fn(); } finally { await c.send('Network.setBlockedURLs', { urls: [] }); }
      const own = errors.splice(keep);
      // A blocked request fails with an empty errorText (or ERR_BLOCKED_BY_CLIENT), and the app logs its failed fetch.
      errors.push(...own.filter((e) => !/request failed: (net::ERR_BLOCKED_BY_CLIENT)?$|ERR_BLOCKED_BY_CLIENT|Failed to fetch/.test(e)));
    };
    for (const l of ['he', 'en']) {
      const T = l === 'he' ? S : EN;
      step(`load-error-${l}`);
      await blocked(['*/data/meta.json'], async () => {
        await go(`${baseUrl}#results?m=likud,yashar${l === 'en' ? '&l=en' : ''}`);
        await waitFor(() => evaluate("document.documentElement.classList.contains('ready')"), 5000).catch(() => {});
        const got = await evaluate(`JSON.stringify([${SHELL_SHOWN_JS}, document.querySelector('.view:not([hidden]) .empty')?.textContent ?? null])`);
        if (got !== JSON.stringify([true, T.loadError])) errors.push(`[${current}] with the data blocked, the load error should show in ${l}: [shell shown, message] = ${got}`);
      });
    }
    step('load-no-js');
    await blocked(['*/js/app.js'], async () => {
      await go(`${baseUrl}#build`);
      await sleep(1000);
      const early = await evaluate(SHELL_SHOWN_JS);
      await sleep(2800);
      const late = await evaluate(SHELL_SHOWN_JS);
      if (early || !late) errors.push(`[${current}] with app.js blocked, the shell should stay hidden at 1s and show by 3.8s (got ${early} then ${late})`);
    });
    log('  ✓ load (#45): no layout shift on a results link and #method, each data file fetched once; the load error in he/en; the shell shows without app.js');
  }

  if (sec('recs')) {
    const { recommendations: recs } = loadData();
    let recRuns = 0;
    for (const w of RESULTS ? [360, 390] : [390]) {
      await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 2, mobile: true });
      for (const l of ['he', 'en']) {
        step(`recs-${l}@${w}`);
        recRuns++;
        const T = l === 'en' ? EN : S;
        const R = T.recs;
        const lc = posCtx[l];
        const nm = (id) => lc.byId.get(id).name;
        const leader = (id) => (id ? lc.byId.get(id).leader : null);
        const loc = (x) => (l === 'en' ? { ...x, ...x.en } : x);
        await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
        await waitFor(() => evaluate("document.querySelector('#builder .plist') !== null"));
        const line = await evaluate(LINE_JS);
        if (!RESULTS) {
          if (line.any) errors.push(`[${current}] polls mode must show no recommendations line`);
          continue;
        }
        const want = `${R.open(R.range(recs.consultations.from, recs.consultations.to))} ›`;
        if (!line.line || line.text !== want) errors.push(`[${current}] seats box line: ${JSON.stringify(line.text)}, want ${JSON.stringify(want)}`);
        if (!line.afterSrc) errors.push(`[${current}] the recommendations line must come right after the CEC results line and its positions-as-of line`);
        if (line.h < 44) errors.push(`[${current}] the recommendations line is ${line.h}px tall (want a 44px target)`);
        if (line.overflow) errors.push(`[${current}] horizontal overflow on the build view`);
        await evaluate("document.querySelector('[data-act=\"recs\"]').focus(), document.querySelector('[data-act=\"recs\"]').click()");
        await settle(250);
        const got = await evaluate(SHEET_RECS);
        if (!got) { errors.push(`[${current}] the recommendations sheet did not open`); continue; }
        const m = loc(recs.mandate);
        const day = R.date(m.date);
        const wantRows = recommendationRows(lc, recs).map((x) => loc(x)).map((f) => ({ id: f.partyId, cells: [nm(f.partyId), leader(f.recommended) ?? R.none, T.presets.shortDate(f.date)], href: f.sourceUrl, ext: true, label: R.rowSource(nm(f.partyId), R.date(f.date)) }));
        if (got.title !== R.title) errors.push(`[${current}] sheet title ${JSON.stringify(got.title)}`);
        if (!got.order) errors.push(`[${current}] the sheet must open with the source line, then the mandate, the tally, the table`);
        if (got.src !== `${R.source} ${R.office}, ${day}` || got.srcHref !== m.sourceUrl) errors.push(`[${current}] source line ${JSON.stringify(got.src)} → ${got.srcHref}`);
        if (got.mandate !== R.mandate[m.kind](day, leader(m.partyId))) errors.push(`[${current}] mandate sentence ${JSON.stringify(got.mandate)}`);
        const q = l === 'he' ? `״${m.quote}״` : `“${m.quote}”`;
        // The tally from an earlier release than the mandate (#39) carries that release's date and link.
        if (got.quote !== q || got.by !== R.tallyBy(m.tallyDate ? R.date(m.tallyDate) : day)) errors.push(`[${current}] tally ${JSON.stringify(got.quote)} / ${JSON.stringify(got.by)}`);
        if (got.byHref !== (m.tallySourceUrl ?? null)) errors.push(`[${current}] tally link ${got.byHref}, want ${m.tallySourceUrl ?? 'none'}`);
        if (JSON.stringify(got.rows) !== JSON.stringify(wantRows)) errors.push(`[${current}] rows ${JSON.stringify(got.rows)}, want ${JSON.stringify(wantRows)}`);
        // Only the President's office's own pages: Hebrew ones on the Hebrew page, /en/ ones in English.
        const page = l === 'en' ? PRESIDENT_EN : PRESIDENT_HE;
        for (const href of [got.srcHref, ...(got.byHref ? [got.byHref] : []), ...got.rows.map((r) => r.href)]) if (!page.test(href ?? '')) errors.push(`[${current}] source ${href} is not a ${l === 'en' ? 'president.gov.il/en/' : 'Hebrew president.gov.il'} page`);
        if (got.styled) errors.push(`[${current}] ${got.styled} styled element(s) in the table rows: every candidate gets the same neutral look`);
        if (l === 'en' && got.hebrew) errors.push(`[${current}] Hebrew in the English sheet`);
        if (got.overflow) errors.push(`[${current}] the sheet overflows horizontally`);
        const x = await evaluate(SHEET_X);
        if (x !== 'ok') errors.push(`[${current}] sheet ✕: ${x}`);
        await evaluate("document.querySelector('#sheet .sheet-close').click()");
        await settle(200);
        const back = await evaluate("({ open: document.querySelector('#sheet').open, focus: document.activeElement?.dataset?.act ?? null })");
        if (back.open || back.focus !== 'recs') errors.push(`[${current}] after ✕: ${JSON.stringify(back)} (want closed, focus on the line)`);
        // Party sheets: each list in the Knesset carries its line, a list outside it none.
        // The matrix lists the members only: all the lists in the Knesset at once, so every party sheet opens from it.
        await go(`${baseUrl}#results?m=${passedIds.join(',')}${l === 'en' ? '&l=en' : ''}`);
        await waitFor(() => evaluate(`document.querySelectorAll('.party-btn').length === ${passedIds.length}`));
        for (const f of recs.factions.map(loc)) {
          await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
          await evaluate(`document.querySelector('.party-btn[data-id="${f.partyId}"]').click()`);
          await settle(150);
          // #H3: on the main line, after the seats and their source: the recommendation, then its own short source.
          const p = await evaluate("(() => { const e = document.querySelector('#sheet .recs-party'); const src = e?.nextElementSibling; return e && { text: e.textContent.replace(/\\s+/g, ' ').trim(), src: src?.textContent.trim(), href: src?.querySelector('a')?.getAttribute('href'), inMain: e.parentElement?.classList.contains('party-main') && e.parentElement.querySelector('a')?.getAttribute('href') !== src?.querySelector('a')?.getAttribute('href') }; })()");
          const wantText = R.partyLine(T.presets.shortDate(f.date), leader(f.recommended));
          const wantSrc = `(${T.elected.srcLabel}: ${R.partySource})`;
          if (!p || p.text !== wantText || p.src !== wantSrc || p.href !== f.sourceUrl || !p.inMain) errors.push(`[${current}] party sheet ${f.partyId}: ${JSON.stringify(p)}, want "${wantText} ${wantSrc}" → ${f.sourceUrl}, on the main line after the seats`);
        }
        await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
        for (const id of ctx.parties.filter((p) => !ctx.passed(p.id)).map((p) => p.id)) {
          await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
          await waitFor(() => evaluate(`document.querySelector('[data-act="party"][data-id="${id}"]') !== null`));
          await evaluate(`document.querySelector('[data-act="party"][data-id="${id}"]').click()`);
          await settle(150);
          if (await evaluate("document.querySelector('#sheet').open && document.querySelector('#sheet .recs-party') !== null")) errors.push(`[${current}] ${id} is not in the Knesset but its sheet shows a recommendation`);
          await evaluate("(() => { const d = document.querySelector('#sheet'); if (d.open) d.close(); return true; })()");
        }
        if (w === 390) {
          await go(`${baseUrl}#build${l === 'en' ? '?l=en' : ''}`);
          await waitFor(() => evaluate("document.querySelector('[data-act=\"recs\"]') !== null"));
          await evaluate("document.querySelector('[data-act=\"recs\"]').click()");
          await settle(250);
          await shoot({ width: w, height: 800, dpr: 2, mobile: true }, `sheet-recs-${l}.png`, false);
          await evaluate("document.querySelector('#sheet').close()");
        }
      }
    }
    await setSize(SIZES[0]);
    log(`  ✓ recommendations: ${recRuns} runs${RESULTS ? ` (360/390 × he/en), ${recs.factions.length} party sheets each` : ' (absent in this mode)'}`);
  }
  endSection();
  log(`  ${MODE}: ${Math.round((Date.now() - t0) / 1000)}s (${sectionTimes.join(', ')})`);
  toLog(`  settle: ${settles.n} waits, ${settles.capped} reached their cap`);
  c.close();
} catch (e) {
  errors.push(`smoke failed: ${/** @type {Error} */ (e).message}`);
} finally {
  cleanup();
}

if (onProd && beacons.length === 0) errors.push('no GoatCounter beacon seen on production: the privacy check did not run');
if (!onProd && beacons.length > 0) errors.push(`${beacons.length} GoatCounter beacon(s) sent from a non-production host (${new URL(baseUrl).host}); only ${PROD_HOST} may count`);

if (errors.length) {
  // stdout: the first 10 errors, each cut at 400 characters; the log has them all in full.
  toLog(`✗ ${errors.length} error(s):\n  ` + errors.join('\n  '));
  const cut = (e) => (e.length > 400 ? `${e.slice(0, 400)}…` : e);
  writeSync(2, `✗ ${errors.length} error(s) [${MODE}]:\n  ${errors.slice(0, 10).map(cut).join('\n  ')}\n`
    + `  ${errors.length > 10 ? `… ${errors.length - 10} more; ` : ''}all of them in ${rel(LOG)}\n`);
  const again = failedSections.has('*') ? [...ONLY] : SECTIONS.filter((x) => failedSections.has(x));
  const rerun = ['node scripts/smoke.mjs', base, `--mode=${MODE}`, again.length < SECTIONS.length ? `--only=${again.join(',')}` : null, '--shots'].filter(Boolean).join(' ');
  logErr(`  rerun: ${rerun}`);
  exitCode = 1;
} else {
  log(`✓ no console errors (log: ${rel(LOG)}${SHOTS ? `, screenshots in ${rel(OUT)}/` : ''})`);
  log(`  GoatCounter beacons intercepted: ${beacons.length}${onProd ? ' (none carried coalition data)' : ' (none expected off production)'}`);
}
process.exit(exitCode);

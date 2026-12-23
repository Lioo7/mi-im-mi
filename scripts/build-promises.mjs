// Builds site/data/promises.json (#74) from the reviewed research (research/, gitignored). Never edit the output by hand.
// Usage: node scripts/build-promises.mjs [--asOf=YYYY-MM-DD]   (default: today in Israel)
// 1. Reruns research/audit/tools/j2b-statuses.mjs with the same asOf: it computes every label from its rule and the
//    recorded facts, and stops on an item whose date has come (it names the item, whose new label, reason and evidence
//    are then written in research/j2b-map.json). Nothing is written in that case.
// 2. Takes the Hebrew reasons, context lines, quotes and evidence from research/j2b-map.json, and the MK notes and the
//    post-election statements from the J1 research.
// 3. Checks it all with validatePromises (lib.mjs), the clause check against the agreements' text included, then writes
//    promises.json and meta.json → promiseParties (the parties with items).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, DATA, PROMISES_FILE, readJson, writeJson, exists, loadData, validatePromises } from './lib.mjs';
import { promiseOrder } from '../site/js/compat.js';

const R = join(ROOT, 'research');
const arg = process.argv.find((a) => a.startsWith('--asOf='))?.slice(7);
const asOf = arg ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`bad --asOf ${asOf}`);
/** @typedef {Record<string, any>} Rec */
/** @param {string} f */
const need = (f) => { const p = join(R, f); if (!exists(p)) throw new Error(`missing research/${f} (the build runs only where the research is)`); return p; };

/** @param {string} tool */
const run = (tool) => {
  try { execFileSync(process.execPath, [need(`audit/tools/${tool}`), `--asOf=${asOf}`], { stdio: ['ignore', 'ignore', 'inherit'] }); }
  catch { console.error(`✗ ${tool} stopped (above). ${PROMISES_FILE} was not written.`); process.exit(1); }
};
run('j2b-statuses.mjs');
run('j-statuses.mjs'); // the MK notes and the post-election statements only

const { rows } = readJson(need('j2b-statuses.json'));
/** @type {Record<string, Rec>} */
const evidenceMap = readJson(need('j2b-map.json')).evidence;
const old = readJson(need('j-statuses.json'));
const clauseFile = readJson(need('j-clauses.json'));
/** @type {Rec} */
const he = readJson(need('j-he.json'));
const { parties, topics, scenarios, meta } = loadData();
if (!scenarios?.government) throw new Error('scenarios.json has no government');
const PROTOCOL = scenarios.government.vote.url;
/** @type {Record<string, Rec>} */
const agreementsById = Object.fromEntries(clauseFile.agreements.map((/** @type {Rec} */ a) => [a.id, a]));
/** @type {Record<string, Rec>} */
const clausesById = Object.fromEntries(clauseFile.clauses.map((/** @type {Rec} */ c) => [c.id, c]));

/** @type {string[]} */
const errors = [];
/** @type {Record<string, Rec>} */
const evidence = {};
/** @type {Record<string, Rec>} */
const agreements = {};
/** @param {string} id */
const useEvidence = (id) => {
  if (evidence[id]) return id;
  const e = evidenceMap[id];
  /** @type {Rec} */
  const out = { he: e.he, url: e.url };
  if (e.also) out.alsoUrl = e.also;
  if (e.media) out.media = true;
  if (e.item) out.url = rows.find((/** @type {Rec} */ r) => r.id === e.item).sourceUrl; // another item's quote: its own source
  if (e.clause) {
    const c = clausesById[e.clause];
    const a = agreementsById[c.agreement];
    agreements[a.id] ??= { title: a.title, date: a.date ?? null, url: a.url, dir: a.dir };
    out.url = c.url;
    out.clause = { agreement: a.id, section: c.section, page: c.page };
  }
  evidence[id] = out;
  return id;
};
/** @param {string | null | undefined} s */
const stripTr = (s) => s?.replace(/\s*\(תרגום חופשי[^)]*\)\s*$/, '') ?? null;

const items = rows.filter((/** @type {Rec} */ r) => !r.removed).map((/** @type {Rec} */ r) => {
  const quote = r.newQuote ?? r.quote;
  const arabic = /[\u0600-\u06FF]/.test(quote);
  return {
    id: r.id, party: r.party, kind: r.kind, topic: r.topic ?? null,
    speaker: r.newSpeaker ?? r.speaker, date: r.date, context: r.context ?? null,
    quote, contextAfter: r.contextAfter ?? null, quoteTranslation: arabic ? stripTr(r.quoteTranslation) : null, quoteTranslatedBy: arabic ? 'האתר' : null,
    sourceUrl: r.sourceUrl, status: r.label, reason: r.he, note: r.note ?? null,
    evidence: r.evidence.map(useEvidence), dueDate: r.due ?? null,
  };
}).sort(promiseOrder);

/** @type {Record<string, Rec[]>} */
const mkNotes = {};
for (const [p, notes] of Object.entries(/** @type {Record<string, Rec[]>} */ (old.mkNotes))) {
  mkNotes[p] = notes.map((n) => {
    const text = /^voted against/.test(n.act) ? he.mkNotes.against : he.mkNotes[n.mk];
    if (!text) errors.push(`MK note ${n.mk}: no Hebrew`);
    return { mk: n.mk, he: text ?? '', url: /knesset\.gov\.il\/OdataV4/.test(n.url) ? PROTOCOL : n.url };
  });
}
/** @type {Record<string, Rec[]>} */
const relatedStatements = {};
for (const r of old.rows) for (const s of r.relatedStatements ?? []) {
  const list = (relatedStatements[s.party] ??= []);
  if (!list.some((x) => x.url === s.url)) list.push({ topic: s.topic, channel: he.relatedStatements.channel, date: s.date, time: s.time, url: s.url, exchange: s.exchange, note: he.relatedStatements.effect });
}

const out = { asOf, note: 'Generated by scripts/build-promises.mjs from the reviewed research (#70, #74). Never edit by hand.', government: scenarios.government, agreements, evidence, items, mkNotes, relatedStatements };
const newMeta = { ...meta, promiseParties: parties.map((p) => p.id).filter((id) => items.some((/** @type {Rec} */ i) => i.party === id)) };
/** @param {string} dir */
const agreementText = (dir) => { const f = join(R, 'agreements', dir, 'text.txt'); return exists(f) ? readFileSync(f, 'utf8') : null; };
errors.push(...validatePromises(out, { parties, topics, scenarios, meta: newMeta, agreementText }));
if (errors.length) { console.error(`✗ ${errors.length} problem(s), nothing was written:\n  ${errors.join('\n  ')}`); process.exit(1); }
writeJson(join(DATA, PROMISES_FILE), out);
writeJson(join(DATA, 'meta.json'), newMeta);
console.log(`✓ ${PROMISES_FILE}: ${items.length} items, asOf ${asOf}; ${rows.length - items.length} removed`);

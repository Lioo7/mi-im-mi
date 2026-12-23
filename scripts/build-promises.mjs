// Builds site/data/promises.json (#74) from the J1 research (research/, gitignored). Never edit the output by hand.
// Usage: node scripts/build-promises.mjs [--asOf=YYYY-MM-DD]   (default: today in Israel)
// 1. Reruns research/audit/tools/j-statuses.mjs with the same asOf, so a due-date state is never stale.
// 2. Keeps the verified items only: not failed verification, not a duplicate, and (owner, 23.12.2026) not an outlet's
//    English rendering of words said in another language unless the original is in research/j2-overrides.json.
// 3. Writes our Hebrew: fixed sentences per mechanical rule (below), and research/j-he.json for the rest. A shown
//    item, act or MK note with no Hebrew fails the build.
// 4. Checks it all with validatePromises (lib.mjs), the clause substring check included, then writes the file and
//    research/audit/j2-build.json (the counts per party and status and every item dropped, for the owner only).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, DATA, PROMISES_FILE, readJson, writeJson, exists, loadData, normalizeClause, validatePromises } from './lib.mjs';
import { promiseOrder, PROMISE_STATUSES } from '../site/js/compat.js';

const R = join(ROOT, 'research');
const arg = process.argv.find((a) => a.startsWith('--asOf='))?.slice(7);
const asOf = arg ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`bad --asOf ${asOf}`);
/** @typedef {Record<string, any>} Rec */
/** @param {string} f */
const need = (f) => { const p = join(R, f); if (!exists(p)) throw new Error(`missing research/${f} (the build runs only where the research is)`); return p; };

execFileSync(process.execPath, [need('audit/tools/j-statuses.mjs'), `--asOf=${asOf}`], { stdio: ['ignore', 'ignore', 'inherit'] });

const statuses = readJson(need('j-statuses.json'));
/** @type {Record<string, Rec>} */
const commitments = Object.fromEntries(readJson(need('commitments-j1.json')).commitments.map((/** @type {Rec} */ c) => [c.jid, c]));
const clauseFile = readJson(need('j-clauses.json'));
/** @type {Record<string, Rec>} */
const actsFile = Object.fromEntries(readJson(need('j-acts.json')).acts.map((/** @type {Rec} */ a) => [a.id, a]));
/** @type {Record<string, Rec>} */
const map = readJson(need('j-c-map.json')).items;
/** @type {Rec} */
const he = readJson(need('j-he.json'));
/** @type {Record<string, Rec>} */
const overrides = exists(join(R, 'j2-overrides.json')) ? readJson(join(R, 'j2-overrides.json')).items : {};
const { parties, scenarios } = loadData();
if (!scenarios?.government) throw new Error('scenarios.json has no government');
const gov = scenarios.government;
const PROTOCOL = gov.vote.url;
/** @type {Record<string, Rec>} */
const agreementsById = Object.fromEntries(clauseFile.agreements.map((/** @type {Rec} */ a) => [a.id, a]));
/** @type {Record<string, Rec>} */
const clausesById = Object.fromEntries(clauseFile.clauses.map((/** @type {Rec} */ c) => [c.id, c]));

// ---- our Hebrew for the mechanical rules ----
/** @param {string} id */
const P = (id) => `{party:${id}}`;
/** @param {string[]} ids */
const and = (ids) => ids.length < 2 ? ids.map(P).join('') : `${ids.slice(0, -1).map(P).join(', ')} ו${P(ids[ids.length - 1])}`;
const NOT_TESTED = 'לא נבחן: המפלגה לא הצטרפה לממשלה.';
/** @type {Record<string, (r: any) => string>} */
const TEMPLATES = {
  'A-wontSit': (r) => {
    const inGov = (map[r.id]?.a?.targets ?? []).filter((/** @type {string} */ t) => gov.members.includes(t));
    return inGov.length ? `${P(r.party)} הצטרפה לממשלה, ו${and(inGov)} ${inGov.length > 1 ? 'חברות' : 'חברה'} בה.` : `${P(r.party)} הצטרפה לממשלה, ואף אחת מהמפלגות שנזכרו אינה חברה בה.`;
  },
  'A-willSit': () => 'אין מעשה של המפלגה עצמה לבחון.',
  'A-not-tested': () => NOT_TESTED,
  'B-not-tested': () => NOT_TESTED,
  'not-in-knesset': () => 'הרשימה לא עברה את אחוז החסימה: אין מעשה של הצטרפות, חתימה או הצבעה לבחון.',
  'C-act': () => 'מעשה מתועד מקיים את ההתחייבות.',
  'C-joining-clause': (r) => `תנאי להצטרפות, שסעיף בהסכם שחתמה עליו ${P(r.party)} ממלא אותו, וגם מעשה מתועד.`,
  'C-vague': () => 'ההתחייבות כללית מדי, כך שסעיף או מעשה לא יכולים להכריע בה.',
  'C-due': (r) => `סעיף בהסכם שחתמה עליו ${P(r.party)} קובע מועד.`,
  'C-contradicts': (r) => `סעיף בהסכם שחתמה עליו ${P(r.party)} סותר את ההתחייבות.`,
  'C-not-signed': () => 'הסעיף שסותר את ההתחייבות אינו בהסכם שהמפלגה חתמה עליו.',
  'C-outcome-clause': () => 'התחייבות לתוצאה: סעיף לבדו אינו מקיים אותה.',
  'B-support': (r) => {
    const sup = (map[r.id]?.b?.targets ?? []).filter((/** @type {string} */ t) => gov.supporters.includes(t));
    return `${P(r.party)} הצטרפה לממשלה, ו${and(sup)} תמכה בה מבחוץ והצביעה בעד בהצבעת האמון.`;
  },
  'B-support-positive': () => 'הצעה לתמוך, לא הבטחה על מי תישען הממשלה.',
  'B-minority': (r) => `${P(r.party)} הצטרפה לממשלה שלמפלגות החברות בה יש פחות מ-61 מנדטים לפי מנדטי הרשימות: ממשלת מיעוט.`,
  'B-dependence': () => 'החישוב לפי מנדטי הרשימות וההצבעה שנרשמה בכנסת מסכימים.',
  'B-dependence-differ': () => 'החישוב לפי מנדטי הרשימות וההצבעה שנרשמה בכנסת לא מסכימים, ולכן אין סימון.',
  'C-disagreement': (r) => (/classification/.test(r.reason) ? 'בדיקה עצמאית נוספת סיווגה את ההתחייבות אחרת, ולכן אין סימון.' : 'בדיקה עצמאית נוספת לא הסכימה על הקשר בין ההתחייבות לסעיף או למעשה, ולכן אין סימון.'),
  'B-disagreement': () => 'בדיקה עצמאית נוספת סיווגה את ההתחייבות אחרת, ולכן אין סימון.',
};
/** @param {Rec} r @returns {string | null} */
const reasonOf = (r) => he.reasons[r.id] ?? TEMPLATES[r.rule]?.(r) ?? null;

// ---- selection ----
/** @param {string} s */
const LATIN_ONLY = (s) => /[A-Za-z]/.test(s) && !/[\u0590-\u06FF]/.test(s);
/** @type {Rec[]} */
const dropped = [];
/** @type {{ r: Rec, c: Rec, o: Rec | undefined, quote: string }[]} */
const shown = [];
for (const r of statuses.rows) {
  const c = commitments[r.id];
  const o = overrides[r.id];
  const quote = o?.quote ?? r.fixedBy?.fullQuote ?? c.quote;
  if (r.rule === 'verification') { dropped.push({ id: r.id, party: r.party, kind: r.kind, why: r.leftUnverified ? `left unverified (${r.leftUnverified.why})` : r.reason }); continue; }
  if (r.duplicateOf) { dropped.push({ id: r.id, party: r.party, kind: r.kind, why: `duplicate of ${r.duplicateOf}` }); continue; }
  if (LATIN_ONLY(quote)) { dropped.push({ id: r.id, party: r.party, kind: r.kind, why: 'an outlet\'s English rendering; the original words were not found or not verified (owner, 23.12.2026)' }); continue; }
  shown.push({ r, c, o, quote });
}

// ---- the file ----
/** @type {string[]} */
const errors = [];
/** @type {Record<string, Rec>} */
const clauses = {};
/** @type {Record<string, Rec>} */
const acts = {};
/** @type {Record<string, Rec>} */
const agreements = {};
/** @param {string} url */
const outlet = (url) => { const h = new URL(url).hostname.replace(/^www\./, ''); return he.outlets[h] ?? he.outlets[h.split('.').slice(-3).join('.')] ?? h; };
/** @param {string} id */
const useClause = (id) => {
  const c = clausesById[id];
  const a = agreementsById[c.agreement];
  agreements[a.id] ??= { title: a.title, date: a.date ?? null, url: a.url, dir: a.dir };
  clauses[id] ??= { agreement: c.agreement, section: c.section, page: c.page, url: c.url, text: normalizeClause(c.text) };
  return { type: 'clause', id };
};
/** @param {string} id */
const useAct = (id) => {
  const a = actsFile[id];
  const h = he.acts[id];
  if (!h) { errors.push(`act ${id}: no Hebrew in j-he.json`); return { type: 'act', id }; }
  const sources = (a.sources ?? [{ url: a.url }]).filter((/** @type {Rec} */ s) => !h.dropSources?.[s.url]).map((/** @type {Rec} */ s) => {
    if (!h.sources[s.url]) errors.push(`act ${id}: source ${s.url} has no Hebrew label`);
    return { url: s.url, label: h.sources[s.url] ?? '' };
  });
  acts[id] ??= { date: a.date, he: h.he, sources };
  return { type: 'act', id };
};
/** @param {string | null | undefined} s */
const stripTr = (s) => s?.replace(/\s*\(תרגום חופשי[^)]*\)\s*$/, '') ?? null;

const items = shown.map(({ r, c, o, quote }) => {
  const reason = reasonOf(r);
  if (!reason) errors.push(`${r.id} (${r.rule}): no Hebrew reason`);
  /** @type {Rec[]} */
  const evidence = [];
  for (const e of r.evidence) {
    if (e.clause) evidence.push(useClause(e.clause));
    else if (e.act) evidence.push(useAct(e.act));
    else if (e.vote) evidence.push({ type: 'government' });
    else if (he.votes?.[r.id]) evidence.push({ type: 'vote', he: he.votes[r.id], url: PROTOCOL });
    else errors.push(`${r.id}: evidence with no Hebrew: ${JSON.stringify(e).slice(0, 120)}`);
  }
  const arabic = /[\u0600-\u06FF]/.test(quote);
  const speaker = he.speakers[r.id] ?? c.speaker.replace(/\s*\([^)]*\)\s*$/, '').replace(/^סיעת /, '');
  return {
    id: r.id, party: r.party, kind: r.kind, topic: r.topic ?? null,
    speaker, date: o?.date ?? r.date,
    quote, quoteTranslation: arabic ? stripTr(c.translationHe) : null, quoteTranslatedBy: arabic ? 'האתר' : null,
    sourceUrl: o?.url ?? r.fixedBy?.url ?? c.url,
    status: r.status, rule: r.rule, decided: r.rule === 'owner-decision' ? r.decided ?? null : null,
    kindDecided: he.kindDecided[r.id] ?? null,
    reason: reason ?? '',
    evidence,
    conflict: r.conflict ? { he: he.conflicts[r.id], sources: [...r.conflict.first, ...r.conflict.second].map((/** @type {string} */ url) => ({ url, outlet: outlet(url) })) } : null,
    dependence: r.rule.startsWith('B-dependence') ? r.dependence : null,
    minority: r.minority ?? null,
    dueDate: r.dueDate ?? null,
  };
}).sort(promiseOrder);
for (const it of items) if (it.conflict && !it.conflict.he) errors.push(`${it.id}: conflict with no Hebrew`);

/** @type {Record<string, Rec[]>} */
const mkNotes = {};
for (const [p, notes] of Object.entries(/** @type {Record<string, Rec[]>} */ (statuses.mkNotes))) {
  mkNotes[p] = notes.map((n) => {
    const text = /^voted against/.test(n.act) ? he.mkNotes.against : he.mkNotes[n.mk];
    if (!text) errors.push(`MK note ${n.mk}: no Hebrew`);
    return { mk: n.mk, he: text ?? '', url: /knesset\.gov\.il\/OdataV4/.test(n.url) ? PROTOCOL : n.url };
  });
}
/** @type {Record<string, Rec[]>} */
const relatedStatements = {};
for (const { r } of shown) for (const s of r.relatedStatements ?? []) {
  const list = (relatedStatements[s.party] ??= []);
  if (!list.some((x) => x.url === s.url)) list.push({ topic: s.topic, channel: he.relatedStatements.channel, date: s.date, time: s.time, url: s.url, exchange: s.exchange, note: he.relatedStatements.effect });
}

const out = { asOf, note: 'Generated by scripts/build-promises.mjs from the J1 research (#70, #74). Never edit by hand.', government: gov, agreements, clauses, acts, items, mkNotes, relatedStatements };
/** @param {string} dir */
const agreementText = (dir) => { const f = join(R, 'agreements', dir, 'text.txt'); return exists(f) ? readFileSync(f, 'utf8') : null; };
errors.push(...validatePromises(out, { parties, scenarios, agreementText }));
if (errors.length) { console.error(`✗ ${errors.length} problem(s):\n  ${errors.join('\n  ')}`); process.exit(1); }
writeJson(join(DATA, PROMISES_FILE), out);

// For the owner only (never under site/): counts per party and status, and every item dropped.
const table = Object.fromEntries(parties.map((p) => [p.id, Object.fromEntries([...PROMISE_STATUSES, null].map((s) => [s ?? 'none', items.filter((i) => i.party === p.id && i.status === s).length]))]));
writeJson(join(R, 'audit', 'j2-build.json'), { asOf, shown: items.length, table, dropped });
console.log(`✓ ${PROMISES_FILE}: ${items.length} items, asOf ${asOf}; ${dropped.length} dropped (research/audit/j2-build.json)`);

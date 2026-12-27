// Shared helpers for the data scripts: paths, JSON IO, CSV, validation. Node built-ins only.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPLY_KINDS, contextFor, PROMISE_STATUSES, PROMISE_KINDS, promiseOrder } from '../site/js/compat.js';
import { NAMES } from '../site/js/strings.en.js';
import { quotedSpans, SECTION_REF } from '../site/js/html.js';
import { S as HE } from '../site/js/strings.js';
import { S as EN } from '../site/js/strings.en.js';

// Type-checked with JSDoc (#20). Data files are read as loose JSON records (Rec): the validators below are what
// checks their shape.
/** @typedef {Record<string, any>} Rec */
/**
 * @typedef {{ parties: import('../site/js/compat.js').Party[], topics: import('../site/js/compat.js').Topic[],
 *   meta: import('../site/js/compat.js').Meta, positions: import('../site/js/compat.js').Position[],
 *   results: import('../site/js/compat.js').Results | null, scenarios: Rec | null, recommendations: Rec | null,
 *   changelog: Rec | null, promises: Rec | null, promisesEn: Rec | null }} Data
 */

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = join(ROOT, 'site', 'data');
export const MERGED = join(ROOT, 'research', 'merged.json');
export const REVIEW_CSV = join(ROOT, 'review', 'positions_review.csv');

/** @param {string} p @returns {any} */
export const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
/** @param {string} p @param {unknown} v */
export const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
export const exists = existsSync;
export const RESULTS_FILE = 'results-26.json';
export const SCENARIOS_FILE = 'scenarios.json';
export const RECOMMENDATIONS_FILE = 'recommendations.json';
export const PROMISES_FILE = 'promises.json';
export const PROMISES_EN_FILE = 'promises.en.json';

/** @returns {Data} */
export function loadData() {
  return {
    parties: readJson(join(DATA, 'parties.json')),
    topics: readJson(join(DATA, 'topics.json')),
    meta: readJson(join(DATA, 'meta.json')),
    positions: exists(join(DATA, 'positions.json')) ? readJson(join(DATA, 'positions.json')) : [],
    results: exists(join(DATA, RESULTS_FILE)) ? readJson(join(DATA, RESULTS_FILE)) : null,
    scenarios: exists(join(DATA, SCENARIOS_FILE)) ? readJson(join(DATA, SCENARIOS_FILE)) : null,
    recommendations: exists(join(DATA, RECOMMENDATIONS_FILE)) ? readJson(join(DATA, RECOMMENDATIONS_FILE)) : null,
    changelog: exists(join(DATA, 'changelog.json')) ? readJson(join(DATA, 'changelog.json')) : null,
    promises: exists(join(DATA, PROMISES_FILE)) ? readJson(join(DATA, PROMISES_FILE)) : null,
    promisesEn: exists(join(DATA, PROMISES_EN_FILE)) ? readJson(join(DATA, PROMISES_EN_FILE)) : null,
  };
}

// Fields published in site/data/positions.json, in output order.
export const PUBLIC_FIELDS = [
  'partyId', 'topicId', 'position', 'redLine', 'summary', 'summaryEn', 'quote', 'quoteBy', 'quoteTranslation', 'quoteTranslationEn', 'quoteTranslatedBy', 'quoteChannel',
  'sourceUrl', 'extraSourceUrl', 'sourceType', 'sourceDate', 'viaUrl', 'archiveUrl', 'confidence', 'componentsDisagree',
  'redLineQuote', 'redLineQuoteTranslationEn', 'redLineBy', 'redLineChannel', 'redLineUrl', 'redLineDate',
];

// The words behind a 🚩 (#49): the party's or its leader's own statement that the topic is a coalition condition, verbatim,
// with our English translation, the speaker (null: the party), the channel (null: from the URL's host), the URL and date.
export const RED_LINE_FIELDS = ['redLineQuote', 'redLineQuoteTranslationEn', 'redLineBy', 'redLineChannel', 'redLineUrl', 'redLineDate'];
// The same fields as columns of the review CSV, the evidence files and the download.
export const RED_LINE_COLUMNS = ['red_line_quote', 'red_line_quote_translation_en', 'red_line_by', 'red_line_channel', 'red_line_url', 'red_line_date'];
/** @param {Rec} r @returns {Rec} the red-line columns of one record ('' for null) */
export const redLineColumns = (r) => Object.fromEntries(RED_LINE_COLUMNS.map((c, i) => [c, r[RED_LINE_FIELDS[i]] ?? '']));

export const SOURCE_TYPES = ['platform', 'statement', 'record'];
export const CONFIDENCE = ['high', 'med', 'low'];
/** @param {Rec} p @returns {string} */
export const key = (p) => `${p.partyId}|${p.topicId}`;

// ---------- CSV (RFC 4180) ----------
/** @param {string} text @returns {Record<string, any>[]} */
export function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const nonEmpty = rows.filter((r) => r.some((v) => v.trim() !== ''));
  const [header, ...body] = nonEmpty;
  return body.map((r, i) => ({ _row: i + 2, ...Object.fromEntries(header.map((h, j) => [h.trim(), r[j] ?? ''])) }));
}

// `formulaSafe` (the public CSVs, #47): a text cell starting with = + - @ or a tab/CR gets a leading ', so a spreadsheet
// shows it as text instead of running it as a formula. Numbers (the negative positions) stay as they are. Not for the
// review CSV, which import-csv reads back verbatim, and never for the JSON.
/** @param {string[]} columns @param {Rec[]} records @param {{ formulaSafe?: boolean }} [opts] */
export function toCsv(columns, records, { formulaSafe = false } = {}) {
  /** @param {unknown} v */
  const esc = (v) => {
    let s = v == null ? '' : String(v);
    if (formulaSafe && typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [columns.join(','), ...records.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

// ---------- validation ----------
// https only (#12): the data has no plain http: links, and a new one is refused.
/** @param {unknown} u @returns {u is string} */
const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);
// Non-empty English text: no Hebrew or Arabic letters.
/** @param {unknown} v @returns {v is string} */
const isEnglish = (v) => typeof v === 'string' && v.trim() !== '' && !/[\u0590-\u06FF]/.test(v);
/** @param {unknown} d @returns {d is string} */
const isDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
// A year alone, for an older platform whose exact date is not known (null rows only).
/** @param {unknown} d @returns {d is string} */
const isYear = (d) => typeof d === 'string' && /^(19|20)\d{2}$/.test(d);

/** @param {Rec[]} parties @returns {string[]} */
export function validateParties(parties) {
  /** @type {string[]} */
  const errors = [];
  const ids = new Set();
  for (const p of parties) {
    const at = `party ${p.id}`;
    if (ids.has(p.id)) errors.push(`${at}: duplicate id`);
    ids.add(p.id);
    for (const f of ['officialName', 'name', 'ballotLetters']) {
      if (!p[f] || typeof p[f] !== 'string') errors.push(`${at}: missing ${f}`);
    }
    for (const f of ['officialName', 'name']) {
      if (p[f]?.startsWith(p.ballotLetters + ' ')) errors.push(`${at}: ${f} starts with ballot letters`);
    }
    if (!['above', 'borderline'].includes(p.threshold)) errors.push(`${at}: bad threshold`);
    if (![null, 'coalition', 'opposition', 'arab'].includes(p.bloc)) errors.push(`${at}: bad bloc`);
    if (!['full', 'partial', 'none'].includes(p.platformStatus)) errors.push(`${at}: bad platformStatus`);
    if (p.pollAvg != null && typeof p.pollAvg !== 'number') errors.push(`${at}: pollAvg not a number`);
    if (p.components && (!Array.isArray(p.components) || p.components.length < 2)) errors.push(`${at}: components must list 2+ names`);
  }
  // Polls mode lists parties in file order (#51): non-increasing pollAvg, ties by Hebrew name, a party with no poll
  // average last. Results mode and the ballot order sort on their own and never use the file order.
  for (let i = 1; i < parties.length; i++) {
    const a = parties[i - 1], b = parties[i];
    const x = a.pollAvg ?? -Infinity, y = b.pollAvg ?? -Infinity;
    if (x < y || (x === y && String(a.name).localeCompare(String(b.name), 'he') > 0)) {
      errors.push(`party ${b.id}: out of order (parties.json is sorted by pollAvg, high to low, ties by name, no average last)`);
    }
  }
  // Soft-linked parties (ran together, announced a split) must point at each other.
  const byId = new Map(parties.map((p) => [p.id, p]));
  for (const p of parties) {
    if (p.linkedWith && byId.get(p.linkedWith)?.linkedWith !== p.id) errors.push(`party ${p.id}: linkedWith is not reciprocal`);
  }
  return errors;
}

export const MODES = ['polls', 'results'];

export const META_URLS = ['resultsSourceUrl', 'partyNamesSourceUrl', 'pollGuidanceUrl', 'pollSourceUrl'];

// meta.mode and, in results mode, the CEC results file. Seats are entered as published (surplus agreements
// make them differ from a proportional split), so only their consistency is checked here, never recomputed.
/** @param {Rec} meta @param {Rec | null} results @param {Rec[]} parties @returns {string[]} */
export function validateResults(meta, results, parties) {
  /** @type {string[]} */
  const errors = [];
  if (!MODES.includes(meta.mode)) errors.push(`meta: mode must be one of ${MODES.join('/')}`);
  // The meta links the site renders as hrefs are https only (#47), like every source link.
  for (const f of META_URLS) if (meta[f] != null && !isHttps(meta[f])) errors.push(`meta: ${f} must be an https:// URL`);
  if (meta.mode !== 'results') return errors;
  for (const f of ['resultsAsOf', 'resultsStatus', 'resultsSourceUrl']) if (!meta[f]) errors.push(`meta: missing ${f}`);
  if (meta.resultsAsOf && !isDate(meta.resultsAsOf)) errors.push('meta: resultsAsOf must be YYYY-MM-DD');
  if (!results) return [...errors, `results: site/data/${RESULTS_FILE} is missing`];
  const seen = new Map();
  let total = 0;
  for (const l of results.lists ?? []) {
    const at = `results ${l.parties?.join('+')}`;
    for (const id of l.parties ?? []) seen.set(id, (seen.get(id) ?? 0) + 1);
    if (!Number.isInteger(l.votes) || l.votes < 0) errors.push(`${at}: bad votes`);
    if (typeof l.pct !== 'number') errors.push(`${at}: bad pct`);
    if (!Number.isInteger(l.seats) || l.seats < 0) errors.push(`${at}: bad seats`);
    if ((l.seats === 0) !== (l.pct < results.threshold)) errors.push(`${at}: seats=0 must match pct below the threshold`);
    if ((l.parties?.length ?? 0) > 1) {
      const split = l.split ?? {};
      const sum = l.parties.reduce((/** @type {number} */ n, /** @type {string} */ id) => n + (split[id] ?? NaN), 0);
      if (sum !== l.seats) errors.push(`${at}: split must give every party a seat count summing to ${l.seats}`);
    }
    total += l.seats ?? 0;
  }
  if (total !== results.totalSeats) errors.push(`results: seats sum to ${total}, expected ${results.totalSeats}`);
  for (const p of parties) if (seen.get(p.id) !== 1) errors.push(`results: party ${p.id} must appear in exactly one list`);
  for (const id of seen.keys()) if (!parties.some((p) => p.id === id)) errors.push(`results: unknown party ${id}`);
  return errors;
}

// Media scenarios (results mode): at most 4; ids of lists that won seats; disjoint roles; every source dated and linked.
/** @param {Rec} meta @param {Rec | null} data @param {Rec[]} parties @param {Rec | null} results @returns {string[]} */
export function validateScenarios(meta, data, parties, results) {
  if (meta.mode !== 'results') return [];
  if (!data) return [`scenarios: site/data/${SCENARIOS_FILE} is missing`];
  /** @type {string[]} */
  const errors = [];
  if (!isDate(data.asOf)) errors.push('scenarios: asOf must be YYYY-MM-DD');
  const list = data.scenarios ?? [];
  if (!list.length || list.length > 4) errors.push(`scenarios: expected 1–4, got ${list.length}`);
  const ids = new Set();
  for (const sc of list) {
    const at = `scenario ${sc.id}`;
    if (!sc.id || ids.has(sc.id)) errors.push(`${at}: missing or duplicate id`);
    ids.add(sc.id);
    errors.push(...validateComposition(at, sc, parties, results));
  }
  return errors;
}

// What a scenario and the government share (#57): members, disjoint roles, every party known and with seats, and
// sources with an outlet, a YYYY-MM-DD date and an https url (a party's reply names a party of the composition).
/** @param {string} at @param {Rec} comp @param {Rec[]} parties @param {Rec | null} results @returns {string[]} */
export function validateComposition(at, comp, parties, results) {
  /** @type {string[]} */
  const errors = [];
  const seated = new Set((results?.lists ?? []).filter((/** @type {Rec} */ l) => l.seats > 0).flatMap((/** @type {Rec} */ l) => l.parties));
  const all = [...(comp.members ?? []), ...(comp.supporters ?? []), ...(comp.abstainers ?? [])];
  if (!comp.members?.length) errors.push(`${at}: no members`);
  if (new Set(all).size !== all.length) errors.push(`${at}: a party has two roles`);
  for (const id of all) if (!parties.some((p) => p.id === id) || !seated.has(id)) errors.push(`${at}: ${id} is unknown or has no seats`);
  if (!comp.sources?.length) errors.push(`${at}: no source`);
  errors.push(...validateSources(at, comp.sources ?? [], all));
  return errors;
}

/** @param {string} at @param {Rec[]} sources @param {string[]} partyIds the parties a reply may come from */
function validateSources(at, sources, partyIds) {
  /** @type {string[]} */
  const errors = [];
  for (const src of sources) {
    if (!src.outlet || !isDate(src.date) || !/^https:\/\/\S+$/.test(src.url ?? '')) errors.push(`${at}: each source needs outlet, YYYY-MM-DD date and an https url`);
    const replies = REPLY_KINDS.map((k) => `${k}By`).filter((f) => src[f] != null);
    if (replies.length > 1) errors.push(`${at}: a source carries at most one of ${replies.join(', ')}`);
    for (const f of replies) if (!partyIds.includes(src[f])) errors.push(`${at}: ${f} must be a party in the scenario (${src[f]})`);
  }
  return errors;
}

// The government in office (#57, results mode only), `scenarios.json → government`: the default view of `/`. Its
// roles as a composition, sworn in after the results, and the Knesset's confidence vote as recorded: for + against +
// abstained + absent = the house. Each note belongs to a party with a role in it, in both languages, with its own
// sources. A "TODO" anywhere (a source not yet confirmed) fails, so nothing unconfirmed is deployed.
/** @param {Rec} meta @param {Rec | null} data @param {Rec[]} parties @param {Rec | null} results @returns {string[]} */
export function validateGovernment(meta, data, parties, results) {
  const g = data?.government;
  if (g == null) return [];
  if (meta.mode !== 'results') return [];
  const at = 'government';
  /** @type {string[]} */
  const errors = [];
  if (JSON.stringify(g).includes('TODO')) errors.push(`${at}: contains TODO (confirm the source first)`);
  if (!Number.isInteger(g.number) || g.number < 1) errors.push(`${at}: number must be a positive integer`);
  if (!isDate(g.swornIn) || !(g.swornIn > (results?.asOf ?? ''))) errors.push(`${at}: swornIn must be a YYYY-MM-DD date after the results (${results?.asOf})`);
  errors.push(...validateComposition(at, g, parties, results));
  const v = g.vote ?? {};
  const counts = ['for', 'against', 'abstained', 'absent'];
  if (!counts.every((k) => Number.isInteger(v[k]) && v[k] >= 0)) errors.push(`${at}: vote needs whole numbers ${counts.join(', ')}`);
  else if (counts.reduce((n, k) => n + v[k], 0) !== (results?.totalSeats ?? 120)) errors.push(`${at}: vote ${counts.join(' + ')} must be ${results?.totalSeats ?? 120}`);
  if (!isDate(v.date) || !/^https:\/\/\S+$/.test(v.url ?? '')) errors.push(`${at}: vote needs a YYYY-MM-DD date and an https url`);
  const roles = [...(g.members ?? []), ...(g.supporters ?? []), ...(g.abstainers ?? [])];
  for (const [i, n] of (g.notes ?? []).entries()) {
    const nat = `${at} note ${i + 1}`;
    if (!roles.includes(n.party)) errors.push(`${nat}: ${n.party} has no role in the government`);
    if (typeof n.he !== 'string' || !n.he.trim() || typeof n.en !== 'string' || !n.en.trim()) errors.push(`${nat}: needs he and en`);
    if (!n.sources?.length) errors.push(`${nat}: no source`);
    errors.push(...validateSources(nat, n.sources ?? [], roles));
  }
  return errors;
}

// The factions' recommendations to the President (#4, results mode). Sources are the President's office's own releases
// only: the Hebrew page in `sourceUrl`, the English one in `en.sourceUrl`. A "TODO" anywhere (a URL or quote not yet
// confirmed in a browser) fails, so nothing unconfirmed is deployed. The seats behind each candidate must match the
// totals the office published (`mandate.counts`).
export const PRESIDENT_HE = /^https:\/\/www\.president\.gov\.il\/(?!en\/)\S+$/;
export const PRESIDENT_EN = /^https:\/\/www\.president\.gov\.il\/en\/\S+$/;
/** @param {Rec} meta @param {Rec | null} data @param {Rec[]} parties @param {Rec | null} results @returns {string[]} */
export function validateRecommendations(meta, data, parties, results) {
  if (meta.mode !== 'results') return [];
  if (!data) return [`recommendations: site/data/${RECOMMENDATIONS_FILE} is missing`];
  /** @type {string[]} */
  const errors = [];
  /** @param {unknown} v */
  const isTodo = (v) => typeof v === 'string' && /^\s*TODO/i.test(v);
  /** @type {string[]} */
  const todo = [];
  /** @param {any} v @param {string} path */
  const walk = (v, path) => {
    if (typeof v === 'string') { if (isTodo(v)) todo.push(path); return; }
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${Array.isArray(v) ? (v[Number(k)]?.partyId ?? k) : k}`);
  };
  walk(data, 'recommendations');
  if (todo.length) errors.push(`recommendations: ${todo.length} unconfirmed placeholder(s): ${todo.join(', ')}`);
  /** @type {Map<string, number>} */
  const seats = new Map();
  for (const l of results?.lists ?? []) for (const id of l.parties) seats.set(id, l.parties.length > 1 ? l.split?.[id] ?? 0 : l.seats);
  /** @param {string} id */
  const seated = (id) => (seats.get(id) ?? 0) > 0;
  const { from, to } = data.consultations ?? {};
  if (!isDate(from) || !isDate(to) || from > to) errors.push('recommendations: consultations needs from <= to, YYYY-MM-DD');
  /** @param {string} at @param {string} id */
  const candidate = (at, id) => {
    const p = parties.find((x) => x.id === id);
    if (!p || !seated(id) || !p.leader) errors.push(`${at}: ${id} must be a party in the Knesset with a leader`);
  };
  // A placeholder is reported once, in this line, not again as a bad URL or quote.
  /** @param {string} at @param {Rec} rec */
  const urls = (at, rec) => {
    if (!isTodo(rec.sourceUrl) && !PRESIDENT_HE.test(rec.sourceUrl ?? '')) errors.push(`${at}: sourceUrl must be a Hebrew president.gov.il page`);
    if (!isTodo(rec.en?.sourceUrl) && !PRESIDENT_EN.test(rec.en?.sourceUrl ?? '')) errors.push(`${at}: en.sourceUrl must be a president.gov.il/en/ page`);
  };
  const m = data.mandate ?? {};
  // `announced`: the release saying who he will task, `tasked`: the tasking itself. The sentence follows the kind.
  if (!['announced', 'tasked'].includes(m.kind)) errors.push('recommendations mandate: kind must be announced or tasked');
  candidate('recommendations mandate', m.partyId);
  if (!isDate(m.date) || (isDate(to) && m.date < to)) errors.push('recommendations mandate: date must be YYYY-MM-DD, after the consultations');
  if (!isTodo(m.quote) && !/[\u0590-\u05FF]/.test(m.quote ?? '')) errors.push('recommendations mandate: quote must be the Hebrew tally sentence');
  urls('recommendations mandate', m);
  // The tally's own release (#39), when it differs from the mandate's: all three fields or none.
  const tally = [m.tallyDate, m.tallySourceUrl, m.en?.tallySourceUrl];
  if (tally.some((v) => v !== undefined)) {
    if (tally.some((v) => v === undefined)) errors.push('recommendations mandate: tallyDate, tallySourceUrl and en.tallySourceUrl go together (all or none)');
    else {
      if (!isDate(m.tallyDate) || (isDate(to) && m.tallyDate < to) || (isDate(m.date) && m.tallyDate > m.date)) errors.push('recommendations mandate: tallyDate must be YYYY-MM-DD, between the consultations and the mandate');
      urls('recommendations mandate tally', { sourceUrl: m.tallySourceUrl, en: { sourceUrl: m.en.tallySourceUrl } });
    }
  }
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const f of data.factions ?? []) {
    const at = `recommendations ${f.partyId}`;
    seen.set(f.partyId, (seen.get(f.partyId) ?? 0) + 1);
    if (!parties.some((p) => p.id === f.partyId) || !seated(f.partyId)) errors.push(`${at}: unknown or not in the Knesset`);
    if (f.recommended !== null) candidate(at, f.recommended);
    if (!isDate(f.date) || f.date < from || f.date > to) errors.push(`${at}: date must be within the consultations`);
    urls(at, f);
  }
  for (const [id, n] of seats) if (n > 0 && seen.get(id) !== 1) errors.push(`recommendations: ${id} must appear exactly once`);
  /** @type {Record<string, number>} */
  const totals = {};
  for (const f of data.factions ?? []) totals[f.recommended ?? 'none'] = (totals[f.recommended ?? 'none'] ?? 0) + (seats.get(f.partyId) ?? 0);
  /** @type {Record<string, number>} */
  const official = m.counts ?? {};
  for (const k of new Set([...Object.keys(totals), ...Object.keys(official)])) {
    if (totals[k] !== official[k]) errors.push(`recommendations: ${k} has ${totals[k] ?? 0} seats in the data, ${official[k] ?? 0} in the President's totals`);
  }
  return errors;
}

/** @param {Rec[]} topics @returns {string[]} */
export function validateTopics(topics) {
  /** @type {string[]} */
  const errors = [];
  if (topics.length !== 8) errors.push(`topics: expected 8, got ${topics.length}`);
  for (const t of topics) {
    for (const k of ['-2', '-1', '0', '1', '2']) if (!t.axis?.[k]) errors.push(`topic ${t.id}: missing axis label ${k}`);
    if (!t.short || !t.name) errors.push(`topic ${t.id}: missing name/short`);
    for (const f of ['name', 'short', 'axisNote']) if (!isEnglish(t.en?.[f])) errors.push(`topic ${t.id}: missing or non-English en.${f}`);
    for (const k of ['-2', '-1', '0', '1', '2']) if (!isEnglish(t.en?.axis?.[k])) errors.push(`topic ${t.id}: missing or non-English en.axis ${k}`);
    // Axis numbers are never shown: a note names an axis point by its label, never as −2…2 (signed or bare).
    for (const [l, note] of [['he', t.axisNote], ['en', t.en?.axisNote]]) {
      const m = String(note ?? '').match(AXIS_NUMBER);
      if (m) errors.push(`topic ${t.id}: axisNote (${l}) shows the axis number "${m[0]}"; name the axis label instead`);
    }
  }
  return errors;
}
// −2, -1, +2, 0, 1, 2…, but not a digit inside a longer number (7 באוקטובר, 1967).
export const AXIS_NUMBER = /(?<![\d.,])[+\-−–]?[012](?![\d.,]?\d)/;

// The English version (#3): every Hebrew text field in parties, meta, results and scenarios has an `en` twin, and
// an English text carries no Hebrew except a ballot letter in parentheses.
/**
 * @param {Pick<Data, 'parties' | 'meta' | 'results' | 'scenarios' | 'recommendations'> & Partial<Pick<Data, 'promises' | 'promisesEn'>>} data
 * @returns {string[]}
 */
export function validateEnglish({ parties, meta, results, scenarios, recommendations, promises, promisesEn }) {
  /** @type {string[]} */
  const errors = [];
  /** @param {unknown} v */
  const text = (v) => typeof v === 'string' && v.trim() !== '' && !/[\u0590-\u05FF]/.test(v.replace(/\([\u0590-\u05FF]{1,3}\)/g, ''));
  /** @param {string} at @param {Rec} rec @param {string[]} fields */
  const need = (at, rec, fields) => {
    for (const f of fields) {
      if (rec[f] == null) continue;
      const en = rec.en?.[f];
      const ok = Array.isArray(rec[f]) ? Array.isArray(en) && en.length === rec[f].length && en.every(text) : text(en);
      if (!ok) errors.push(`${at}: missing or non-English en.${f}`);
    }
  };
  for (const p of parties) need(`party ${p.id}`, p, ['name', 'officialName', 'leader', 'components', 'seatNote']);
  need('meta', meta, ['resultsStatus']);
  for (const l of results?.lists ?? []) need(`results list ${l.parties.join('+')}`, l, ['splitNote']);
  for (const sc of scenarios?.scenarios ?? []) for (const src of sc.sources ?? []) need(`scenario ${sc.id} source ${src.url}`, src, ['outlet', 'by']);
  const gov = scenarios?.government;
  for (const src of gov?.sources ?? []) need(`government source ${src.url}`, src, ['outlet', 'by']);
  for (const [i, n] of (gov?.notes ?? []).entries()) {
    if (!text(n.en)) errors.push(`government note ${i + 1}: missing or non-English en`);
    for (const src of n.sources ?? []) need(`government note ${i + 1} source ${src.url}`, src, ['outlet', 'by']);
  }
  if (recommendations?.mandate) need('recommendations mandate', recommendations.mandate, ['quote']);
  if (promises) errors.push(...validatePromisesEnglish(promises, promisesEn ?? null, parties));
  return errors;
}

// `where(p)` labels an error (e.g. a CSV row number).
/**
 * @param {Rec[]} positions @param {Rec[]} parties @param {Rec[]} topics
 * @param {(p: Rec) => string | number} [where]
 * @returns {string[]}
 */
export function validatePositions(positions, parties, topics, where = (p) => key(p)) {
  /** @type {string[]} */
  const errors = [];
  const partyIds = new Set(parties.map((p) => p.id));
  const topicIds = new Set(topics.map((t) => t.id));
  const seen = new Set();
  for (const p of positions) {
    const at = where(p);
    if (!partyIds.has(p.partyId)) errors.push(`${at}: unknown partyId "${p.partyId}"`);
    if (!topicIds.has(p.topicId)) errors.push(`${at}: unknown topicId "${p.topicId}"`);
    if (seen.has(key(p))) errors.push(`${at}: duplicate ${key(p)}`);
    seen.add(key(p));
    if (p.position !== null && ![-2, -1, 0, 1, 2].includes(p.position)) errors.push(`${at}: position out of range (${p.position})`);
    if (typeof p.redLine !== 'boolean') errors.push(`${at}: redLine must be true/false`);
    if (p.redLine && p.position === null) errors.push(`${at}: redLine without a position`);
    // A red line shows the words that make it one (#49): the quote, its date and its URL, translated when not in English.
    if (p.redLine) {
      if (!p.redLineQuote || !String(p.redLineQuote).trim()) errors.push(`${at}: redLine without redLineQuote (the statement that makes it a coalition condition)`);
      else if (p.redLineQuote.length > 300) errors.push(`${at}: redLineQuote too long`);
      if (!isHttps(p.redLineUrl)) errors.push(`${at}: redLine without a valid redLineUrl`);
      if (!isDate(p.redLineDate)) errors.push(`${at}: redLine without a full redLineDate (YYYY-MM-DD)`);
      if (p.redLineQuote && (/[\u0590-\u06FF]/.test(p.redLineQuote) ? !isEnglish(p.redLineQuoteTranslationEn) : p.redLineQuoteTranslationEn != null)) {
        errors.push(`${at}: redLineQuoteTranslationEn must translate a non-English redLineQuote, and only one`);
      }
    } else {
      const set = RED_LINE_FIELDS.filter((f) => p[f] != null);
      if (set.length) errors.push(`${at}: ${set.join(', ')} on a row without a red line`);
    }
    if (!p.summary || !p.summary.trim()) errors.push(`${at}: empty summary`);
    // English (#3): every summary has a translation, and so does every quote not already in English.
    if (!isEnglish(p.summaryEn)) errors.push(`${at}: missing or non-English summaryEn`);
    if (p.quote && /[\u0590-\u06FF]/.test(p.quote) ? !isEnglish(p.quoteTranslationEn) : p.quoteTranslationEn != null) {
      errors.push(`${at}: quoteTranslationEn must translate a non-English quote, and only one`);
    }
    if (p.position !== null) {
      if (!isHttps(p.sourceUrl)) errors.push(`${at}: missing or invalid sourceUrl`);
      if (!SOURCE_TYPES.includes(p.sourceType)) errors.push(`${at}: bad sourceType "${p.sourceType}"`);
      // Undated source pages keep sourceDate null rather than an invented date.
      if (p.sourceDate != null && !isDate(p.sourceDate)) errors.push(`${at}: bad sourceDate "${p.sourceDate}"`);
    } else {
      // A null row may show what was found, with its source: a valid URL and date when present, a quote only with a
      // source, and no source type (it is not placed, so it is not counted as a platform, statement or record).
      if (p.sourceUrl != null && !isHttps(p.sourceUrl)) errors.push(`${at}: invalid sourceUrl`);
      if (p.sourceDate != null && !isDate(p.sourceDate) && !isYear(p.sourceDate)) errors.push(`${at}: bad sourceDate "${p.sourceDate}"`);
      if (p.sourceType != null) errors.push(`${at}: sourceType on a row without a position`);
      if (p.quote && p.sourceUrl == null) errors.push(`${at}: quote without a sourceUrl`);
    }
    if (p.viaUrl && !isHttps(p.viaUrl)) errors.push(`${at}: invalid viaUrl`);
    // A second source (shown as "additional source"): on a placed row, the second document the placement rests on; on a
    // null row, the source of a dated note from an older official platform (never used for placement).
    if (p.extraSourceUrl != null && (!isHttps(p.extraSourceUrl) || p.sourceUrl == null)) errors.push(`${at}: extraSourceUrl must be a URL, next to a sourceUrl`);
    if (p.archiveUrl && !/^https:\/\/web\.archive\.org\/web\/\d{14}\//.test(p.archiveUrl)) errors.push(`${at}: archiveUrl must be a Wayback Machine snapshot`);
    if (p.archiveUrl && p.position === null) errors.push(`${at}: archiveUrl on a row without a position`);
    if (p.confidence && !CONFIDENCE.includes(p.confidence)) errors.push(`${at}: bad confidence "${p.confidence}"`);
    if (p.quote && p.quote.length > 300) errors.push(`${at}: quote too long`);
    if (p.componentsDisagree != null && typeof p.componentsDisagree !== 'boolean') errors.push(`${at}: componentsDisagree must be true/false`);
  }
  for (const party of partyIds) for (const topic of topicIds) {
    if (!seen.has(`${party}|${topic}`)) errors.push(`missing row ${party}|${topic}`);
  }
  return errors;
}

/** @param {Rec} p */
export function publicRecord(p) {
  /** @type {Rec} */
  const out = {};
  for (const f of PUBLIC_FIELDS) out[f] = p[f] ?? null;
  out.redLine = Boolean(p.redLine);
  out.componentsDisagree = Boolean(p.componentsDisagree);
  return out;
}

// Sort as the reviewer sees rows: flagged, red lines, ±2, then topic and party order.
/** @param {Rec[]} records @param {Rec[]} parties @param {Rec[]} topics */
export function reviewSort(records, parties, topics) {
  /** @type {Map<string, number>} */
  const po = new Map(parties.map((p, i) => [p.id, i]));
  /** @type {Map<string, number>} */
  const to = new Map(topics.map((t, i) => [t.id, i]));
  /** @param {Rec} r */
  const bucket = (r) => (r.flagged ? 0 : r.redLine ? 1 : Math.abs(r.position ?? 0) === 2 ? 2 : 3);
  return [...records].sort((a, b) =>
    bucket(a) - bucket(b) || (to.get(a.topicId) ?? 0) - (to.get(b.topicId) ?? 0) || (po.get(a.partyId) ?? 0) - (po.get(b.partyId) ?? 0));
}

// ---------- public evidence files (docs/research/evidence.{json,csv}, #40) ----------
// Local working paths are not meaningful to readers; describe the source instead.
/** @param {string | null | undefined} s */
const cleanNote = (s) => (s ?? '')
  .replace(/\(research\/platforms\/[^)]*\)/g, '(סיכום המצע של המפלגה הכלכלית החדשה)')
  .replace(/\s+/g, ' ')
  .trim();

// One row per position, in topic then party order. `records` are research/merged.json rows (with evidenceNote)
// or the live positions (evidence_note is then empty: it exists only in merged.json).
/** @param {Rec[]} records @param {Rec[]} parties @param {Rec[]} topics @returns {Rec[]} */
export function evidenceRows(records, parties, topics) {
  /** @type {Map<string, Rec>} */
  const party = new Map(parties.map((p) => [p.id, p]));
  /** @type {Map<string, Rec>} */
  const topic = new Map(topics.map((t) => [t.id, t]));
  /** @type {Map<string, number>} */
  const po = new Map(parties.map((p, i) => [p.id, i]));
  /** @type {Map<string, number>} */
  const to = new Map(topics.map((t, i) => [t.id, i]));
  // Every row's party and topic exist (validatePositions), so the lookups below are never undefined.
  const P = (/** @type {string} */ id) => /** @type {Rec} */ (party.get(id));
  const T = (/** @type {string} */ id) => /** @type {Rec} */ (topic.get(id));
  return [...records]
    .sort((a, b) => (to.get(a.topicId) ?? 0) - (to.get(b.topicId) ?? 0) || (po.get(a.partyId) ?? 0) - (po.get(b.partyId) ?? 0))
    .map((r) => ({
      party: P(r.partyId).name,
      party_id: r.partyId,
      topic: T(r.topicId).name,
      topic_id: r.topicId,
      position: r.position ?? '',
      position_label: r.position == null ? 'אין עמדה מוצהרת' : T(r.topicId).axis[String(r.position)],
      red_line: r.redLine ? 'TRUE' : 'FALSE',
      ...redLineColumns(r),
      components_disagree: r.componentsDisagree ? 'TRUE' : 'FALSE',
      source_type: r.sourceType ?? '',
      source_url: r.sourceUrl ?? '',
      extra_source_url: r.extraSourceUrl ?? '',
      archive_url: r.archiveUrl ?? '',
      source_date: r.sourceDate ?? '',
      confidence: r.confidence ?? '',
      summary: r.summary ?? '',
      summary_en: r.summaryEn ?? '',
      quote: r.quote ?? '',
      quote_by: r.quoteBy ?? '',
      quote_translation: r.quoteTranslation ?? '',
      quote_translation_en: r.quoteTranslationEn ?? '',
      quote_translated_by: r.quoteTranslatedBy ?? '',
      quote_channel: r.quoteChannel ?? '',
      evidence_note: cleanNote(r.evidenceNote),
    }));
}

// Columns that come from merged.json alone, so the live data cannot check them. (The red-line evidence is public since
// #49, so validate checks it like any other column.)
const MERGED_ONLY = ['evidence_note'];

// The published evidence files must match the live positions (they fell behind once, #40), and the CSV must be the JSON.
// `merged` (research/merged.json, gitignored) is checked only where it exists: its public fields must equal positions.json.
/**
 * @param {{ positions: Rec[], parties: Rec[], topics: Rec[], evidenceJson: any, evidenceCsv: string | null,
 *   merged?: Rec[] | null }} input
 * @returns {string[]}
 */
export function validateEvidence({ positions, parties, topics, evidenceJson, evidenceCsv, merged = null }) {
  /** @type {string[]} */
  const errors = [];
  const fix = ' (run node scripts/export-evidence.mjs)';
  if (!Array.isArray(evidenceJson)) return ['evidence.json: missing or not an array' + fix];
  const want = evidenceRows(positions, parties, topics);
  if (evidenceJson.length !== want.length) errors.push(`evidence.json: ${evidenceJson.length} rows, positions.json has ${want.length}${fix}`);
  want.forEach((w, i) => {
    const got = evidenceJson[i] ?? {};
    const cols = Object.keys(w).filter((c) => !MERGED_ONLY.includes(c) && String(got[c] ?? '') !== String(w[c]));
    if (cols.length) errors.push(`evidence.json row ${i + 1} (${w.party_id}|${w.topic_id}): stale ${cols.join(', ')}${fix}`);
  });
  if (evidenceJson.length && evidenceCsv !== toCsv(Object.keys(evidenceJson[0]), evidenceJson, { formulaSafe: true })) errors.push('evidence.csv: differs from evidence.json' + fix);
  if (merged) {
    const live = new Map(positions.map((p) => [key(p), JSON.stringify(publicRecord(p))]));
    if (merged.length !== positions.length) errors.push(`research/merged.json: ${merged.length} rows, positions.json has ${positions.length}`);
    for (const r of merged) {
      if (live.get(key(r)) !== JSON.stringify(publicRecord(r))) errors.push(`research/merged.json ${key(r)}: public fields differ from positions.json`);
    }
  }
  return errors;
}

// ---------- data download (site/download/, #18) ----------
// Built from the live site/data only, so it is exactly what the site shows. validate.mjs rebuilds it and fails on any
// difference from the files on disk. Rows: topic order, then the site's party order for the current mode.
export const DOWNLOAD_DIR = join(ROOT, 'site', 'download');
export const DOWNLOAD_FILES = { csv: 'mi-im-mi-positions.csv', json: 'mi-im-mi-positions.json' };
export const SITE_URL = 'https://mi-im-mi-2026.netlify.app/';

/** @param {Pick<Data, 'meta' | 'parties' | 'topics' | 'positions' | 'results'>} data */
export function downloadRows({ meta, parties, topics, positions, results }) {
  /** @type {Rec[]} */
  const order = contextFor(/** @type {any} */ ({ meta, parties, topics, positions, results })).parties;
  /** @type {Map<string, Rec>} */
  const pos = new Map(positions.map((p) => [key(p), p]));
  /** @type {Rec[]} */
  const rows = [];
  for (const t of /** @type {Rec[]} */ (topics)) {
    for (const p of order) {
      const r = pos.get(`${p.id}|${t.id}`);
      if (!r) continue;
      const none = r.position == null;
      rows.push({
        party: p.name,
        party_en: p.en.name,
        party_id: p.id,
        topic: t.name,
        topic_en: t.en.name,
        topic_id: t.id,
        position: r.position ?? null,
        position_label: none ? HE.levels.NONE.label : t.axis[String(r.position)],
        position_label_en: none ? EN.levels.NONE.label : t.en.axis[String(r.position)],
        red_line: Boolean(r.redLine),
        ...Object.fromEntries(Object.entries(redLineColumns(r)).map(([k, v]) => [k, v === '' ? null : v])),
        components_disagree: Boolean(r.componentsDisagree),
        source_type: r.sourceType ?? null,
        source_date: r.sourceDate ?? null,
        source_url: r.sourceUrl ?? null,
        extra_source_url: r.extraSourceUrl ?? null,
        archive_url: r.archiveUrl ?? null,
        via_url: r.viaUrl ?? null,
        confidence: r.confidence ?? null,
        summary: r.summary ?? null,
        summary_en: r.summaryEn ?? null,
        quote: r.quote ?? null,
        quote_by: r.quoteBy ?? null,
        quote_channel: r.quoteChannel ?? null,
        quote_translation: r.quoteTranslation ?? null,
        quote_translation_en: r.quoteTranslationEn ?? null,
        quote_translated_by: r.quoteTranslatedBy ?? null,
      });
    }
  }
  return rows;
}

// The two files' exact contents. The JSON carries the notes shown next to the links (from strings*.js).
/** @param {Pick<Data, 'meta' | 'parties' | 'topics' | 'positions' | 'results'>} data @returns {Record<string, string>} */
export function buildDownload(data) {
  const rows = downloadRows(data);
  const D = HE.method.download;
  const E = EN.method.download;
  const json = {
    site: SITE_URL,
    dataUpdated: data.meta.dataUpdated,
    license: { name: D.licenseName, url: D.licenseUrl, he: D.license, en: E.license },
    positionNote: { he: D.positionNote, en: E.positionNote },
    redLineNote: { he: D.redLineNote, en: E.redLineNote },
    rows,
  };
  return {
    csv: toCsv(Object.keys(rows[0]), rows.map((r) => ({ ...r, red_line: r.red_line ? 'TRUE' : 'FALSE', components_disagree: r.components_disagree ? 'TRUE' : 'FALSE' })), { formulaSafe: true }),
    json: JSON.stringify(json, null, 2) + '\n',
  };
}

// `files` maps csv/json to the text on disk (null when missing).
/**
 * @param {Pick<Data, 'meta' | 'parties' | 'topics' | 'positions' | 'results'>} data
 * @param {Record<string, string | null>} files
 * @returns {string[]}
 */
export function validateDownload(data, files) {
  const want = buildDownload(data);
  return Object.entries(DOWNLOAD_FILES)
    .filter(([k]) => files[k] !== want[k])
    .map(([k, f]) => `site/download/${f}: ${files[k] == null ? 'missing' : 'out of date'} (run node scripts/export-download.mjs)`);
}

// ---------- data changelog (site/data/changelog.json, #19) ----------
// The method page's dated list of data changes a visitor would notice. Neutral by construction: a placement entry has no
// text (it is rendered from parties.json names and topics.json axis labels), and the other kinds name parties and topics
// only as {party:<id>} / {topic:<id>} tokens. `reviewed` is the fingerprint of the data files when the list was last
// checked, so any data change fails validate until it gets an entry or an explicit `node scripts/changelog.mjs --ack`.
export const CHANGELOG_FILE = 'changelog.json';
export const CHANGE_KINDS = ['results', 'placement', 'name', 'scenario', 'recommendations', 'notes', 'sources', 'redlines', 'government', 'promises'];
const TOKEN = /\{(party|topic):([^}]*)\}/g;

// sha256 of every data file the site shows, except the changelog itself, in name order.
/** @param {string} [dir] */
export function dataFingerprint(dir = DATA) {
  const h = createHash('sha256');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== CHANGELOG_FILE).sort()) h.update(`${f}\n`).update(readFileSync(join(dir, f)));
  return h.digest('hex');
}

/**
 * @param {Rec | null} log @param {{ parties: Rec[], topics: Rec[], positions: Rec[], fingerprint: string }} data
 * @returns {string[]}
 */
export function validateChangelog(log, { parties, topics, positions, fingerprint }) {
  /** @type {string[]} */
  const errors = [];
  if (!log || !Array.isArray(log.entries) || !log.entries.length) return ['changelog: entries missing or empty'];
  const pids = new Set(parties.map((p) => p.id));
  const tids = new Set(topics.map((t) => t.id));
  const live = new Map(positions.map((p) => [key(p), p.position]));
  /** @param {unknown} v */
  const isPos = (v) => v === null || (typeof v === 'number' && [-2, -1, 0, 1, 2].includes(v));
  /** @type {Set<string>} */
  const seen = new Set();
  log.entries.forEach((/** @type {Rec} */ e, /** @type {number} */ i) => {
    const at = `changelog entry ${i + 1} (${e.date})`;
    if (!isDate(e.date)) errors.push(`${at}: bad date`);
    if (i && e.date > log.entries[i - 1].date) errors.push(`${at}: entries must be newest first`);
    if (!CHANGE_KINDS.includes(e.kind)) { errors.push(`${at}: unknown kind ${e.kind}`); return; }
    if (e.kind === 'placement') {
      if (!pids.has(e.party) || !tids.has(e.topic)) errors.push(`${at}: unknown party or topic (${e.party}, ${e.topic})`);
      if (!isPos(e.from) || !isPos(e.to) || e.from === e.to) errors.push(`${at}: from/to must be different positions (−2…2 or null)`);
      if ('he' in e || 'en' in e) errors.push(`${at}: a placement entry has no text (it is rendered from the data)`);
      // The newest entry for a cell must say what the data shows now.
      const k = `${e.party}|${e.topic}`;
      if (!seen.has(k) && live.has(k) && live.get(k) !== e.to) errors.push(`${at}: says ${e.party} × ${e.topic} is now ${e.to}, positions.json has ${live.get(k)}`);
      seen.add(k);
      return;
    }
    if (typeof e.he !== 'string' || !e.he.trim()) errors.push(`${at}: missing he`);
    if (typeof e.en !== 'string' || !isEnglish(e.en.replace(TOKEN, 'x'))) errors.push(`${at}: missing or non-English en`);
    /** @param {string | undefined} s */
    const tokens = (s) => [...(s ?? '').matchAll(TOKEN)].map((m) => `${m[1]}:${m[2]}`).sort().join();
    for (const f of ['he', 'en']) if (/[{}]/.test((e[f] ?? '').replace(TOKEN, ''))) errors.push(`${at}: ${f} has a brace that is not a {party:<id>} or {topic:<id>} token`);
    for (const t of [...(e.he ?? '').matchAll(TOKEN)]) if (!(t[1] === 'party' ? pids : tids).has(t[2])) errors.push(`${at}: unknown ${t[1]} ${t[2]}`);
    if (tokens(e.he) !== tokens(e.en)) errors.push(`${at}: he and en must name the same parties and topics`);
  });
  if (log.reviewed !== fingerprint) errors.push('changelog: the data changed since the changelog was last reviewed. Add an entry to site/data/changelog.json for a change a visitor would notice, then run node scripts/changelog.mjs --ack');
  return errors;
}

// The "updated" date (footer, method page, download) is the date of the newest public changelog entry. A wording fix with
// no entry doesn't move it.
/** @param {Rec} meta @param {Rec | null} log @returns {string[]} */
export function validateDataUpdated(meta, log) {
  const newest = log?.entries?.[0]?.date;
  return meta.dataUpdated === newest ? [] : [`meta: dataUpdated is ${meta.dataUpdated}, the newest changelog entry is ${newest}. Set it to that date`];
}

// ---------- promises (#74) ----------
// The text layer of the agreement PDFs (pdftotext) mirrors some punctuation around numbers in Hebrew lines. One
// deterministic normalization, applied the same way to a clause and to its agreement's text before the substring
// check, so what the site shows is still proven to be in the document:
//   'התשכ"ט ,1969-בתוך' → 'התשכ"ט-1969, בתוך'   'ו 2028-ייקבע' → 'ו-2028 ייקבע'   '75%במוסד' → '75% במוסד'
//   '(להלן": הצעת' → '(להלן: "הצעת'
const HEB = '\u05D0-\u05EA';
/** @type {[RegExp, string][]} */
const CLAUSE_FIXES = [
  [new RegExp(` ,(\\d[\\d.,]*)-(?=[${HEB}])`, 'g'), '-$1, '],
  [new RegExp(`(^|[\\s(])([ובלהמש]) (\\d[\\d.,]*%?)-(?=[${HEB}])`, 'gm'), '$1$2-$3 '],
  [new RegExp(`(\\d%)(?=[${HEB}])`, 'g'), '$1 '],
  [new RegExp(`([${HEB}])": (?=[${HEB}])`, 'g'), '$1: "'],
];
// Words the text layer split, each checked against the PDF's page image (#74). Only an error of the extraction goes
// here: what the page itself prints stays, even when it looks wrong (umbrella 25(א)(1), p. 23, prints "בה\,").
//   umbrella 25(א)(4), p. 23 (Haaretz copy): the page prints "ומעמד אישי;", the text layer has "אי שי".
/** @type {[string, string][]} */
const SPLIT_WORDS = [['ומעמד אי שי', 'ומעמד אישי']];
/** @param {string} text */
export const normalizeClause = (text) => SPLIT_WORDS.reduce((t, [a, b]) => t.split(a).join(b), CLAUSE_FIXES.reduce((t, [re, rep]) => t.replace(re, rep), text));

// An agreement's text as J1 cut its clauses from it (research/audit/tools/j-clauses.mjs, `load`, copied unchanged): the
// raw pdftotext layer (text.txt) without bidi marks, page headers and list markers, its lines joined. A clause is
// verbatim when it is a substring of this text, both after normalizeClause.
const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const AGREEMENT_HEADER = /הסכם קואליציוני לכינון הממשלה|הסכם הצטרפות להסכם קואליציוני|הסכם נלווה להסכם קואליציוני|^-?\d+-?$/;
const MARK_END = [/\s+\(\s?\)\s?\d+\s*$/, /\s+\(\s?[א-ת]{1,2}\s?\)\s*$/, /\s+\(\d+\)\s*$/, /\s{2,}[א-ת]\.\s*$/];
const MARK_START = /^(\(\s?[א-ת]{1,2}\s?\)|\(\s?\)\s?\d+|\(\d+\))\s*/;
/** @param {string} raw */
export function cleanAgreementText(raw) {
  let text = '';
  for (const page of raw.replace(BIDI_MARKS, '').split('\f')) {
    for (let line of page.split('\n')) {
      line = line.trim();
      if (!line || AGREEMENT_HEADER.test(line)) continue;
      for (const m of MARK_END) line = line.replace(m, '');
      line = line.replace(/\s+/g, ' ').replace(MARK_START, '');
      text += line + ' ';
    }
  }
  return text.replace(/(\d)([א-ת])/g, '$1 $2').replace(/ ([,.;:])(?=[א-ת"״(])/g, '$1 ').replace(/\s+/g, ' ');
}

// Compilation pieces (lists of broken or kept promises, or of contradictions between agreements) are leads only, never a
// source (owner, 23.12.2026: by URL, not by outlet). Checked against every URL in promises.json, quotes included.
export const COMPILATION_URLS = [
  'kan.org.il/content/kan-news/politic/1127497',
  'israelhayom.com/news/politcal/article/403635',
  'jpost.com/israel-news/politics-and-diplomacy/article-917659',
  'jpost.com/israel-news/article-917707',
  'i24news.co.il/news/news/politics/religion-state-contradictions-new-government-deals',
  'mila-zo-mila.vercel.app',
  'hm-news.co.il/676050',
  'jdn.co.il/articles-and-opinions/2786688',
];
// host without www., no query or fragment, no trailing slash. An entry also covers the pages under it (a bare host:
// the whole site).
/** @param {string} url */
export function normUrl(url) {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${decodeURI(u.pathname).replace(/\/+$/, '')}`;
  } catch { return url; }
}
/** @param {string} url */
export const isCompilation = (url) => { const n = normUrl(url); return COMPILATION_URLS.some((c) => n === c || n.startsWith(`${c}/`)); };

// Every URL in a value, by the key path, for the http(s) and compilation checks.
/** @param {unknown} v @param {string} path @param {[string, string][]} out */
function urlsIn(v, path, out) {
  if (Array.isArray(v)) v.forEach((x, i) => urlsIn(x, `${path}[${i}]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    if (/^(url|sourceUrl|archiveUrl)$/i.test(k) || /Url$/.test(k)) { if (x != null) out.push([`${path}.${k}`, String(x)]); }
    else urlsIn(x, `${path}.${k}`, out);
  }
}

// A reason must say why, for this promise: these say nothing about it, so a build with one of them fails (#74).
const GENERIC_REASONS = [/^לא נבחן/, /אין מעשה של המפלגה/, /^אין סימון/, /בדיקה עצמאית/, /^אי אפשר לקבוע/, /כללית מדי, כך שסעיף/];
const PENDING = 'טרם הגיע המועד', PASSED = 'המועד עבר', UNKNOWN = 'אי אפשר לקבוע';

/**
 * site/data/promises.json, built by scripts/build-promises.mjs (never by hand).
 * @param {Rec | null} data
 * @param {{ parties: Rec[], topics?: Rec[], scenarios: Rec | null, meta?: Rec | null, agreementText?: ((dir: string) => string | null) | null }} ctx
 * @returns {string[]}
 */
export function validatePromises(data, { parties, topics, scenarios, meta = null, agreementText = null }) {
  if (data == null) return [];
  /** @type {string[]} */
  const errors = [];
  const pids = new Set(parties.map((p) => p.id));
  if (!isDate(data.asOf)) errors.push('promises: asOf must be YYYY-MM-DD');
  if (JSON.stringify(data.government) !== JSON.stringify(scenarios?.government)) errors.push('promises: government must equal scenarios.json → government');
  /** @param {string} at @param {unknown} text */
  const tokens = (at, text) => {
    if (typeof text !== 'string') return;
    for (const t of text.matchAll(TOKEN)) if (t[1] !== 'party' || !pids.has(t[2])) errors.push(`${at}: bad token {${t[1]}:${t[2]}}`);
    if (/[{}]/.test(text.replace(TOKEN, ''))) errors.push(`${at}: a brace outside a {party:<id>} token`);
  };
  const evidence = data.evidence ?? {}, agreements = data.agreements ?? {};
  for (const [id, e] of Object.entries(evidence)) {
    const at = `promises evidence ${id}`;
    if (typeof e.he !== 'string' || !e.he.trim() || !e.url) errors.push(`${at}: needs he and url`);
    tokens(at, e.he);
    // Words known only from the media are never a clause checked against an agreement, and say so themselves.
    if (e.media && (e.clause || !/מהתקשורת/.test(e.he))) errors.push(`${at}: text from the media can't be a clause, and must say it is from the media`);
    if (!e.clause) continue;
    const c = e.clause;
    if (!agreements[c.agreement]) { errors.push(`${at}: unknown agreement ${c.agreement}`); continue; }
    if (typeof c.section !== 'string' || !Number.isInteger(c.page)) errors.push(`${at}: a clause needs its section and page`);
    const quoted = [...String(e.he).matchAll(/״([^״]+)״/g)].map((m) => m[1]).filter((q) => q.length > 3);
    if (!quoted.length) errors.push(`${at}: a clause must be quoted`);
    const full = agreementText?.(agreements[c.agreement].dir ?? c.agreement);
    if (full != null) for (const q of quoted) if (!normalizeClause(cleanAgreementText(full)).includes(normalizeClause(q))) errors.push(`${at}: "${q}" is not in the agreement's text layer`);
  }
  const seen = new Set();
  const items = data.items ?? [];
  items.forEach((/** @type {Rec} */ it, /** @type {number} */ i) => {
    const at = `promises item ${it.id ?? i}`;
    if (seen.has(it.id)) errors.push(`${at}: duplicate id`);
    seen.add(it.id);
    if (!pids.has(it.party)) errors.push(`${at}: unknown party ${it.party}`);
    if (!PROMISE_KINDS.includes(it.kind)) errors.push(`${at}: bad kind ${it.kind}`);
    if (it.topic != null && topics && !topics.some((t) => t.id === it.topic)) errors.push(`${at}: unknown topic ${it.topic}`);
    if (!isDate(it.date) || it.date > data.asOf) errors.push(`${at}: date must be YYYY-MM-DD, not after asOf`);
    if (typeof it.quote !== 'string' || !it.quote.trim() || typeof it.speaker !== 'string' || !it.speaker.trim()) errors.push(`${at}: needs quote and speaker`);
    if (!PROMISE_STATUSES.includes(it.status)) errors.push(`${at}: bad status ${it.status}`);
    if (typeof it.reason !== 'string' || !it.reason.trim()) errors.push(`${at}: needs a reason`);
    else if (GENERIC_REASONS.some((re) => re.test(it.reason))) errors.push(`${at}: a generic reason, say what is missing for this promise`);
    for (const k of ['reason', 'note', 'context', 'contextAfter']) tokens(at, it[k]);
    // Before the quote: only what the speaker was asked. What explains a word in the quote comes after the quote, as a
    // full phrase, so nothing is explained before it is read.
    if (it.context != null && !/^תשובה לשאלה /.test(it.context)) errors.push(`${at}: only the question asked goes before the quote, anything else goes in contextAfter`);
    if (it.contextAfter != null && /^״[^״]*״:/.test(it.contextAfter)) errors.push(`${at}: contextAfter must be a full phrase, not "word: meaning"`);
    if (it.quoteTranslation && it.quoteTranslatedBy == null) errors.push(`${at}: a translation needs quoteTranslatedBy`);
    const ev = it.evidence ?? [];
    for (const e of ev) if (!evidence[e]) errors.push(`${at}: evidence ${e} does not resolve`);
    // No source, no label.
    if (it.status !== UNKNOWN && !ev.length) errors.push(`${at}: status ${it.status} without evidence`);
    if (it.status === PENDING || it.status === PASSED) {
      if (!isDate(it.dueDate)) errors.push(`${at}: ${it.status} needs a dueDate`);
      else if ((data.asOf < it.dueDate) !== (it.status === PENDING)) errors.push(`${at}: ${it.status} does not match asOf ${data.asOf} and dueDate ${it.dueDate}`);
    }
  });
  const sorted = [...items].sort(promiseOrder);
  if (sorted.some((x, i) => x !== items[i])) errors.push('promises: items must be in the mechanical order (newest first, then id)');
  for (const [p] of Object.entries(data.mkNotes ?? {})) if (!pids.has(p)) errors.push(`promises mkNotes: unknown party ${p}`);
  for (const [p] of Object.entries(data.relatedStatements ?? {})) if (!pids.has(p)) errors.push(`promises relatedStatements: unknown party ${p}`);
  // meta.json names the parties with items, so a sheet knows whether to show its link without loading this file.
  if (meta) {
    const want = parties.map((p) => p.id).filter((id) => items.some((/** @type {Rec} */ i) => i.party === id));
    if (JSON.stringify(meta.promiseParties) !== JSON.stringify(want)) errors.push(`meta.json: promiseParties must be the parties with items, ${JSON.stringify(want)}`);
  }
  // No counts, totals or scores in the data.
  const keys = JSON.stringify(data).match(/"(count|counts|total|totals|score|scores)"\s*:/g);
  if (keys) errors.push(`promises: no count, total or score keys (${[...new Set(keys)].join(' ')})`);
  /** @type {[string, string][]} */
  const urls = [];
  urlsIn(data, 'promises', urls);
  for (const [path, u] of urls) {
    if (!/^https?:\/\/\S+$/.test(u)) errors.push(`${path}: not an http(s) URL (${u})`);
    if (isCompilation(u)) errors.push(`${path}: a compilation piece is never a source (${u})`);
  }
  return errors;
}

// ---------- the promise tracker in English (#76) ----------
// site/data/promises.en.json, written by scripts/build-promises-en.mjs: the English of every Hebrew text in promises.json,
// by the same ids. Labels, dates, links and the order are only in promises.json. `of` holds a hash of the Hebrew each entry
// translates, so a Hebrew text that changes later fails until its English is reviewed.
/** @param {unknown} v */
const shortHash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 8);
const ITEM_TEXTS = ['quote', 'context', 'contextAfter', 'reason', 'note'];
/** @param {Rec} d promises.json @returns {{ items: Record<string, string>, evidence: Record<string, string>, rest: string }} */
export function promiseHashes(d) {
  return {
    items: Object.fromEntries(d.items.map((/** @type {Rec} */ i) => [i.id, shortHash([i.speaker, ...ITEM_TEXTS.map((f) => i[f] ?? null)])])),
    evidence: Object.fromEntries(Object.entries(d.evidence).map(([id, e]) => [id, shortHash([e.he, e.clause ?? null])])),
    rest: shortHash([Object.entries(d.agreements).map(([id, a]) => [id, a.title]), d.mkNotes, d.relatedStatements]),
  };
}
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Every number of a Hebrew text as its English should have it: 10.12.2026 is "10 Dec 2026", השבעה באוקטובר is October 7.
/** @param {string} s */
const numbersOf = (s) => (s.match(/\d+/g) ?? []).sort().join(' ');
/** @param {string} he */
const heNumbers = (he) => numbersOf(he.replace(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g, '$1 $3').replace(/השבעה באוקטובר/g, '7'));
/** @param {string} he */
const heMonths = (he) => [...he.matchAll(/\d{1,2}\.(\d{1,2})\.\d{4}/g)].map((m) => MONTHS_EN[Number(m[1]) - 1]);

/** @param {Rec} d promises.json @param {Rec | null} en promises.en.json @param {Rec[]} parties @returns {string[]} */
export function validatePromisesEnglish(d, en, parties) {
  if (!en) return ['promises (en): promises.en.json is missing (node scripts/build-promises-en.mjs)'];
  /** @type {string[]} */
  const errors = [];
  // One Hebrew text of ours has one English everywhere.
  /** @type {Map<string, string>} */
  const seen = new Map();
  /** @param {string} at @param {string | null | undefined} he @param {unknown} t @param {{ ours?: boolean, exact?: boolean }} [opts] */
  const pair = (at, he, t, { ours = true, exact = true } = {}) => {
    if (he == null) { if (t != null) errors.push(`${at}: English with no Hebrew`); return; }
    // No Hebrew or Arabic, except a section letter in parentheses, as the Hebrew PDF prints it.
    if (typeof t !== 'string' || !t.trim() || /[\u0590-\u06FF]/.test(t.replace(/\([\u05D0-\u05EA]{1,2}\)/g, ''))) { errors.push(`${at}: missing or non-English`); return; }
    /** @param {string} s */
    const tokens = (s) => [...new Set([...s.matchAll(TOKEN)].map((m) => m[0]))].sort().join(' ');
    if (tokens(he) !== tokens(t)) errors.push(`${at}: party tokens differ from the Hebrew (${tokens(he)} / ${tokens(t)})`);
    if (/[{}]/.test(t.replace(TOKEN, ''))) errors.push(`${at}: a brace outside a token`);
    if (!exact) return;
    if (heNumbers(he) !== numbersOf(t)) errors.push(`${at}: numbers differ from the Hebrew (${heNumbers(he)} / ${numbersOf(t)})`);
    for (const m of heMonths(he)) if (!t.includes(m)) errors.push(`${at}: no ${m} in the English`);
    /** @param {string} s */
    const refs = (s) => (s.match(SECTION_REF) ?? []).filter((r) => /^\d/.test(r)).sort().join(' ');
    if (refs(he) !== refs(t)) errors.push(`${at}: section references differ from the Hebrew (${refs(he)} / ${refs(t)})`);
    if (!ours) return;
    const q = (t.match(/“[^“”]+”/g) ?? []).length;
    // J039: the owner's wording marks the words "Zionist parties", which the Hebrew has without marks (24.12.2026).
    const wantQ = quotedSpans(he).length + (at === 'promise J039 (en) reason' ? 1 : 0);
    if (q !== wantQ || /[“”]/.test(t.replace(/“[^“”]+”/g, ''))) errors.push(`${at}: ${q} quoted spans, the Hebrew has ${wantQ}`);
    const was = seen.get(he);
    if (was != null && was !== t) errors.push(`${at}: the same Hebrew has another English elsewhere`);
    seen.set(he, t);
  };
  /** @param {string} what @param {Rec | undefined} got @param {string[]} want */
  const sameKeys = (what, got, want) => {
    for (const k of want) if (!(k in (got ?? {}))) errors.push(`promises (en) ${what} ${k}: missing`);
    for (const k of Object.keys(got ?? {})) if (!want.includes(k)) errors.push(`promises (en) ${what} ${k}: not in the Hebrew data`);
  };
  const now = promiseHashes(d);
  /** @param {string} at @param {string} a @param {string} [b] */
  const fresh = (at, a, b) => { if (a !== b) errors.push(`${at}: the Hebrew changed since it was translated`); };

  sameKeys('item', en.items, d.items.map((/** @type {Rec} */ i) => i.id));
  for (const i of d.items) {
    const t = en.items?.[i.id];
    if (!t) continue;
    fresh(`promise ${i.id} (en)`, now.items[i.id], en.of?.items?.[i.id]);
    for (const f of ITEM_TEXTS) pair(`promise ${i.id} (en) ${f}`, i[f], t[f], { ours: f !== 'quote', exact: !(f === 'quote' && /[\u0600-\u06FF]/.test(i.quote)) });
  }
  sameKeys('evidence', en.evidence, Object.keys(d.evidence));
  for (const [id, e] of Object.entries(d.evidence)) {
    if (!en.evidence?.[id]) continue;
    fresh(`evidence ${id} (en)`, now.evidence[id], en.of?.evidence?.[id]);
    pair(`evidence ${id} (en)`, e.he, en.evidence[id]);
    if (e.media && !/from the media/.test(en.evidence[id])) errors.push(`evidence ${id} (en): must say it is from the media`);
    const s = e.clause?.section;
    if (s && /[\u05D0-\u05EA]{2}/.test(s) && !/^\d+ \([a-z]+\)$/.test(en.sections?.[s] ?? '')) errors.push(`evidence ${id} (en): section "${s}" has no English name`);
  }
  fresh('agreements, MK notes and post-election statements (en)', now.rest, en.of?.rest);
  sameKeys('agreement', en.agreements, Object.keys(d.agreements));
  for (const [id, a] of Object.entries(d.agreements)) pair(`agreement ${id} (en)`, a.title, en.agreements?.[id]);
  // People: one spelling on the whole site (the approved leaders in parties.json, and NAMES).
  /** @type {Record<string, string>} */
  const known = { ...NAMES, ...Object.fromEntries(parties.map((p) => [p.leader, p.en?.leader])) };
  const heParty = Object.fromEntries(parties.map((p) => [p.id, p.name]));
  /** @type {Set<string>} */
  const named = new Set();
  for (const i of d.items) if (i.speaker !== heParty[i.party]) named.add(i.speaker);
  for (const n of Object.values(d.mkNotes).flat()) named.add(n.mk);
  for (const s of Object.values(d.relatedStatements).flat()) for (const x of s.exchange) named.add(x.speaker);
  sameKeys('speaker', en.speakers, [...named]);
  for (const [he, t] of Object.entries(en.speakers ?? {})) {
    if (typeof t !== 'string' || !t.trim() || /[\u0590-\u06FF]/.test(t)) errors.push(`speaker ${he} (en): missing or non-English`);
    if (known[he] && known[he] !== t) errors.push(`speaker ${he} (en): "${t}", elsewhere on the site "${known[he]}"`);
  }
  sameKeys('mkNotes', en.mkNotes, Object.keys(d.mkNotes));
  for (const [p, ns] of Object.entries(d.mkNotes)) for (const [i, n] of ns.entries()) pair(`mkNote ${p} ${i + 1} (en)`, n.he, en.mkNotes?.[p]?.[i]);
  sameKeys('relatedStatements', en.relatedStatements, Object.keys(d.relatedStatements));
  for (const [p, ss] of Object.entries(d.relatedStatements)) for (const [i, s] of ss.entries()) {
    const at = `statement ${p} ${i + 1} (en)`, t = en.relatedStatements?.[p]?.[i];
    pair(`${at} channel`, s.channel, t?.channel);
    pair(`${at} note`, s.note, t?.note);
    s.exchange.forEach((/** @type {Rec} */ x, /** @type {number} */ k) => pair(`${at} exchange ${k + 1}`, x.text, t?.exchange?.[k], { ours: false }));
  }
  return errors;
}

// One quote has one English: a quote, or a full sentence of it, that is in both positions.json (the quote or the red-line
// quote) and promises.json must be translated the same way in both. Closing punctuation is ignored.
/** @param {string} s */
const bareSentence = (s) => s.trim().replace(/[\s.!?…,"'״”’]+$/, '');
/** @param {string} s */
const sentencesOf = (s) => s.split(/(?<=[.!?…]["'״”’]?)\s+/).map(bareSentence).filter(Boolean);

/** @param {Rec[]} positions @param {Rec | null} d promises.json @param {Rec | null} en promises.en.json @returns {string[]} */
export function validateSharedQuotes(positions, d, en) {
  if (!d || !en) return [];
  /** @type {string[]} */
  const errors = [];
  /** @type {{ at: string, quote: string, t: string }[]} */
  const ours = [];
  /** @type {typeof ours} */
  const theirs = [];
  /** @param {typeof ours} list @param {string} at @param {unknown} quote @param {unknown} t */
  const add = (list, at, quote, t) => { if (typeof quote === 'string' && typeof t === 'string') list.push({ at, quote, t }); };
  for (const p of positions) {
    add(ours, `${key(p)} quote`, p.quote, p.quoteTranslationEn);
    add(ours, `${key(p)} red-line quote`, p.redLineQuote, p.redLineQuoteTranslationEn);
  }
  for (const i of d.items) add(theirs, `promise ${i.id}`, i.quote, en.items?.[i.id]?.quote);
  for (const [p, ss] of Object.entries(d.relatedStatements ?? {})) for (const [i, s] of ss.entries()) {
    s.exchange.forEach((/** @type {Rec} */ x, /** @type {number} */ k) => add(theirs, `statement ${p} ${i + 1} exchange ${k + 1}`, x.text, en.relatedStatements?.[p]?.[i]?.exchange?.[k]));
  }
  for (const a of ours) for (const b of theirs) {
    const at = `${a.at} and ${b.at} (en)`;
    if (bareSentence(a.quote) === bareSentence(b.quote)) {
      if (bareSentence(a.t) !== bareSentence(b.t)) errors.push(`${at}: the same quote has two translations ("${a.t}" / "${b.t}")`);
      continue;
    }
    const [aHe, bHe, aEn, bEn] = [a.quote, b.quote, a.t, b.t].map(sentencesOf);
    if (!aHe.some((s) => bHe.includes(s))) continue;
    // The sentences are paired by their place in the quote, so each translation keeps the original's sentences.
    if (aHe.length !== aEn.length || bHe.length !== bEn.length) { errors.push(`${at}: a shared sentence can't be compared, translate sentence by sentence`); continue; }
    aHe.forEach((s, i) => {
      const k = bHe.indexOf(s);
      if (k >= 0 && aEn[i] !== bEn[k]) errors.push(`${at}: the same sentence has two translations ("${aEn[i]}" / "${bEn[k]}")`);
    });
  }
  return errors;
}

// ---------- README figures ----------
// The README's current data figures, computed from site/data. validate fails when the Hebrew or the English section
// states a different number, or no longer states one (so a figure can't silently go stale). Historical figures (the
// translation check's 8 of 373, timings, the commit and test counts, the bundle size) are not data and are not checked.
export const README_FILE = join(ROOT, 'README.md');
export const README_ENGLISH = '\n## English\n';

/** @param {Pick<Data, 'parties' | 'topics' | 'positions' | 'scenarios'>} data @returns {Record<string, number>} */
export function readmeFigures({ parties, topics, positions, scenarios }) {
  const placed = positions.filter((p) => p.position !== null);
  /** @param {string} t */
  const bySource = (t) => placed.filter((p) => p.sourceType === t).length;
  return {
    parties: parties.length,
    topics: topics.length,
    positions: positions.length,
    platform: bySource('platform'),
    statement: bySource('statement'),
    record: bySource('record'),
    noPosition: positions.length - placed.length,
    redLines: positions.filter((p) => p.redLine).length,
    scenarios: scenarios?.scenarios?.length ?? 0,
  };
}

// Number words the README uses for the scenario count (a scenario: תרחיש, masculine).
/** @type {Record<string, number>} */
const WORDS = { שני: 2, שלושה: 3, ארבעה: 4, two: 2, three: 3, four: 4 };
/** @param {string} s */
const num = (s) => (/^\d+$/.test(s) ? Number(s) : WORDS[s.toLowerCase()] ?? NaN);

// Per section: [pattern, the figures its groups state, in order]. Every pattern must match at least once, and every
// match must agree with the data.
/** @type {Record<'he' | 'en', [RegExp, string[]][]>} */
const README_PATTERNS = {
  he: [
    [/(\d+) מפלגות × (\d+) נושאים = (\d+) עמדות/g, ['parties', 'topics', 'positions']],
    [/\| (\d+) מפלגות:/g, ['parties']],
    [/\| (\d+) נושאים,/g, ['topics']],
    [/\| (\d+) עמדות:/g, ['positions']],
    [/כל (\d+) העמדות להורדה/g, ['positions']],
    [/\*\*מצע\*\* \((\d+) עמדות\)/g, ['platform']],
    [/\*\*הצהרה רשמית\*\*[^(\n]*\((\d+)\)/g, ['statement']],
    [/\*\*רקורד בפועל\*\*[^(\n]*\((\d+)\)/g, ['record']],
    [/"אין עמדה מוצהרת"\*\* \((\d+) תאים\)/g, ['noPosition']],
    [/\*\*קו אדום\*\*[^\n]*?\((\d+) מקרים\)/g, ['redLines']],
    [/יש (\S+) תרחישים שעלו בתקשורת/g, ['scenarios']],
  ],
  en: [
    [/(\d+) parties × (\d+) topics = (\d+) positions/g, ['parties', 'topics', 'positions']],
    [/all (\d+) positions as CSV/g, ['positions']],
    [/own platform \((\d+)\), official statements \((\d+)\) or legislative record[^(\n]*\((\d+)\)/g, ['platform', 'statement', 'record']],
    [/"no stated position" \((\d+)\)/g, ['noPosition']],
    [/\*\*Red lines:\*\*[^\n]*?\((\d+) cases\)/g, ['redLines']],
    [/(\w+) scenarios raised in the media/g, ['scenarios']],
  ],
};

/** @param {string} text the README @param {Record<string, number>} want readmeFigures() @returns {string[]} */
export function validateReadme(text, want) {
  const cut = text.indexOf(README_ENGLISH);
  if (cut < 0) return [`README: no "${README_ENGLISH.trim()}" section`];
  const sections = { he: text.slice(0, cut), en: text.slice(cut) };
  /** @type {string[]} */
  const errors = [];
  for (const lang of /** @type {const} */ (['he', 'en'])) {
    for (const [re, names] of README_PATTERNS[lang]) {
      const found = [...sections[lang].matchAll(re)];
      if (!found.length) errors.push(`README (${lang}): no longer states ${names.join('/')} (expected text like ${re.source})`);
      for (const m of found) names.forEach((name, i) => {
        if (num(m[i + 1]) !== want[name]) errors.push(`README (${lang}): "${m[0]}" says ${name} = ${m[i + 1]}, the data has ${want[name]}`);
      });
    }
  }
  return errors;
}

// The promise tracker (#74): the mechanical order and the filters, the clause normalization, the compilation list, the
// Hebrew agreement of every reason, and every rule of validatePromises, on the live file and on broken copies of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, exists, loadData, validatePromises, normalizeClause, cleanAgreementText, isCompilation, normUrl } from '../scripts/lib.mjs';
import { promiseOrder, promiseTopic, filterPromises, parseTracker, trackerParams, PROMISE_KINDS, PROMISE_LABELS } from '../site/js/compat.js';
import { fillTokens, quotedSpans, SECTION_REF } from '../site/js/html.js';
import { localizePromises } from '../site/js/promises.js';
import { P as HE } from '../site/js/strings.promises.js';
import { P as EN } from '../site/js/strings.promises.en.js';

const { parties, topics, scenarios, promises, promisesEn, meta } = loadData();
const copy = () => structuredClone(promises);
const check = (d, extra = {}) => validatePromises(d, { parties, topics, scenarios, ...extra });
const has = (errs, re) => errs.some((e) => re.test(e));
const NONE = { party: null, label: null, topic: null };

test('the live promises.json passes validatePromises', () => {
  assert.ok(promises, 'site/data/promises.json exists');
  assert.deepEqual(check(promises, { meta }), []);
});

test('order: newest first, then id, never by label', () => {
  const items = [
    { id: 'b', kind: 'C', date: '2026-01-01', party: 'x', status: 'הופרה' },
    { id: 'd', kind: 'A', date: '2026-02-01', party: 'x', status: 'אי אפשר לקבוע' },
    { id: 'c', kind: 'B', date: '2026-02-01', party: 'y', status: 'קוימה' },
    { id: 'a', kind: 'A', date: '2026-05-01', party: 'x', status: 'הופרה' },
  ];
  assert.deepEqual([...items].sort(promiseOrder).map((i) => i.id), ['a', 'c', 'd', 'b']);
  const flipped = items.map((i) => ({ ...i, status: i.status === 'קוימה' ? 'הופרה' : 'קוימה' }));
  assert.deepEqual([...flipped].sort(promiseOrder).map((i) => i.id), ['a', 'c', 'd', 'b']);
  assert.deepEqual(PROMISE_KINDS, ['A', 'B', 'C', 'D']);
});

test('the filters: party, label and topic, alone and together', () => {
  const ids = (f) => filterPromises(promises, { ...NONE, ...f }).map((i) => i.id);
  assert.deepEqual(ids({}), promises.items.map((i) => i.id));
  for (const p of parties) assert.deepEqual(ids({ party: p.id }), promises.items.filter((i) => i.party === p.id).map((i) => i.id), p.id);
  for (const [k, l] of Object.entries(PROMISE_LABELS)) assert.deepEqual(ids({ label: k }), promises.items.filter((i) => i.status === l).map((i) => i.id), k);
  // "The government's make-up" holds every A and B item, and no other topic does.
  assert.deepEqual(ids({ topic: 'government' }), promises.items.filter((i) => 'AB'.includes(i.kind)).map((i) => i.id));
  assert.ok(ids({ topic: 'draft' }).length && ids({ topic: 'draft' }).every((id) => promises.items.find((i) => i.id === id).kind === 'C'));
  assert.equal(promiseTopic({ kind: 'A', topic: 'gaza' }), 'government');
  const both = ids({ party: 'yisrael-beiteinu', label: 'broken' });
  assert.ok(both.length && both.length < ids({ party: 'yisrael-beiteinu' }).length);
  assert.deepEqual(ids({ party: 'no-such-party' }), []);
});

test('the filter in the fragment: known values only, and back', () => {
  const at = (f) => parseTracker(f, parties.map((p) => p.id), topics.map((t) => t.id));
  assert.deepEqual(at('party=raam&label=kept&topic=government&m=likud'), { party: 'raam', label: 'kept', topic: 'government' });
  assert.deepEqual(at('party=nobody&label=קוימה&topic=x'), NONE);
  assert.equal(trackerParams(at('topic=draft&party=raam')), 'party=raam&topic=draft');
  assert.equal(trackerParams(NONE), '');
});

test('the labels listed on the method page are exactly the labels in use, in both languages', () => {
  const used = Object.keys(PROMISE_LABELS).filter((k) => promises.items.some((i) => i.status === PROMISE_LABELS[k]));
  for (const P of [HE, EN]) assert.deepEqual(P.method.labels.map(([k]) => k), used);
  assert.deepEqual(HE.labels, PROMISE_LABELS);
  assert.equal(new Set(used.map((k) => HE.icons[k])).size, used.length, 'each label has its own icon');
});

test('the build stops on an item whose date has come, names it, and writes nothing', (t) => {
  if (!exists(join(ROOT, 'research', 'j2b-map.json'))) { t.skip('research/ is not here'); return; }
  const files = ['promises.json', 'meta.json'].map((f) => join(ROOT, 'site', 'data', f));
  const before = files.map((f) => readFileSync(f, 'utf8'));
  const due = promises.items.filter((i) => i.dueDate);
  assert.ok(due.length);
  const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'build-promises.mjs'), `--asOf=${due[0].dueDate}`], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, new RegExp(`(${due.map((i) => i.id).join('|')}): its date .* has passed. Write its new label, reason and evidence`));
  assert.deepEqual(files.map((f) => readFileSync(f, 'utf8')), before);
});

// ---------- the Hebrew around a party's name ----------
// הליכוד is masculine, הדמוקרטים and המילואימניקים והכלכלית are plural, every other party name is feminine. A verb or an
// adjective right after the name (with "לא" or "כבר" between them) has to agree with it.
const FEM = 'הקימה|הצטרפה|חתמה|המליצה|הצביעה|אינה|קיבלה|דרשה|יכולה|חברה|תמכה|נמנעה|התחייבה|הייתה|אמרה|פעלה|הסכימה|פרסמה';
const MASC = 'הקים|הצטרף|חתם|המליץ|הצביע|אינו|קיבל|דרש|יכול|חבר|תמך|נמנע|התחייב|היה|אמר|פעל|הסכים|פרסם';
const PLUR = 'הקימו|הצטרפו|חתמו|המליצו|הצביעו|אינם|קיבלו|דרשו|יכולים|חברים|תמכו|נמנעו|התחייבו|היו|אמרו|פעלו|הסכימו|פרסמו';
const WRONG = (id) => (id === 'likud' ? `${FEM}|${PLUR}` : ['democrats', 'kalkalit'].includes(id) ? `${FEM}|${MASC}` : `${MASC}|${PLUR}`);
const agreementErrors = (text) => {
  const out = [];
  // A name that ends a list ("א, ב וג אינם חברים") takes the list's plural, so only a name on its own is checked here.
  for (const m of text.matchAll(/(?<!של |\{party:[a-z-]+\},? ?ו?)\{party:([a-z-]+)\} (?:(?:לא|כבר) )?([א-ת]+)/g)) if (new RegExp(`^(${WRONG(m[1])})$`).test(m[2])) out.push(m[0]);
  // A list with הליכוד or הדמוקרטים in it takes the masculine plural.
  for (const m of text.matchAll(/((?:\{party:[a-z-]+\}, )*\{party:[a-z-]+\} ו\{party:[a-z-]+\}) (אינן|חברות|תמכו|הצטרפו)/g)) if (/likud|democrats|kalkalit/.test(m[1]) && /אינן|חברות/.test(m[2])) out.push(m[0]);
  const filled = fillTokens(text, (_, id) => parties.find((p) => p.id === id)?.name ?? id);
  out.push(...(filled.match(/(?<![א-ת])[וש]?[לבכ]ה(ליכוד|דמוקרטים|רשימה המשותפת|ציונות הדתית|מילואימניקים)/g) ?? []));
  return out;
};

test('the agreement check catches the known wrong forms, and passes the right ones', () => {
  for (const bad of ['{party:likud} לא הקימה ממשלה', '{party:democrats} הצטרפה לממשלה', '{party:democrats} חתמה על ההסכם', '{party:shas} המליץ', '{party:raam} הצביעו נגד',
    '{party:raam}, {party:joint-list} ו{party:likud} אינן חברות בה']) assert.notDeepEqual(agreementErrors(bad), [], bad);
  for (const good of ['{party:likud} לא הקים ממשלה', '{party:democrats} הצטרפו לממשלה', '{party:democrats} חתמו על ההסכם', 'תיק ביטחון הפנים ניתן ל{party:democrats}',
    '{party:likud}, {party:shas}, {party:raam} ו{party:joint-list} אינם חברים בה', '{party:raam} ו{party:joint-list} אינן חלק מהקואליציה', 'ו{party:utj} חברה בה']) assert.deepEqual(agreementErrors(good), [], good);
});

test('fillTokens: a party name loses its article after ל, ב or כ', () => {
  const fill = (t) => fillTokens(t, (_, id) => parties.find((p) => p.id === id).name);
  assert.equal(fill('ניתן ל{party:democrats}'), 'ניתן לדמוקרטים');
  assert.equal(fill('ל{party:likud}, ל{party:shas} ו{party:democrats}'), 'לליכוד, לש״ס והדמוקרטים');
});

test('every text with a party token agrees with the name, for every party', () => {
  const texts = [];
  (function walk(o) { if (typeof o === 'string') { if (o.includes('{party:')) texts.push(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(promises);
  (function walk(o) { if (typeof o === 'string') { if (o.includes('{party:')) texts.push(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(scenarios);
  assert.ok(texts.length);
  for (const t of texts) assert.deepEqual(agreementErrors(t), [], t);
});

test('normalizeClause fixes the mirrored punctuation, and only that', () => {
  assert.equal(normalizeClause('בהתאם לחוק ועדות חקירה, התשכ"ט ,1969-בתוך 14 ימים'), 'בהתאם לחוק ועדות חקירה, התשכ"ט-1969, בתוך 14 ימים');
  assert.equal(normalizeClause('לשנים 2027 ו 2028-ייקבע תקציב'), 'לשנים 2027 ו-2028 ייקבע תקציב');
  assert.equal(normalizeClause('השתתפות המדינה – 75%במוסד מוכר ו 55%-במוסד פטור'), 'השתתפות המדינה – 75% במוסד מוכר ו-55% במוסד פטור');
  assert.equal(normalizeClause('הצעת חוק-יסוד: השירות (להלן": הצעת חוק-היסוד")'), 'הצעת חוק-יסוד: השירות (להלן: "הצעת חוק-היסוד")');
  assert.equal(normalizeClause('לא יאוחר מ 15-ימים מיום'), 'לא יאוחר מ-15 ימים מיום');
  // A word the text layer split (checked against the page image), and a backslash the page itself prints (kept).
  assert.equal(normalizeClause('גירושין ומעמד אי שי; הגיור'), 'גירושין ומעמד אישי; הגיור');
  assert.equal(normalizeClause('אורחות החיים בה\\, הסטטוס'), 'אורחות החיים בה\\, הסטטוס');
  const plain = 'יוקצו 20 מיליון ש״ח לקרן הסיוע ללומדי תורה.';
  assert.equal(normalizeClause(plain), plain);
});

test('cleanAgreementText joins lines and drops page headers and list markers, as J1 did', () => {
  const raw = '\u200Fהסכם קואליציוני לכינון הממשלה ה-38\n(א) להקים ועדת\nחקירה ממלכתית\n\f-3-\nבתוך 14 ימים';
  assert.equal(cleanAgreementText(raw).trim(), 'להקים ועדת חקירה ממלכתית בתוך 14 ימים');
});

test('compilations are matched by URL, not by outlet', () => {
  assert.ok(isCompilation('https://www.kan.org.il/content/kan-news/politic/1127497/'));
  assert.ok(isCompilation('https://jpost.com/israel-news/article-917707?utm=x#top'));
  assert.ok(isCompilation('https://mila-zo-mila.vercel.app/data/site.json'));
  // A straight report on the same outlets is a normal source (owner, 23.12.2026).
  assert.ok(!isCompilation('https://www.kan.org.il/content/kan-news/politic/1129785/'));
  assert.ok(!isCompilation('https://www.jpost.com/israel-election-2026/article-912624'));
  assert.ok(!isCompilation('https://www.jdn.co.il/news/2504820/'));
  assert.equal(normUrl('https://www.Example.com/a/b/?q=1#f'), 'example.com/a/b');
});

test('validatePromises: no source, no label', () => {
  const d = copy();
  const i = d.items.find((x) => x.status === 'הופרה');
  i.evidence = [];
  assert.ok(has(check(d), new RegExp(`${i.id}: status .* without evidence`)));
  const d2 = copy();
  d2.items.find((x) => x.status === 'קוימה').evidence = ['NOPE'];
  assert.ok(has(check(d2), /does not resolve/));
});

test('validatePromises: every item has a label and a reason of its own', () => {
  const bad = (patch) => { const d = copy(); Object.assign(d.items[0], patch); return check(d); };
  assert.ok(has(bad({ status: null }), /bad status/));
  assert.ok(has(bad({ status: 'בוצעה' }), /bad status/));
  assert.ok(has(bad({ reason: '' }), /needs a reason/));
  for (const reason of ['לא נבחן: המפלגה לא הצטרפה לממשלה.', 'אין מעשה של המפלגה עצמה לבחון.', 'בדיקה עצמאית נוספת לא הסכימה.']) assert.ok(has(bad({ reason }), /generic reason/), reason);
});

test('validatePromises: URLs must be http(s), and never a compilation, quotes included', () => {
  const d = copy();
  d.items[0].sourceUrl = 'javascript:alert(1)';
  assert.ok(has(check(d), /not an http\(s\) URL/));
  const d2 = copy();
  d2.items[0].sourceUrl = 'https://www.jpost.com/israel-news/politics-and-diplomacy/article-917659';
  assert.ok(has(check(d2), /compilation piece is never a source/));
  const d3 = copy();
  Object.values(d3.evidence).find((e) => e.alsoUrl).alsoUrl = 'https://www.israelhayom.com/news/politcal/article/403635';
  assert.ok(has(check(d3), /compilation piece/));
});

test('validatePromises: the order, the tokens, the parties in meta.json, and no counts', () => {
  const d = copy();
  d.items.reverse();
  assert.ok(has(check(d), /mechanical order/));
  for (const k of ['reason', 'note', 'context', 'contextAfter']) {
    const d3 = copy();
    d3.items[0][k] = 'ראו {party:nobody}.';
    assert.ok(has(check(d3), /bad token/), k);
  }
  const d4 = copy();
  d4.counts = { likud: 3 };
  assert.ok(has(check(d4), /no count, total or score keys/));
  const d5 = copy();
  d5.government = { ...d5.government, members: [] };
  assert.ok(has(check(d5), /government must equal/));
  assert.ok(has(check(promises, { meta: { promiseParties: ['likud'] } }), /promiseParties must be/));
});

test('validatePromises: before the quote only the question asked, an explanation after it as a full phrase', () => {
  const d = copy();
  d.items[0].context = '״היא״: הממשלה הבאה';
  assert.ok(has(check(d), /only the question asked goes before the quote/));
  d.items[0].context = 'תשובה לשאלה אם יצטרף לממשלה';
  d.items[0].contextAfter = '״היא״: הממשלה הבאה';
  assert.ok(has(check(d), /contextAfter must be a full phrase/));
  d.items[0].contextAfter = 'ב״היא״ הכוונה לממשלה הבאה';
  assert.deepEqual(check(d), check(copy()));
});

test('validatePromises: a due-date label must match asOf', () => {
  const d = copy();
  const i = d.items.find((x) => x.evidence.length && !x.dueDate);
  i.status = 'טרם הגיע המועד';
  i.dueDate = '2026-01-01';
  assert.ok(has(check(d), new RegExp(`${i.id}: .* does not match asOf`)));
  i.dueDate = '2027-03-10';
  assert.ok(!has(check(d), new RegExp(i.id)));
  i.status = 'המועד עבר';
  assert.ok(has(check(d), /does not match asOf/));
  // A file built earlier can't outlive the date.
  assert.ok(has(check({ ...copy(), asOf: '2027-03-10' }), /C002: .* does not match asOf/));
});

test('validatePromises: a quoted clause must be in its agreement, and text from the media is never a clause', () => {
  const d = copy();
  const [id, c] = Object.entries(d.evidence).find(([, e]) => e.clause);
  const quote = c.he.match(/״([^״]+)״/)[1];
  assert.ok(check(d, { agreementText: () => 'טקסט אחר לגמרי' }).some((e) => e.includes(`evidence ${id}`)));
  assert.ok(!check(d, { agreementText: () => `פתיח. ${quote} סוף.` }).some((e) => e.includes(`evidence ${id}:`)));
  const media = Object.values(d.evidence).find((e) => e.media);
  assert.ok(media);
  assert.match(media.he, /מהתקשורת/);
  media.clause = c.clause;
  assert.ok(has(check(d), /text from the media can't be a clause/));
});

// The English page (#76): the Hebrew file's items, order, labels, dates and links, with the texts in English.
test('localizePromises: only the texts change, and promises.json stays as it was', () => {
  const before = JSON.stringify(promises);
  const en = localizePromises(promises, promisesEn);
  assert.equal(JSON.stringify(promises), before);
  assert.equal(en.asOf, promises.asOf);
  const TEXT = new Set(['speaker', 'context', 'contextAfter', 'reason', 'note', 'quoteTranslationEn']);
  const rest = (i) => Object.fromEntries(Object.entries(i).filter(([k]) => !TEXT.has(k)));
  assert.deepEqual(en.items.map(rest), promises.items.map(rest));
  for (const [n, i] of en.items.entries()) {
    const he = promises.items[n];
    assert.equal(i.quoteTranslationEn, promisesEn.items[i.id].quote);
    assert.equal(i.speaker, he.speaker === parties.find((p) => p.id === i.party).name ? null : promisesEn.speakers[he.speaker], i.id);
    for (const f of ['context', 'contextAfter', 'note']) assert.equal(i[f] === null, he[f] == null, `${i.id} ${f}`);
  }
  for (const [id, e] of Object.entries(en.evidence)) {
    assert.deepEqual(e.original, quotedSpans(promises.evidence[id].he));
    assert.equal(e.url, promises.evidence[id].url);
    if (e.clause) assert.deepEqual([e.clause.agreement, e.clause.page], [promises.evidence[id].clause.agreement, promises.evidence[id].clause.page]);
  }
  for (const f of ['party', 'label', 'topic']) for (const v of ['raam', 'kept', 'government']) assert.deepEqual(filterPromises(en, { ...NONE, [f]: v }).map((i) => i.id), filterPromises(promises, { ...NONE, [f]: v }).map((i) => i.id));
});

test('SECTION_REF: a whole reference, or a letter alone, and nothing else', () => {
  const refs = (t) => t.match(SECTION_REF) ?? [];
  assert.deepEqual(refs('section 19(ז)(1), Appendices (ד), (ה) and (ו), section 12 (opening), 2(ח)(3)'), ['19(ז)(1)', '(ד)', '(ה)', '(ו)', '2(ח)(3)']);
  assert.deepEqual(refs('55 seats (2026), (JDN), 58 for'), []);
});

// The promise tracker (#74): the mechanical order, the clause normalization, the compilation list, and every rule of
// validatePromises, on the live file and on broken copies of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData, validatePromises, normalizeClause, cleanAgreementText, isCompilation, normUrl } from '../scripts/lib.mjs';
import { promiseOrder, promisesFor, PROMISE_KINDS } from '../site/js/compat.js';

const { parties, scenarios, promises } = loadData();
const copy = () => structuredClone(promises);
const check = (d) => validatePromises(d, { parties, scenarios });
const has = (errs, re) => errs.some((e) => re.test(e));

test('the live promises.json passes validatePromises', () => {
  assert.ok(promises, 'site/data/promises.json exists');
  assert.deepEqual(check(promises), []);
});

test('order: by kind, then date, then id, never by status', () => {
  const items = [
    { id: 'b', kind: 'C', date: '2026-01-01', party: 'x', status: 'הופרה' },
    { id: 'a', kind: 'A', date: '2026-05-01', party: 'x', status: null },
    { id: 'c', kind: 'A', date: '2026-02-01', party: 'x', status: 'קוימה' },
    { id: 'd', kind: 'A', date: '2026-02-01', party: 'x', status: null },
    { id: 'e', kind: 'B', date: '2025-01-01', party: 'y', status: null },
  ];
  assert.deepEqual([...items].sort(promiseOrder).map((i) => i.id), ['c', 'd', 'a', 'e', 'b']);
  // Changing the statuses changes nothing.
  const flipped = items.map((i) => ({ ...i, status: i.status ? null : 'קוימה' }));
  assert.deepEqual([...flipped].sort(promiseOrder).map((i) => i.id), ['c', 'd', 'a', 'e', 'b']);
  assert.deepEqual(promisesFor({ items }, 'x').map((g) => [g.kind, g.items.map((i) => i.id)]), [['A', ['c', 'd', 'a']], ['C', ['b']]]);
  assert.deepEqual(PROMISE_KINDS, ['A', 'B', 'C', 'D']);
});

test('a party with no verified items gets no groups (the sheet shows one plain line)', () => {
  assert.deepEqual(promisesFor({ items: [] }, 'likud'), []);
  assert.deepEqual(promisesFor(promises, 'no-such-party'), []);
});

test('every party has its items in the live file in the mechanical order', () => {
  for (const p of parties) {
    const flat = promisesFor(promises, p.id).flatMap((g) => g.items.map((i) => i.id));
    assert.deepEqual(flat, promises.items.filter((i) => i.party === p.id).map((i) => i.id), p.id);
  }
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

test('validatePromises: no source, no status', () => {
  const d = copy();
  const i = d.items.find((x) => x.status);
  i.evidence = [];
  assert.ok(has(check(d), new RegExp(`${i.id}: status .* without evidence`)));
  const d2 = copy();
  d2.items.find((x) => x.status).evidence = [{ type: 'clause', id: 'NOPE' }];
  assert.ok(has(check(d2), /does not resolve/));
});

test('validatePromises: URLs must be http(s), and never a compilation, quotes included', () => {
  const d = copy();
  d.items[0].sourceUrl = 'javascript:alert(1)';
  assert.ok(has(check(d), /not an http\(s\) URL/));
  const d2 = copy();
  d2.items[0].sourceUrl = 'https://www.jpost.com/israel-news/politics-and-diplomacy/article-917659';
  assert.ok(has(check(d2), /compilation piece is never a source/));
  const d3 = copy();
  Object.values(d3.acts)[0].sources[0].url = 'https://www.israelhayom.com/news/politcal/article/403635';
  assert.ok(has(check(d3), /compilation piece/));
});

test('validatePromises: the order, the statuses, the tokens, and no counts', () => {
  const d = copy();
  d.items.reverse();
  assert.ok(has(check(d), /mechanical order/));
  const d2 = copy();
  d2.items[0].status = 'בוצעה';
  assert.ok(has(check(d2), /bad status/));
  const d3 = copy();
  d3.items[0].reason = 'ראו {party:nobody}.';
  assert.ok(has(check(d3), /bad token/));
  const d4 = copy();
  d4.counts = { likud: 3 };
  assert.ok(has(check(d4), /no count, total or score keys/));
  const d5 = copy();
  d5.government = { ...d5.government, members: [] };
  assert.ok(has(check(d5), /government must equal/));
});

test('validatePromises: a due-date state must match asOf', () => {
  const d = copy();
  const i = d.items.find((x) => x.evidence.length);
  i.status = 'טרם הגיע המועד';
  i.dueDate = '2026-01-01';
  assert.ok(has(check(d), /does not match asOf/));
  i.dueDate = '2027-03-10';
  assert.ok(!has(check(d), new RegExp(i.id)));
  i.status = 'המועד עבר';
  assert.ok(has(check(d), /does not match asOf/));
});

test('validatePromises: a clause must be in its agreement text', () => {
  const d = copy();
  const [id, c] = Object.entries(d.clauses)[0];
  const agreementText = () => 'טקסט אחר לגמרי';
  assert.ok(validatePromises(d, { parties, scenarios, agreementText }).some((e) => e.includes(`clause ${id}`)));
  const ok = () => `פתיח. ${c.text} סוף.`;
  assert.ok(!validatePromises(d, { parties, scenarios, agreementText: ok }).some((e) => e.includes(`clause ${id}:`)));
});

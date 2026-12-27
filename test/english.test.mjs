import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData, validateEnglish, validatePositions, validatePromisesEnglish, validateSharedQuotes, promiseHashes } from '../scripts/lib.mjs';
import { S as EN, NAMES } from '../site/js/strings.en.js';
import { S as HE } from '../site/js/strings.js';
import { quoteAttribution, correctionMailto, SITE_TRANSLATOR } from '../site/js/links.js';

const data = loadData();

// Pinned from the approved name list (docs/research/decisions.md): GPO English list, the party's own English, or a
// transliteration. A Hebrew name is transliterated unless it has an established English one.
const NAMES_EN = {
  likud: ['Likud', 'Benjamin Netanyahu'],
  yashar: ['Yashar!', 'Gadi Eisenkot'],
  together: ['Beyachad', 'Naftali Bennett'],
  democrats: ['The Democrats', 'Yair Golan'],
  'joint-list': ['The Joint List', 'Yousef Jabareen'],
  'otzma-yehudit': ['Otzma Yehudit', 'Itamar Ben-Gvir'],
  shas: ['Shas', 'Aryeh Deri'],
  utj: ['United Torah Judaism', 'Yaakov Asher'],
  'yisrael-beiteinu': ['Yisrael Beytenu', 'Avigdor Liberman'],
  'religious-zionism': ['Religious Zionism', 'Bezalel Smotrich'],
  raam: ["Ra'am", 'Mansour Abbas'],
  kalkalit: ['The Reservists and the Economic Party', 'Yoaz Hendel and Yaron Zelekha'],
  zehut: ['Zehut', 'Moshe Feiglin'],
  'amcha-yisrael': ['Amcha Yisrael', 'Ofer Winter'],
};

test('every party has its approved English name and leader', () => {
  assert.deepEqual(Object.keys(NAMES_EN).sort(), data.parties.map((p) => p.id).sort());
  for (const p of data.parties) assert.deepEqual([p.en.name, p.en.leader], NAMES_EN[p.id], p.id);
});

test('the English data is complete: validateEnglish passes on the live files', () => {
  assert.deepEqual(validateEnglish(data), []);
});

test('validateEnglish flags a missing or Hebrew en field, and allows a ballot letter in parentheses', () => {
  const party = (en) => ({ id: 'x', name: 'א', officialName: 'א', leader: 'ב', components: ['ג', 'ד'], en });
  const meta = { resultsStatus: 'ב', en: { resultsStatus: 'b' } };
  const run = (p, m = meta) => validateEnglish({ parties: [p], meta: m, results: null, scenarios: null });
  assert.deepEqual(run(party({ name: 'X', officialName: 'X (ט)', leader: 'Y', components: ['A', 'B'] })), []);
  assert.match(run(party({ name: 'X', officialName: 'X', leader: 'Y' })).join(), /en\.components/);
  assert.match(run(party({ name: 'X', officialName: 'X', leader: 'יוסי', components: ['A', 'B'] })).join(), /en\.leader/);
  assert.match(run(party({ name: 'X', officialName: 'X', leader: 'Y', components: ['A'] })).join(), /en\.components/);
  assert.match(run(party({ name: 'X', officialName: 'X', leader: 'Y', components: ['A', 'B'] }), { ...meta, en: {} }).join(), /meta: missing or non-English en\.resultsStatus/);
});

test('every person and channel named in the positions has an English name', () => {
  const named = new Set(data.positions.flatMap((p) => [p.quoteBy, p.quoteChannel, p.quoteTranslatedBy, p.redLineBy, p.redLineChannel]).filter((v) => v && v !== SITE_TRANSLATOR));
  assert.deepEqual([...named].filter((n) => !NAMES[n]), []);
  assert.ok(Object.values(NAMES).every((n) => !/[֐-׿]/.test(n)));
});

test('English quote attribution and correction mail', () => {
  assert.equal(
    quoteAttribution({ quoteBy: 'מנסור עבאס', quoteChannel: 'פייסבוק', quoteTranslatedBy: 'כיפה', sourceUrl: 'https://www.kipa.co.il/x', sourceType: 'statement', sourceDate: '2026-08-26' }, "Ra'am", EN),
    'Mansour Abbas, Facebook, 26 Aug 2026 (Hebrew translation: Kipa)');
  assert.equal(quoteAttribution({ sourceUrl: 'https://www.mako.co.il/news-politics/x', sourceType: 'statement', sourceDate: null }, 'Shas', EN), 'Shas, N12 (Mako)');
  assert.equal(quoteAttribution({ sourceUrl: 'https://www.hakalkalit.org/x', sourceType: 'platform', sourceDate: null }, 'The Reservists and the Economic Party', EN),
    'The Reservists and the Economic Party, The New Economic Party');
  const q = new URL(correctionMailto({ party: 'Shas', topic: 'Draft', url: 'https://x.example/#results?l=en' }, EN)).searchParams;
  assert.equal(q.get('subject'), 'Correction: Shas · Draft');
  assert.ok(q.get('body').startsWith('Link to the page: https://x.example/'));
});

test('every position has an English summary, and every non-English quote an English translation', () => {
  const parties = [{ id: 'p' }];
  const topics = [{ id: 't' }];
  // A null row with a source (a quote needs one).
  const row = (extra) => ({ partyId: 'p', topicId: 't', position: null, redLine: false, summary: 'תקציר', summaryEn: 'Summary', quote: null,
    sourceUrl: 'https://a.example/', ...extra });
  const run = (extra) => validatePositions([row(extra)], parties, topics).join();
  assert.equal(run({}), '');
  assert.match(run({ summaryEn: null }), /summaryEn/);
  assert.match(run({ summaryEn: 'תקציר' }), /summaryEn/);
  assert.match(run({ quote: 'ציטוט', quoteTranslationEn: null }), /quoteTranslationEn/);
  assert.equal(run({ quote: 'ציטוט', quoteTranslationEn: 'A quote' }), '');
  assert.equal(run({ quote: 'دولة فلسطين', quoteTranslationEn: 'The State of Palestine' }), '');
  // A quote already in English needs no translation, and must not get one.
  assert.equal(run({ quote: 'We are staying', quoteTranslationEn: null }), '');
  assert.match(run({ quote: 'We are staying', quoteTranslationEn: 'We are staying' }), /quoteTranslationEn/);
});

test('an additional source is a URL, and only next to a main source (a null row\'s dated note included)', () => {
  const parties = [{ id: 'p' }];
  const topics = [{ id: 't' }];
  const row = (extra) => ({ partyId: 'p', topicId: 't', position: -2, redLine: false, summary: 'תקציר', summaryEn: 'Summary', quote: null,
    sourceUrl: 'https://a.example/', sourceType: 'platform', ...extra });
  const run = (extra) => validatePositions([row(extra)], parties, topics).join();
  assert.equal(run({ extraSourceUrl: 'https://b.example/plan' }), '');
  assert.equal(run({ extraSourceUrl: null }), '');
  assert.match(run({ extraSourceUrl: 'not a url' }), /extraSourceUrl/);
  assert.match(run({ position: null, sourceUrl: null, sourceType: null, extraSourceUrl: 'https://b.example/' }), /extraSourceUrl/);
  assert.equal(run({ position: null, sourceType: null, extraSourceUrl: 'https://b.example/platform-1999.pdf' }), '');
});

test('every source link is https: a plain http: link is refused (#12)', () => {
  const parties = [{ id: 'p' }];
  const topics = [{ id: 't' }];
  const row = (extra) => ({ partyId: 'p', topicId: 't', position: -2, redLine: false, summary: 'תקציר', summaryEn: 'Summary', quote: null,
    sourceUrl: 'https://a.example/', sourceType: 'platform', ...extra });
  const run = (extra) => validatePositions([row(extra)], parties, topics).join();
  assert.equal(run({}), '');
  assert.match(run({ sourceUrl: 'http://a.example/' }), /sourceUrl/);
  assert.match(run({ viaUrl: 'http://v.example/' }), /viaUrl/);
  assert.match(run({ extraSourceUrl: 'http://b.example/' }), /extraSourceUrl/);
});

test('a null row may carry what was found: a valid source and date, a quote only with a source, and no source type', () => {
  const parties = [{ id: 'p' }];
  const topics = [{ id: 't' }];
  const row = (extra) => ({ partyId: 'p', topicId: 't', position: null, redLine: false, summary: 'תקציר', summaryEn: 'Summary', quote: null, ...extra });
  const run = (extra) => validatePositions([row(extra)], parties, topics).join();
  assert.equal(run({ sourceUrl: 'https://a.example/', sourceDate: '2026-07-02', quote: 'ציטוט', quoteTranslationEn: 'A quote' }), '');
  assert.equal(run({ sourceUrl: 'https://a.example/', sourceDate: null }), '');
  assert.match(run({ sourceUrl: 'not a url' }), /sourceUrl/);
  assert.match(run({ sourceUrl: 'https://a.example/', sourceDate: '25.10.2026' }), /sourceDate/);
  // An older platform with no exact date: the year alone, on a null row only.
  assert.equal(run({ sourceUrl: 'https://a.example/', sourceDate: '1999' }), '');
  assert.match(validatePositions([row({ position: 1, sourceType: 'platform', sourceUrl: 'https://a.example/', sourceDate: '1999' })], parties, topics).join(), /sourceDate/);
  assert.match(run({ sourceUrl: 'https://a.example/', sourceType: 'statement' }), /sourceType/);
  assert.match(run({ quote: 'ציטוט', quoteTranslationEn: 'A quote' }), /quote without a sourceUrl/);
});

test('null rows shown with their source: the speaker, outlet and date in both languages', () => {
  const pos = (k) => data.positions.find((p) => `${p.partyId}|${p.topicId}` === k);
  const zehut = pos('zehut|inquiry');
  assert.equal(zehut.position, null);
  assert.equal(quoteAttribution(zehut, 'זהות'), 'משה פייגלין, ערוץ 7, 2.7.2026');
  assert.equal(quoteAttribution(zehut, 'Zehut', EN), 'Moshe Feiglin, Arutz Sheva (Israel National News), 2 Jul 2026');
  assert.equal(quoteAttribution(pos('raam|draft'), 'רע״ם'), 'מנסור עבאס, ynet, 27.7.2026');
  // Undated party pages: no date in the line (25.10 was the check date).
  assert.equal(quoteAttribution(pos('otzma-yehudit|religion'), 'עוצמה יהודית'), 'עוצמה יהודית, אתר המפלגה');
  assert.equal(quoteAttribution(pos('amcha-yisrael|religion'), 'Amcha Yisrael', EN), 'Amcha Yisrael, Party website');
});

test('a year-only source date reads as a year in both languages', () => {
  assert.equal(EN.fmtDate('1999'), '1999');
  assert.equal(EN.sheet.date(EN.fmtDate('1999')), 'from 1999');
  assert.equal(EN.sheet.date(EN.fmtDate('2026-07-02')), 'dated 2 Jul 2026');
  assert.equal(HE.sheet.date(HE.fmtDate('2006')), 'משנת 2006');
  assert.equal(HE.sheet.date(HE.fmtDate('2026-07-02')), 'מתאריך 2.7.2026');
});

// The promise tracker in English (#76): complete, and every rule fails on a broken copy.
test('validatePromisesEnglish: the live file passes, and a missing file fails', () => {
  assert.deepEqual(validatePromisesEnglish(data.promises, data.promisesEn, data.parties), []);
  assert.match(validateEnglish({ ...data, promisesEn: null }).join(), /promises\.en\.json is missing/);
});

test('validatePromisesEnglish: missing, extra, stale, Hebrew, tokens, numbers, dates, sections, quotes, names', () => {
  const run = (change) => {
    const d = structuredClone(data.promises), en = structuredClone(data.promisesEn);
    change(en, d);
    return validatePromisesEnglish(d, en, data.parties).join('\n');
  };
  assert.match(run((en) => { delete en.items.J012; }), /item J012: missing/);
  assert.match(run((en) => { en.items.X1 = en.items.J012; }), /item X1: not in the Hebrew data/);
  assert.match(run((en) => { delete en.items.J012.reason; }), /J012 \(en\) reason: missing or non-English/);
  assert.match(run((en) => { delete en.items.J012.note; }), /J012 \(en\) note: missing/);
  assert.match(run((en) => { en.items.J022.note = 'New.'; }), /J022 \(en\) note: English with no Hebrew/);
  assert.match(run((en) => { en.items.J012.quote += ' שלום'; }), /J012 \(en\) quote: missing or non-English/);
  assert.match(run((en) => { en.items.J012.quote += ' سلام'; }), /J012 \(en\) quote: missing or non-English/);
  assert.match(run((en, d) => { d.items.find((i) => i.id === 'J012').quote += '.'; }), /J012 \(en\): the Hebrew changed/);
  assert.match(run((en, d) => { d.evidence.gov.he += '.'; }), /evidence gov \(en\): the Hebrew changed/);
  assert.match(run((en, d) => { d.mkNotes.yashar[0].he += '.'; }), /MK notes and post-election statements \(en\): the Hebrew changed/);
  assert.match(run((en) => { en.items.J022.reason = en.items.J022.reason.replace('{party:utj}', 'United Torah Judaism'); }), /J022 \(en\) reason: party tokens differ/);
  assert.match(run((en) => { en.evidence.vote = en.evidence.vote.replace('58', '85'); }), /evidence vote \(en\): numbers differ/);
  assert.match(run((en) => { en.evidence.gov = en.evidence.gov.replace('Dec', 'Nov'); }), /evidence gov \(en\): no Dec/);
  assert.match(run((en) => { en.evidence.U19z1 = en.evidence.U19z1.replace('(ז)', '(ח)'); }), /evidence U19z1 \(en\): section references differ/);
  assert.match(run((en) => { en.evidence.U12 = en.evidence.U12.replace(/[“”]/g, ''); }), /evidence U12 \(en\): 0 quoted spans, the Hebrew has 1/);
  assert.match(run((en) => { en.evidence.plan = en.evidence.plan.replace('from the media', 'from a report'); }), /must say it is from the media/);
  assert.match(run((en) => { en.items.J023.reason += ' More.'; }), /the same Hebrew has another English elsewhere/);
  assert.match(run((en) => { en.speakers['ירון זליכה'] = 'Yaron Zelicha'; }), /"Yaron Zelicha", elsewhere on the site "Yaron Zelekha"/);
  assert.match(run((en) => { en.sections = {}; }), /section "12 \(פתיח\)" has no English name/);
  assert.match(run((en) => { en.agreements.utj = ''; }), /agreement utj \(en\): missing/);
  assert.match(run((en) => { en.relatedStatements.yashar[0].exchange.pop(); }), /exchange 2: missing/);
  assert.equal(JSON.stringify(promiseHashes(data.promises)), JSON.stringify(data.promisesEn.of));
});

test('validateSharedQuotes: a quote, or a sentence of it, in both files has one English', () => {
  assert.deepEqual(validateSharedQuotes(data.positions, data.promises, data.promisesEn), []);
  const run = (change) => {
    const pos = structuredClone(data.positions), en = structuredClone(data.promisesEn);
    change(en.items, (party, topic) => pos.find((p) => p.partyId === party && p.topicId === topic));
    return validateSharedQuotes(pos, data.promises, en).join('\n');
  };
  // The case that started it: one quote, two translations.
  assert.match(run((items) => { items.J094.quote = items.J094.quote.replace('a euphemism', 'a laundered name'); }), /religious-zionism\|inquiry quote and promise J094 \(en\): the same quote has two translations/);
  // A red-line quote that is one sentence of a longer promise.
  assert.match(run((items) => { items.C003.quote = items.C003.quote.replace('an entry condition', 'a condition'); }), /together\|draft red-line quote and promise C003 \(en\): the same sentence has two translations/);
  assert.equal(run((items) => { items.C003.quote = items.C003.quote.replace('flagship', 'main'); }), '');
  assert.match(run((items) => { items.C003.quote = items.C003.quote.replace('me. This', 'me, and this'); }), /C003 \(en\): a shared sentence can't be compared/);
  // Closing punctuation is not a difference (J085 has a final period, its position does not).
  assert.equal(run((items, at) => { at('likud', 'palestinian').quoteTranslationEn += '.'; items.J085.quote = items.J085.quote.replace(/\.$/, ''); }), '');
});

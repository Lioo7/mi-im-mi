// The promise tracker (#74): its own page (#tracker) and the method page's group. Loaded by app.js only when one of them
// opens, in results mode, so the first screen carries none of it. Its Hebrew strings come with it and are merged into
// S.promises. The English strings, and the page's English texts (data/promises.en.json, #76), are loaded by app.js only
// for English.
import { S as HE } from './strings.js';
import { P as PROMISES_HE } from './strings.promises.js';
import * as C from './compat.js';
import { esc, quotedSpans, SECTION_REF } from './html.js';
import { quoteAttribution } from './links.js';

Object.assign(HE.promises, PROMISES_HE);

// app.js's helpers, given once by init(): the current strings and language, and the helpers that read the app's state.
let app;
export function init(helpers) { app = helpers; }

/**
 * promises.json with its texts in English (promises.en.json, by the same ids). Labels, dates, links and order are the
 * Hebrew file's. The quotes stay, with their translation next to them, and a piece of evidence keeps the Hebrew words it
 * quotes (`original`). A speaker with no name of its own is the party itself (null).
 */
export function localizePromises(d, en) {
  const each = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]));
  return {
    ...d,
    agreements: each(d.agreements, (a, id) => ({ ...a, title: en.agreements[id] })),
    evidence: each(d.evidence, (e, id) => ({ ...e, he: en.evidence[id], original: quotedSpans(e.he),
      ...(e.clause ? { clause: { ...e.clause, section: en.sections[e.clause.section] ?? e.clause.section } } : {}) })),
    items: d.items.map((it) => {
      const t = en.items[it.id];
      return { ...it, speaker: en.speakers[it.speaker] ?? null, quoteTranslationEn: t.quote, context: t.context ?? null, contextAfter: t.contextAfter ?? null, reason: t.reason, note: t.note ?? null };
    }),
    mkNotes: each(d.mkNotes, (ns, p) => ns.map((n, i) => ({ ...n, mk: en.speakers[n.mk], he: en.mkNotes[p][i], original: quotedSpans(n.he) }))),
    relatedStatements: each(d.relatedStatements, (ss, p) => ss.map((s, i) => { const t = en.relatedStatements[p][i];
      return { ...s, channel: t.channel, note: t.note, exchange: s.exchange.map((x, k) => ({ ...x, speaker: en.speakers[x.speaker], en: t.exchange[k] })) }; })),
  };
}

// Our text. In English each section reference is isolated left to right and kept whole, and its letter is Hebrew, so
// 19(ז)(1) reads in that order in any line and a screen reader names the letter.
export function text(v) {
  if (app.S().lang === 'he') return app.bidi(v);
  let out = '', i = 0;
  for (const m of v.matchAll(SECTION_REF)) {
    out += app.bidi(v.slice(i, m.index)) + `<bdi dir="ltr" class="nw sec-ref">${esc(m[0]).replace(/[\u05D0-\u05EA]+/g, '<bdi lang="he">$&</bdi>')}</bdi>`;
    i = m.index + m[0].length;
  }
  return out + app.bidi(v.slice(i));
}
// The Hebrew words behind a translated quote in our text (English only): under it, smaller and quieter.
const originalHtml = (o) => (o?.length ? `<p class="ev-original" lang="he" dir="rtl">${o.map((q) => `״${esc(q)}״`).join(' … ')}</p>` : '');

const evLink = (url, label) => `<a href="${esc(url)}" rel="noopener" target="_blank">${app.bidi(label)}</a>`;
const LABEL_KEYS = Object.keys(C.PROMISE_LABELS);
// A label's mark: always an icon with its text, in one neutral color (the severity colors encode distance only).
const labelTag = (key) => `<span class="tag tag-status st-${key}"><span class="st-icon" aria-hidden="true">${app.S().promises.icons[key]}</span> ${esc(app.S().promises.labels[key])}</span>`;

// One piece of evidence: what it says, then its source (an agreement's clause with its section, page and file).
function promiseEvidence(e, d) {
  const T = app.S().promises;
  const clause = e.clause && text(T.clauseRef(d.agreements[e.clause.agreement].title, e.clause.section, e.clause.page));
  // The row is a flex box: in English the isolated section would be a column of its own, so the clause is one piece.
  const src = clause
    ? `${app.S().lang === 'he' ? `${clause} ·` : `<span>${clause} ·</span>`} ${evLink(e.url, T.pdf)}`
    : evLink(e.url, T.source);
  return `<li class="ev"><p>${text(app.fillTokens(e.he))}</p>${originalHtml(e.original)}
    <p class="source small">${src}</p>${e.alsoUrl ? `<p class="source small">${evLink(e.alsoUrl, T.sourceMore)}</p>` : ''}</li>`;
}

function promiseItem(it, d) {
  const { bidi, fillTokens, name } = app;
  const S = app.S();
  const T = S.promises;
  const evidence = it.evidence.map((e) => d.evidence[e]);
  const q = { quote: it.quote, quoteTranslation: it.quoteTranslation, quoteTranslationEn: it.quoteTranslationEn, quoteTranslatedBy: it.quoteTranslatedBy,
    quoteBy: it.speaker === app.party(it.party)?.name ? null : it.speaker, quoteChannel: null, sourceUrl: it.sourceUrl, sourceType: null, sourceDate: it.date };
  const key = LABEL_KEYS.find((k) => C.PROMISE_LABELS[k] === it.status);
  return `<li class="promise" data-id="${esc(it.id)}" data-party="${esc(it.party)}" data-date="${esc(it.date)}" tabindex="-1">
    <h3 class="promise-party">${esc(name(it.party))}</h3>
    <blockquote>${it.context ? `<p class="promise-context muted small">${bidi(it.context)}</p>` : ''}${app.quoteHtml(q)}${it.contextAfter ? `<p class="promise-context promise-after muted small">${bidi(it.contextAfter)}</p>` : ''}<p class="q-by">${bidi(quoteAttribution(q, name(it.party), S))}</p></blockquote>
    <p class="source"><a href="${esc(it.sourceUrl)}" rel="noopener" target="_blank">${esc(T.source)}</a></p>
    <p class="promise-status">${labelTag(key)}</p>
    <p class="promise-reason">${text(fillTokens(it.reason))}${it.note ? ` ${text(fillTokens(it.note))}` : ''}</p>
    ${evidence.length ? `<details class="promise-ev"><summary>${esc(T.evidence)}</summary>${evidence.some((e) => e.original?.length) ? `<p class="ev-note muted small">${esc(T.quotesNote)}</p>` : ''}
      <ul class="promise-ev-body">${evidence.map((e) => promiseEvidence(e, d)).join('')}</ul></details>` : ''}
  </li>`;
}

const listItems = (items, d) => items.map((it) => promiseItem(it, d)).join('');
const moreBtn = () => `<button type="button" class="btn btn-ghost tracker-more" data-act="tracker-more" data-key="tracker-more">${esc(app.S().promises.more)}</button>`;
// The labels in use, in their fixed order.
const labelsInUse = (d) => LABEL_KEYS.filter((k) => d.items.some((i) => i.status === C.PROMISE_LABELS[k]));

// Notes on MKs and post-election statements, for the chosen party, or for all in the site's order.
function notesHtml(d, pid) {
  const { bidi, fmtDate, name } = app;
  const T = app.S().promises;
  const ids = pid ? [pid] : app.parties().map((p) => p.id);
  const mk = ids.filter((id) => d.mkNotes[id]?.length);
  const related = ids.filter((id) => d.relatedStatements[id]?.length);
  return `${mk.length ? `<section class="tracker-notes" aria-labelledby="tracker-mk"><h2 id="tracker-mk">${esc(T.mkTitle)}</h2>
    <p class="muted small">${esc(T.mkNote)}</p>
    ${mk.map((id) => `<h3>${esc(name(id))}</h3><ul class="promise-mk">${d.mkNotes[id].map((n) => `<li><strong>${esc(n.mk)}:</strong> ${bidi(n.he)}${n.original?.length ? ` ${esc(app.S().sheet.siteTranslation)}${originalHtml(n.original)}` : ''} <span class="source small">${evLink(n.url, T.source)}</span></li>`).join('')}</ul>`).join('')}</section>` : ''}
    ${related.length ? `<section class="tracker-notes" aria-labelledby="tracker-related"><h2 id="tracker-related">${esc(T.relatedTitle)}</h2>
    ${related.map((id) => `<h3>${esc(name(id))}</h3>${d.relatedStatements[id].map((s) => `<div class="promise-related">
      <blockquote>${s.exchange.map((x) => (x.en ? `<p class="q-text"><strong>${esc(x.speaker)}:</strong></p><p class="q-text" lang="he" dir="rtl">״${esc(x.text)}״</p><p class="q-text q-trans">“${esc(x.en)}”</p>`
    : `<p class="q-text"><strong>${esc(x.speaker)}:</strong> ״${esc(x.text)}״</p>`)).join('')}${s.exchange[0]?.en ? `<p class="muted small">${esc(app.S().sheet.siteTranslation)}</p>` : ''}
      <p class="q-by">${bidi(`${s.channel}, ${fmtDate(s.date)}, ${s.time}`)}</p></blockquote>
      <p class="source small">${evLink(s.url, T.source)}</p><p class="muted small">${bidi(s.note)}</p></div>`).join('')}`).join('')}</section>` : ''}`;
}

// The page (#tracker): the date, the asymmetry sentence, the filters, and `shown` items in the one mechanical order
// (C.filterPromises). No number of items anywhere, filters and announcements included.
export function trackerHtml(d, filter, shown) {
  const { fmtDate, name } = app;
  const S = app.S();
  const T = S.promises;
  const items = C.filterPromises(d, filter);
  const labelBtn = (key, text, icon) => { const on = (filter.label ?? '') === key;
    return `<button type="button" class="tracker-label" data-act="tracker-label" data-id="${key}" data-key="tracker-label-${key || 'all'}" aria-pressed="${on}">${icon ? `<span class="st-icon" aria-hidden="true">${icon}</span> ` : ''}${esc(text)}</button>`; };
  const select = (kind, label, options) => `<label class="compare tracker-pick">${esc(label)}
    <select data-act="tracker-pick" data-kind="${kind}" data-key="tracker-${kind}"><option value="">${esc(T.all)}</option>${options.map(([v, t]) => `<option value="${esc(v)}"${filter[kind] === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const filtered = Boolean(filter.party || filter.label || filter.topic);
  return `<h1 class="page-title" id="tracker-title" tabindex="-1">${esc(T.title)}</h1>
    <p class="muted small promises-asof">${esc(T.asOf)}<time datetime="${esc(d.asOf)}">${esc(fmtDate(d.asOf))}</time> · <a href="#promises-rule" data-key="tracker-how">${esc(T.howLink)}</a></p>
    ${app.seatSourceLine()}
    <p class="note note-soft promises-asym">${esc(T.asymmetry)}</p>${T.sitWith ? `
    <p class="muted small promises-sit">${esc(T.sitWith)}</p>` : ''}
    <div class="tracker-filters">
      <div class="tracker-labels" role="group" aria-label="${esc(T.byLabel)}">${labelBtn('', T.all, '')}${labelsInUse(d).map((k) => labelBtn(k, T.labels[k], T.icons[k])).join('')}</div>
      ${select('party', T.byParty, app.parties().filter((p) => d.items.some((i) => i.party === p.id)).map((p) => [p.id, name(p.id)]))}
      ${select('topic', T.byTopic, [[C.PROMISE_GOV_TOPIC, T.govTopic], ...app.topics().map((t) => [t.id, t.name])])}
      <button type="button" class="link-btn tracker-clear" data-act="tracker-clear" data-key="tracker-clear"${filtered ? '' : ' disabled'}>${esc(T.clear)}</button>
    </div>
    <h2 class="sr-only">${esc(T.listTitle)}</h2>
    ${items.length ? `<ol class="promise-list">${listItems(items.slice(0, shown), d)}</ol>${items.length > shown ? moreBtn() : ''}` : `<p class="promises-empty">${esc(T.noMatch)}</p>`}
    ${notesHtml(d, filter.party)}`;
}

// "Show more": the next items, added in place, so what is open above stays open. Returns how many are shown now.
export function showMore(root, d, filter, shown) {
  const items = C.filterPromises(d, filter);
  const next = Math.min(items.length, shown + C.PROMISES_PAGE);
  const list = root.querySelector('.promise-list');
  list.insertAdjacentHTML('beforeend', listItems(items.slice(shown, next), d));
  if (next >= items.length) root.querySelector('.tracker-more').remove();
  list.children[shown]?.focus();
  return next;
}

// The method page's group body (results mode): the asymmetry sentence, what is collected and shown, the labels and rules.
export function methodHtml() {
  const { bidi } = app;
  const T = app.S().promises;
  const M = T.method;
  const para = (/** @type {string[]} */ [b, t]) => `<p><strong>${esc(b)}</strong> ${bidi(t)}</p>`;
  return `<p class="note note-soft">${esc(T.asymmetry)}</p>
    ${para(M.collected)}${para(M.about)}${para(M.shown)}${para(M.basis)}
    <section id="promises-rule" class="anchor" tabindex="-1">
      <p><strong>${esc(M.labelsTitle)}</strong></p>
      <ul class="promise-labels">${M.labels.map(([k, t]) => `<li>${labelTag(k)} ${esc(t)}</li>`).join('')}</ul>
      <p><strong>${esc(M.rulesTitle)}</strong></p>
      <ul>${M.rules.map(([l, t]) => `<li><strong>${esc(l)}:</strong> ${bidi(t)}</li>`).join('')}</ul>
    </section>
    ${para(M.mk)}`;
}

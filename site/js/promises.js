// The promise tracker (#74): the party sheet's "הבטחות מול מעשים" section and the method page's group. Loaded by app.js
// only when needed (the first party sheet in Hebrew, or the method page, in results mode), together with
// data/promises.json, so the first screen carries none of it. Its strings come with it and are merged into S.promises.
import { S as HE } from './strings.js';
import { S as EN } from './strings.en.js';
import { P as PROMISES_HE } from './strings.promises.js';
import { P as PROMISES_EN } from './strings.promises.en.js';
import * as C from './compat.js';
import { esc, keepWhole } from './html.js';
import { quoteAttribution } from './links.js';

Object.assign(HE.promises, PROMISES_HE);
Object.assign(EN.promises, PROMISES_EN);

// app.js's helpers, given once by init(): the current strings and language, and the helpers that read the app's state.
let app;
export function init(helpers) { app = helpers; }

const partyList = (ids) => (ids ?? []).map(app.name).join(', ');
const evLink = (url, text) => `<a href="${esc(url)}" rel="noopener" target="_blank">${app.bidi(text)}</a>`;

// One piece of evidence. Seat figures (the minority test, the dependence test) come after the results source line.
function promiseEvidence(e, d) {
  const S = app.S();
  const T = S.promises;
  const { bidi, fmtDate } = app;
  if (e.type === 'clause') {
    const c = d.clauses[e.id];
    return `<div class="ev ev-clause"><blockquote><p class="q-text">״${esc(c.text)}״</p></blockquote>
      <p class="source small">${bidi(T.clauseRef(d.agreements[c.agreement].title, c.section, c.page))} · ${evLink(c.url, T.pdf)}</p></div>`;
  }
  if (e.type === 'act') {
    const a = d.acts[e.id];
    return `<div class="ev ev-act"><p>${esc(T.actOn(fmtDate(a.date)))} ${bidi(a.he)}</p>
      <ul class="ev-sources">${a.sources.map((s) => `<li class="source small">${evLink(s.url, s.label)}</li>`).join('')}</ul></div>`;
  }
  if (e.type === 'government') {
    const g = d.government;
    const v = g.vote;
    return `<div class="ev ev-gov"><p>${bidi(T.gov(g.number, fmtDate(g.swornIn), partyList(g.members), partyList(g.supporters), partyList(g.abstainers)))}</p>
      <p class="seat-fig">${keepWhole(S.gov.actual(fmtDate(v.date), v.for, v.against, v.abstained, v.absent))}</p>
      <p class="source small">${app.govSources(g.sources)}</p></div>`;
  }
  if (e.type === 'vote') return `<div class="ev ev-vote"><p>${bidi(e.he)}</p><p class="source small">${evLink(e.url, S.gov.protocol)}</p></div>`;
  return '';
}

function promiseItem(it, pid, d) {
  const { isResults, bidi, fmtDate, name } = app;
  if (!isResults()) return '';
  const S = app.S();
  const T = S.promises;
  const q = { quote: it.quote, quoteTranslation: it.quoteTranslation, quoteTranslatedBy: it.quoteTranslatedBy,
    quoteBy: it.speaker === app.party(pid)?.name ? null : it.speaker, quoteChannel: null, sourceUrl: it.sourceUrl, sourceType: null, sourceDate: it.date };
  const extra = [it.decided ? T.decided(fmtDate(it.decided)) : '', it.kindDecided ?? ''].filter(Boolean).map((x) => ` <span class="muted">${bidi(x)}</span>`).join('');
  const reason = `<span class="promise-reason">${bidi(app.fillTokens(it.reason))}</span>${extra}`;
  const blocks = [
    ...(it.minority || it.dependence ? [app.seatSourceLine()] : []),
    ...(it.minority ? [`<p class="seat-fig">${keepWhole(T.minority(it.minority.membersSeats))}</p>`] : []),
    ...(it.dependence ?? []).map((x) => `<p class="seat-fig">${keepWhole(T.dependence(name(x.party), x.computed.for, x.computed.against, x.computed.needed, x.recorded.for, x.recorded.against, x.recorded.needed))}</p>`),
    ...(it.dueDate ? [`<p>${esc(T.due(fmtDate(it.dueDate)))}</p>`] : []),
    ...it.evidence.map((e) => promiseEvidence(e, d)),
    ...(it.conflict ? [`<div class="ev ev-conflict"><p>${bidi(it.conflict.he)}</p><p class="muted small">${esc(T.conflictSources)}</p>
      <ul class="ev-sources">${it.conflict.sources.map((s) => `<li class="source small">${evLink(s.url, s.outlet)}</li>`).join('')}</ul></div>`] : []),
  ];
  return `<li class="promise" data-id="${esc(it.id)}" data-kind="${esc(it.kind)}" data-date="${esc(it.date)}">
    <blockquote>${app.quoteHtml(q)}<p class="q-by">${bidi(quoteAttribution(q, name(pid), S))}</p></blockquote>
    <p class="source"><a href="${esc(it.sourceUrl)}" rel="noopener" target="_blank">${esc(T.source)}</a></p>
    ${it.status ? `<p class="promise-status"><span class="tag tag-status">${esc(T.status[C.PROMISE_STATUSES.indexOf(it.status)])}</span></p>`
      : `<p class="promise-none"><span class="tag tag-none">${esc(T.noLabel)}</span> ${reason}</p>`}
    ${blocks.length ? `<details class="promise-ev"><summary>${esc(T.evidence)}</summary>
      <div class="promise-ev-body">${it.status ? `<p>${reason}</p>` : ''}${blocks.join('')}</div></details>` : ''}
  </li>`;
}

// The party sheet's section, from promises.json (d): the asOf line, the asymmetry sentence, the items by kind in the one
// mechanical order (C.promisesFor), the MK notes and the post-election statements. No counts.
export function sectionHtml(pid, d) {
  const { bidi, fmtDate, name } = app;
  const T = app.S().promises;
  const groups = C.promisesFor(d, pid);
  const head = `<h3 id="promises-h">${esc(T.title)}</h3>`;
  if (!groups.length) return `<section class="promises" aria-labelledby="promises-h">${head}<p class="promises-empty">${esc(T.none(name(pid)))}</p></section>`;
  const mk = d.mkNotes[pid] ?? [];
  const related = d.relatedStatements[pid] ?? [];
  return `<section class="promises" aria-labelledby="promises-h">${head}
    <p class="muted small promises-asof">${esc(T.asOf)}<time datetime="${esc(d.asOf)}">${esc(fmtDate(d.asOf))}</time> · <a href="#promises-rule" data-act="close-sheet">${esc(T.howLink)}</a></p>
    <p class="note note-soft promises-asym">${esc(T.asymmetry)}</p>
    ${groups.map((g) => `<h4 class="promise-kind">${esc(T.kinds[g.kind])}</h4>
    <ol class="promise-list">${g.items.map((it) => promiseItem(it, pid, d)).join('')}</ol>`).join('')}
    ${mk.length ? `<h4>${esc(T.mkTitle)}</h4>
    <ul class="promise-mk">${mk.map((n) => `<li><strong>${esc(n.mk)}:</strong> ${bidi(n.he)} <span class="source small">${evLink(n.url, T.source)}</span></li>`).join('')}</ul>
    <p class="muted small">${esc(T.mkNote)}</p>` : ''}
    ${related.length ? `<h4>${esc(T.relatedTitle)}</h4>${related.map((s) => `<div class="promise-related">
      <blockquote>${s.exchange.map((x) => `<p class="q-text"><strong>${esc(x.speaker)}:</strong> ״${esc(x.text)}״</p>`).join('')}
      <p class="q-by">${bidi(`${s.channel}, ${fmtDate(s.date)}, ${s.time}`)}</p></blockquote>
      <p class="source small">${evLink(s.url, T.source)}</p><p class="muted small">${bidi(s.note)}</p></div>`).join('')}` : ''}
  </section>`;
}

// The method page's group body (results mode): the asymmetry sentence, what is collected and shown, the labels and rules.
export function methodHtml() {
  const { bidi } = app;
  const T = app.S().promises;
  const M = T.method;
  const para = (/** @type {string[]} */ [b, t]) => `<p><strong>${esc(b)}</strong> ${bidi(t)}</p>`;
  return `<p class="note note-soft">${esc(T.asymmetry)}</p>
    ${para(M.collected)}${para(M.shown)}${para(M.basis)}
    <section id="promises-rule" class="anchor" tabindex="-1">
      <p><strong>${esc(M.labelsTitle)}</strong></p>
      <ul class="promise-labels">${M.labels.map(([l, t]) => `<li><span class="tag tag-status">${esc(l)}</span> ${esc(t)}</li>`).join('')}</ul>
      <p><strong>${esc(M.rulesTitle)}</strong></p>
      <ul>${M.rules.map(([l, t]) => `<li><strong>${esc(l)}:</strong> ${bidi(t)}</li>`).join('')}</ul>
    </section>
    ${para(M.mk)}`;
}

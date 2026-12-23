// @ts-nocheck: UI text, not type-checked (#20). Its shape is checked by test/strings.test.mjs.
// All user-visible UI strings. Functions take the dynamic parts.
// Count + noun with the singular spelled out: plural(1, 'נושא אחד', 'נושאים') → "נושא אחד"; plural(3, …) → "3 נושאים".
export const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
const topicsN = (n) => plural(n, 'נושא אחד', 'נושאים');
const inTopics = (n) => (n === 1 ? 'בנושא אחד' : `ב-${n} נושאים`);
// Head-on clashes with the parties outside the coalition: the snapshot's outside block and the share text.
const clashesN = (n) => (n === 0 ? 'אין סתירות חזיתיות' : n === 1 ? 'סתירה חזיתית אחת' : `${n} סתירות חזיתיות`);

// The method page's "not computed" item (#57: #not-computed links to it).
const NOT_COMPUTED = 'לא מחושבים: מעבר של חברי כנסת בודדים בין עמדות, היעדרויות, והצבעה של חברי כנסת שלא לפי עמדת הסיעה.';

export const S = {
  lang: 'he',
  dir: 'rtl',
  // Collation for the alphabetical lists (presets, scenarios).
  locale: 'he',
  // 2026-10-30 -> 30.10.2026, 2026-11-04 -> 4.11.2026: no leading zeros, like the hand-written dates (#42)
  fmtDate: (iso) => (iso ? iso.split('-').reverse().map((x) => String(Number(x))).join('.') : ''),
  appName: 'מי עם מי',
  pageTitle: 'מי עם מי · בנו קואליציה וגלו איפה המפלגות מסכימות ואיפה הן מתנגשות',
  updated: (d) => `עודכן ${d}`,
  skip: 'דלגו לתוצאות',
  loadError: 'שגיאה בטעינת הנתונים. נסו לרענן את הדף.',
  // The language switch shows both names, each in its own language; the current one is plain text.
  langSwitch: { label: 'שפה', other: 'en' },
  langNames: { he: 'עברית', en: 'English' },
  // Shown only on a translation (the Hebrew is the original).
  translatedNote: '',
  // A person or channel named in the data, in the reader's language (the data is in Hebrew).
  nameOf: (n) => n,

  nav: {
    method: 'איך זה עובד',
    // The header link on phones (≤400px), where the full label doesn't fit next to the language switch.
    methodShort: 'איך זה עובד',
    back: '← עריכה',
    toResults: 'לתוצאות ←',
    backFromMethod: '← חזרה',
    partyCount: (n) => `${plural(n, 'מפלגה אחת', 'מפלגות')} ${n === 1 ? 'נבחרה' : 'נבחרו'}`,
  },
  buildIntro: (n) => `איפה המפלגות מסכימות ואיפה הן מתנגשות, ${inTopics(n)}, עם מקור לכל עמדה.`,
  // The build view's task cards (#26), in a fixed order. Each line says what the tool shows, never what it concludes.
  home: {
    title: 'מה אפשר לעשות כאן',
    build: 'בנו קואליציה',
    buildLine: (n) => `בחרו מפלגות ותפקיד לכל אחת, וראו איפה הן מסכימות ואיפה הן מתנגשות ${inTopics(n)}.`,
    closest: 'מצאו קואליציות למפלגה',
    // The first two keys of the #22 order, exactly; the rest is on the method page (closestRule).
    closestLine: 'בחרו מפלגה וראו קואליציות של רוב שכוללות אותה. ראשונות: אלה שבהן נחצים פחות מהקווים האדומים שלה, ואם יש שוויון, אלה עם פחות נושאים בסתירה חזיתית איתה.',
    pair: 'השוו שתי מפלגות',
    pairLine: (n) => `העמדות המוצהרות של שתי מפלגות זו לצד זו ${inTopics(n)}, עם מקור לכל עמדה.`,
  },
  sourceMix: (n, p, s, r) => `${n} עמדות מתועדות: ${p} לפי מצע, ${s} לפי הצהרות, ${r} לפי רקורד.`,
  // Hours: CEC FAQ (gov.il): most stations 07:00–22:00; small localities, hospitals, prisons and care homes 08:00–20:00.
  voterInfo: 'יום הבחירות: יום שלישי, 27.10 · רוב הקלפיות פתוחות 7:00–22:00 ·',
  voterInfoLink: 'איפה אני מצביע?',
  // Interior Ministry polling-station lookup (gov.il blocks bots; verified by hand on 26.10.2026, see decisions.md).
  voterInfoUrl: 'https://www.gov.il/apps/moin/bocharim/',
  buildPurpose: 'העמדות לקוחות ממצעים, מהצהרות רשמיות ומהצעות חוק שהמפלגות יזמו או קידמו. זו לא המלצת הצבעה.',

  how: {
    title: 'איך זה עובד',
    lines: [
      'בחרו מפלגות, או התחילו מתרחיש מוכן ושנו אותו.',
      'לכל מפלגה מיקום ב-8 נושאים, לפי המצע, הצהרות רשמיות ורקורד בפועל (הצעות חוק שהמפלגה יזמה או קידמה), עם מקור.',
      'הצבע מראה את המרחק בין העמדות, לא מה נכון.',
    ],
    tapHint: 'לחצו על כל תא או נושא כדי לראות את המקור ולמה הצבע הזה',
  },

  // The government in office (#57, results mode): shown whenever the roles match it exactly. Dates come formatted.
  gov: {
    title: (n, date) => `ממשלת ישראל ה-${n}, הושבעה ב-${date}`,
    own: 'בנו קואליציה משלכם',
    startFrom: (date) => `התחילו מהממשלה שהושבעה ב-${date}`,
    computed: (f, a, n) => `לפי המנדטים של הרשימות כפי שנבחרו: ${f} בעד, ${a} נגד, ${n} נמנעים.`,
    actual: (date, f, a, n, x) => `בהצבעת האמון בכנסת, ${date}: ${f} בעד, ${a} נגד, ${n} נמנעו, ${x === 1 ? '1 לא נכח' : `${x} לא נכחו`}.`,
    notModeled: 'האתר סופר רשימות, לא חברי כנסת בודדים',
    // The method page's "not computed" item (results mode), with its source after it.
    defectors: (date) => `בהצבעה על כינון הממשלה ב-${date} חמישה חברי כנסת הצביעו נגד עמדת סיעתם`,
    protocol: 'פרוטוקול הכנסת',
    // The vote line and verdict when the roles are the government's (results mode): the count by seats is labelled as
    // such, and the verdict is the recorded vote, a fact with its source, not "would win".
    bySeats: 'לפי המנדטים:',
    won: (date, f, a, n) => `הממשלה זכתה באמון ב-${date}: ${f} בעד, ${a} נגד, ${n} נמנעו`,
  },

  presets: {
    title: 'תרחישים מוכנים',
    'opposition-arab': 'אופוזיציה + תמיכה ערבית מבחוץ',
    unity: 'אחדות',
    opposition: 'גוש האופוזיציה',
    coalition: 'גוש הקואליציה',
    blocNote: 'חלוקת הגושים לפי בקלפי וחדשות 12.',
    // Results mode: media scenarios, named by composition only.
    scenariosTitle: (d) => `תרחישים שעלו בתקשורת · נכון ל-${d}`,
    scenariosNote: 'לחיצה על תרחיש ממלאת את הבחירה, ואפשר לשנות אותה. מפלגה שלא מופיעה בו נחשבת מתנגדת.',
    // The collapsed disclosure in the builder section (#26).
    scenariosStart: (n, d) => `או התחילו מתרחיש שעלה בתקשורת (${n}) · נכון ל-${d}`,
    presetsStart: 'או התחילו מתרחיש מוכן',
    scenarioLabel: (members, supporters, abstainers) => [
      members.join(' + '),
      supporters.length ? `${supporters.length === 1 ? 'תומכת' : 'תומכות'}: ${supporters.join(', ')}` : '',
      abstainers.length ? `${abstainers.length === 1 ? 'נמנעת' : 'נמנעות'}: ${abstainers.join(', ')}` : '',
    ].filter(Boolean).join(' · '),
    // Source line: "מקור: <outlet>, <d.m>" or "מקורות: <a> · <b>"; a person's statement reads "<person> ב<outlet>".
    sourcesLabel: (n) => (n === 1 ? 'מקור:' : 'מקורות:'),
    // A hyphen before an outlet in Latin letters: "אביגדור ליברמן ב-ynet".
    personIn: (person, outlet = '') => `${person} ב${/^[^\u0590-\u05FF]/.test(outlet) ? '-' : ''}`,
    // A source that carries a party's own reply to the scenario (#34), prefixed with the party's name:
    // "הכחשת ש״ס: mako, 7.11", "דחיית ישראל ביתנו: ynet, 6.11", "תגובת יהדות התורה: ynet, 6.11".
    replyBy: {
      denial: (party) => `הכחשת ${party}: `,
      refusal: (party) => `דחיית ${party}: `,
      response: (party) => `תגובת ${party}: `,
    },
    // 2026-10-31 -> 31.10
    shortDate: (iso) => iso.split('-').slice(1).reverse().map(Number).join('.'),
  },

  builder: {
    empty: 'עדיין לא נבחרו מפלגות',
    add: 'הוסיפו שותפה',
    clear: 'נקו הכול',
    base: 'בסיס',
    remove: (n) => `הסירו את ${n}`,
    outside: 'מבחוץ',
    borderline: 'על הסף',
    seatsChip: (n) => `${n} מנ׳`,
    title: 'בנו קואליציה',
    pick: 'בחרו מפלגות',
    hint: 'לכל מפלגה שבחרתם יש תפקיד: בקואליציה (יושבת בממשלה), תומכת (תומכת בממשלה מבחוץ) או נמנעת (בהצבעת האמון). מפלגה שלא נבחרה נחשבת מתנגדת. ההתנגשויות נבדקות בין חברות הקואליציה, והפערים של תומכות ונמנעות מוצגים בנפרד. בסיס להשוואה בוחרים בתוצאות.',
    roles: { member: 'בקואליציה', supporter: 'תומכת', abstainer: 'נמנעת' },
    roleGroup: (n) => `${n}: תפקיד`,
    roleAnnounce: (n, role) => `${n}: ${role}`,
    impactLabel: (a, c, u) => `ביחס לקואליציה הנוכחית: ${topicsN(a)} בהסכמה או בפער קל, ${c} בסתירה חזיתית, ${u} בלי עמדה מוצהרת`,
    impactHeading: 'ביחס לקואליציה הנוכחית',
    impactAgree: 'הסכמה או פער קל',
    impactClash: 'סתירה חזיתית',
    impactUnknown: 'בלי עמדה',
    coverage: (n) => `עמדות: ${n} מתוך 8`,
    jointListNote: (letters) => `רצו ברשימה משותפת (${letters})`,
    linkedNote: (a, b) => `${a} ו${b} רצו ברשימה משותפת והודיעו שיתפצלו וינהלו משא ומתן בנפרד.`,
  },

  seats: {
    missing: (n) => `חסרים ${n} ל-61`,
    total: (n) => `(סה״כ כ-${n})`,
    borderlineNote: (n) => `כולל ${n} של מפלגה על הסף, ייתכן 0`,
    unityMissing: (n) => `חסרים לכם ${n} מנדטים ל-61`,
    boxTitle: 'מנדטים',
    empty: 'בחרו מפלגות כדי לראות כמה מנדטים יש להן ביחד.',
    // exact=true in results mode (official seats), else poll averages shown as "≈".
    num: (n, exact) => `${exact ? '' : '≈'}${n}`,
    vote: (f, a, z) => `בעד ${f} · נגד ${a} · נמנעות ${z}`,
    approved: 'הממשלה הייתה זוכה באמון (בעד > נגד)',
    rejected: 'הממשלה לא הייתה זוכה באמון',
    // Seats against the 61 majority (C.majorityMargin): the compact line, the members-alone line and the seats card's rows.
    // exact=true in results mode: a singular in words; polls averages keep their "≈".
    margin: ({ kind, n }, exact) => {
      if (kind === 'exact') return 'בדיוק רוב';
      const one = exact && n === 1;
      return kind === 'over' ? `${one ? 'מנדט אחד' : `${exact ? '' : '≈'}${n}`} מעל הרוב` : (one ? 'חסר מנדט אחד לרוב' : `חסרים ${exact ? '' : '≈'}${n} לרוב`);
    },
    // The compact line under the coalition header with members only: "67 מנדטים · 6 מעל הרוב" (segments, kept whole).
    compact: (seats, margin) => [`${seats} מנדטים`, margin],
    membersLine: (n, margin) => `חברות הקואליציה לבדן: ${n} · ${margin}`,
    meterLabel: (n) => `חברות הקואליציה: ${n} מתוך 61`,
    // The seats card (#H1): who the majority depends on (C.dependence, the #13 rule), after the friction card.
    card: {
      title: 'מנדטים והצבעת אמון',
      // How many members are needed (k of n); with roles, also the parties outside the coalition.
      members: (k, n) => {
        // Each party is checked on its own: "2 of 5" never means those 2 suffice, so each line says what happens without one.
        if (k === 0) return 'אף חברה אינה הכרחית: הרוב נשאר גם בלי כל אחת מהן';
        if (n === 1) return 'החברה היחידה בקואליציה הכרחית: בלעדיה אין רוב';
        if (k === n) return `${n === 2 ? 'שתי החברות' : `כל ${n} החברות`} הכרחיות: בלי כל אחת מהן אין רוב`;
        return k === 1 ? `חברה אחת מתוך ${n} הכרחית: בלעדיה אין רוב` : `${k} מתוך ${n} החברות הכרחיות: בלי כל אחת מהן אין רוב`;
      },
      outside: (k, n) => {
        if (k === 0) return 'מחוץ לקואליציה: אף מפלגה אינה הכרחית, הרוב נשאר גם בלי כל אחת מהן';
        if (n === 1) return 'מחוץ לקואליציה: המפלגה היחידה הכרחית, בלעדיה אין רוב';
        if (k === n) return `מחוץ לקואליציה: ${n === 2 ? 'שתי המפלגות' : `כל ${n} המפלגות`} הכרחיות, בלי כל אחת מהן אין רוב`;
        return k === 1 ? `מחוץ לקואליציה: מפלגה אחת מתוך ${n} הכרחית, בלעדיה אין רוב` : `מחוץ לקואליציה: ${k} מתוך ${n} המפלגות הכרחיות, בלי כל אחת מהן אין רוב`;
      },
      noMajority: 'לקואליציה הזו אין רוב, ולכן אין פירוט לכל מפלגה',
      details: 'פירוט לכל מפלגה',
      rolesIntro: 'בעד מול נגד, כשהמפלגה מצביעה נגד. נמנעת נבדקת כאילו הצביעה נגד.',
      // Members only: the members' seats without the party; a tie spelled out. Numbers come formatted.
      memberRow: (name, seats, margin, tie) => `בלי ${name}: ${seats} מנדטים (${margin}${tie ? `, תיקו ${tie} מול ${tie}` : ''})`,
      // With roles: for vs against without it (an abstainer as voting against), the outcome, and the members' seats
      // when they lose their 61.
      roleRow: (name, role, f, a, outcome, members) => `${role === 'abstainer' ? `אם ${name} תצביע נגד` : `בלי ${name}${role === 'supporter' ? ' (תומכת מבחוץ)' : ''}`}: ${f} מול ${a} · ${outcome}${members ? ` · חברות הקואליציה לבדן ${members}` : ''}`,
      outcome: { yes: 'יש רוב', no: 'אין רוב', tie: 'תיקו, אין רוב' },
      membersAlone: (n, margin) => `${n} (${margin})`,
    },
    short: (n) => `חסרים ${n}`,
    // Required wording when earlier polls are republished during the restricted period (gov.il elections guide, section 16ה(ח)).
    pollLegal: (d) => `ממוצע סקרים שפורסמו עד ${d}. הסקרים אינם עדכניים, ואין ללמוד מהם על דפוסי הצבעה או עמדות הציבור כיום.`,
    sourceInfo: 'מקור',
    infoTitle: 'מקור מספרי המנדטים',
    infoBody: 'מספרי המנדטים הם ממוצע חמשת הסקרים האחרונים של כל מפלגה, כפי שמופיע בבקלפי, ומוצגים רק כדי להראות סדר גודל. זו אינה תחזית.',
    infoSource: 'בקלפי: סקרים וממוצעים',
    infoGuidance: 'הנחיית הבחירות (gov.il) על פרסום חוזר של סקרים',
  },

  // A-priori voting power on the method page (#17, results mode only). The label is the only wording about what it means.
  power: {
    title: 'כוח הצבעה מתמטי',
    label: 'כוח מתמטי לפי המנדטים בלבד, בלי להתחשב בעמדות, בקווים אדומים ובשאלה מי באמת תשב עם מי.',
    how: 'החישוב מדויק, על כל הצירופים של הסיעות בכנסת, עם רוב של 61 מתוך 120.',
    example: 'דוגמה: שלוש סיעות עם 50, 40 ו-30 מנדטים, ורוב של 61. כל שתיים יחד הן רוב ואף אחת לבדה לא, ולכן לכל אחת שליש מהכוח, למרות הגדלים השונים.',
    banzhaf: 'מדד Banzhaf הוא החלק של הסיעה מכל המקרים שבהם יציאה של סיעה אחת מקואליציה של 61 ומעלה מורידה אותה מתחת ל-61',
    banzhafRef: 'Dubey ו-Shapley, 1979',
    shapley: 'מדד Shapley-Shubik מצרף את הסיעות אחת אחרי השנייה בכל הסדרים האפשריים, והוא החלק של הסדרים שבהם דווקא הסיעה הזאת מביאה את הקואליציה ל-61',
    shapleyRef: 'Shapley ו-Shubik, 1954',
    cols: ['סיעה', 'מנדטים', 'Banzhaf', 'Shapley-Shubik'],
    pct: (x) => `${(x * 100).toFixed(1)}%`,
    rounding: 'האחוזים מעוגלים לספרה אחת אחרי הנקודה, ולכן סכום של עמודה יכול לצאת מעט שונה מ-100%.',
  },

  // Results mode (meta.mode = 'results').
  elected: {
    positionsAsOf: 'העמדות: לפי ערב הבחירות (27.10)',
    sourceLink: 'התוצאות באתר ועדת הבחירות',
    // The short source after a seat figure: "(מקור: ועדת הבחירות)", the link on the name.
    srcLabel: 'מקור',
    srcName: 'ועדת הבחירות',
    belowTitle: 'לא עברו את אחוז החסימה',
    belowHint: 'אפשר לראות את העמדות שלהן, אבל לא לבחור אותן לקואליציה.',
    belowPct: (pct) => `${pct}% מהקולות`,
    // Read after the row's own text (#44, #63): the name starts with what is shown.
    viewPositions: 'צפייה בעמדות',
    // Segments: each one stays whole on screen, and lines break only between them (joined by " · ").
    // The party sheet (#H3): the main line's seats (or the threshold), and the muted line's vote share and votes.
    partySeats: (seats, joint) => `${seats} מנדטים${joint ? ' (חלק מהרשימה המשותפת)' : ''}`,
    partyBelow: 'לא עברה את אחוז החסימה',
    partyVotes: (pct, votes, joint) => [`${pct}% מהקולות`, `${votes} קולות${joint ? ' לרשימה' : ''}`],
    partyBelowVotes: (pct, threshold) => [`${pct}% מהקולות (הסף ${threshold}%)`],
    resultsTitle: 'תוצאות הבחירות',
    vsTitle: (d) => `ממוצע סקרים (${d.slice(0, 5)}) מול תוצאות`,
    vsSplitNote: '* ממוצע הרשימה המשותפת (כ-7), בחלוקה שלנו לפי מיקומי זהות ברשימה.',
    vsCols: (d) => ['מפלגה', `ממוצע סקרים שפורסמו עד ${d}`, 'מנדטים בתוצאות'],
    resultsText: 'מספרי המנדטים הם התוצאות שפרסמה ועדת הבחירות המרכזית, כפי שפורסמו. הם לא מחושבים מחדש מאחוזי ההצבעה, כי הסכמי עודפים משנים את החלוקה.',
  },

  // The factions' recommendations to the President (#4, results mode), from the President's office's releases.
  recs: {
    date: (iso) => iso.split('-').reverse().map(Number).join('.'),
    // "4–5.11.2026" within one month, else both dates in full.
    range: (from, to) => (from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${S.recs.date(to)}` : `${S.recs.date(from)}–${S.recs.date(to)}`),
    open: (range) => `המלצות הסיעות לנשיא (${range})`,
    title: 'המלצות הסיעות לנשיא',
    source: 'מקור:',
    office: 'לשכת נשיא המדינה',
    // By the release's kind: the announcement that he will task someone (7.11), or the tasking itself.
    mandate: {
      announced: (date, person) => `ב-${date} הודיע הנשיא כי יטיל על ${person} את מלאכת הרכבת הממשלה.`,
      tasked: (date, person) => `ב-${date} הטיל הנשיא על ${person} את מלאכת הרכבת הממשלה.`,
    },
    tallyBy: (date) => `לשכת נשיא המדינה, ${date}`,
    cols: ['סיעה', 'המלצה', 'הודעת הלשכה'],
    none: 'לא המליצה על אף מועמד',
    rowSource: (party, date) => `הודעת לשכת הנשיא על ${party}, ${date}`,
    // The party sheet's main line (#H3): what the faction recommended, and the short source after it.
    partyLine: (date, person) => `${person ? `המליצה על ${person}` : 'לא המליצה על אף מועמד'}, ${date}`,
    partySource: 'לשכת הנשיא',
  },

  levels: {
    AGREE: { label: 'מסכימות', icon: '✓' },
    MINOR: { label: 'פער קל', icon: '≈' },
    MAJOR: { label: 'פער מהותי', icon: '≠' },
    CLASH: { label: 'סתירה חזיתית', icon: '✕' },
    NONE: { label: 'אין עמדה מוצהרת', icon: '–' },
    NODATA: { label: 'אין מספיק עמדות', icon: '–' },
  },
  redLine: 'קו אדום',
  // Read after the visible "קו אדום" in a row's accessible name (#72): whose red line it is.
  redLineOwner: (names) => ` של ${names.join(' ו')}`,
  componentsDisagree: 'חלוקים בתוך הרשימה',
  componentsIcon: '◐',
  componentsNote: (names) => `רשימה משותפת של ${names}. כשהמרכיבים חלוקים בנושא, התא מסומן ◐ והתקציר מפרט את עמדת כל אחד.`,
  // Hebrew "to X" prefix: ל + name, dropping a leading ה (הליכוד → לליכוד).
  toParty: (name) => (name.startsWith('ה') ? `ל${name.slice(1)}` : `ל${name}`),

  results: {
    summaryTitle: 'תמונת מצב',
    // The snapshot title with 2+ members: everything up to the outside block is between the members only.
    summaryTitleScoped: (n) => `תמונת מצב בין ${n === 2 ? 'שתי' : n} חברות הקואליציה`,
    // Before the counts, only when there are parties outside the coalition.
    breakdownLabel: 'נושאים בין חברות הקואליציה:',
    addPartner: 'הוסיפו שותפה כדי לראות התנגשויות',
    crisesTitle: (n) => n === 1 ? 'המשבר שמחכה לקואליציה הזו' : `${n} המשברים שמחכים לקואליציה הזו`,
    gapsTitle: 'הנושאים עם הפערים הגדולים ביותר',
    // The gap tag (#H2): "4 זוגות בסתירה חזיתית", "זוג אחד בפער מהותי" (the level's own name, after the count).
    pairsTag: (level, n) => `${plural(n, 'זוג אחד', 'זוגות')} ${S.results.levelIn[level]}`,
    expand: 'הצגת כל זוגות המפלגות בנושא',
    collapse: 'הסתרת זוגות המפלגות',
    pairsInTopic: (n, levelIn) => `${plural(n, 'זוג מפלגות אחד', 'זוגות מפלגות')} ${levelIn}`,
    levelIn: { CLASH: 'בסתירה חזיתית', MAJOR: 'בפער מהותי', MINOR: 'בפער קל', AGREE: 'בהסכמה' },
    noCrises: 'אין פערים מהותיים בין השותפות',
    morePairs: (n) => `ועוד ${plural(n, 'זוג מפלגות אחד', 'זוגות מפלגות')}`,
    glueTitle: 'מה מאחד אותה',
    noGlue: 'אין נושא שכל השותפות מסכימות עליו',
    noAgree: 'אין נושא שכל השותפות מסכימות עליו',
    minorOnly: (names) => `פער קל בלבד: ${names}`,
    // The results header: one line when every party is a member, two labelled groups otherwise.
    coalitionLabel: 'הקואליציה שנבדקת',
    // The base party in the header (#H2), only with b=: what the star means, next to it.
    baseTag: (name) => `★ ${name} (הבסיס במפה)`,
    membersLabel: (n) => `בקואליציה (${n})`,
    outsideLabel: 'מחוץ לקואליציה',
    outsideParty: (name, role) => `${name} · ${role}`,
    noMembers: 'סמנו לפחות מפלגה אחת כ״בקואליציה״ כדי לראות התנגשויות.',
    peripheryTitle: 'איפה התומכות והנמנעות רחוקות מהקואליציה',
    peripheryIntro: 'לכל תומכת ונמנעת: הנושאים שבהם יש לה פער מהותי או סתירה חזיתית מול חברה בקואליציה, והחברה הרחוקה ממנה ביותר. הפערים האלה לא נספרים בתמונת המצב שלמעלה.',
    peripheryNone: 'אין נושא עם פער מהותי או סתירה חזיתית מול חברות הקואליציה.',
    // The jump row under the results header (#71): each button is its card's title, shortened.
    jump: { label: 'קפיצה לחלקים בעמוד', completions: 'מה חסר לרוב', periphery: 'התומכות והנמנעות', matrix: 'מפת העמדות' },
    roleName: { supporter: 'תומכת מבחוץ', abstainer: 'נמנעת' },
    versus: (n) => `מול ${n}`,
    // Red lines crossed among the members (#14): one line in the snapshot, also shown when there are none.
    redLinesCrossed: (n, list) => `${n === 1 ? 'קו אדום אחד נחצה' : `${n} קווים אדומים נחצו`} בין חברות הקואליציה: ${list}`,
    noRedLinesCrossed: 'אין קו אדום שנחצה בין חברות הקואליציה',
    // The snapshot's outside block: its heading, and the link to the supporters/abstainers card.
    outsideHeading: 'מול המפלגות מחוץ לקואליציה',
    peripheryLink: (n) => `↓ ${clashesN(n)} עם חברות הקואליציה`,
    glueCoverage: (k, n) => `(${k} מתוך ${n} שותפות הביעו עמדה)`,
    frictionTitle: 'השותפה שמייצרת הכי הרבה חיכוך',
    frictionTie: 'השותפות שמייצרות הכי הרבה חיכוך',
    whatIfRemove: 'מה אם נוריד אותה?',
    // delta: { kind: 'clash' | 'major', before, after } or null when nothing changes.
    // Positions only (#H1): the seats without a party are in the seats card.
    withoutPreview: (delta) => {
      if (!delta) return '';
      const what = delta.kind === 'clash' ? 'בסתירה חזיתית' : 'בפער מהותי';
      return `בלעדיה: ${delta.after === 0 ? `אין נושא ${what} במקום ${delta.before}` : `${topicsN(delta.after)} ${what} במקום ${delta.before}`}`;
    },
    // The inline undo line at the top of the results view (#29): what changed, "החזירו את הקודמת", and a close button.
    undoReplaced: 'הקואליציה הוחלפה',
    undoAdded: (names) => (names.length === 1 ? `נוספה: ${names[0]}` : `נוספו: ${names.join(', ')}`),
    undoRemoved: (n) => `הוסרה: ${n}`,
    undo: 'החזירו את הקודמת',
    undoClose: 'סגרו את ההודעה',
    // Announced after undo; outside parties mirror the header's groups ("C (תומכת מבחוץ)").
    restored: (members, outside) => {
      const out = outside.length ? `מחוץ לקואליציה: ${outside.join(', ')}` : '';
      if (!members.length) return `הקואליציה הקודמת שוחזרה · ${out}`;
      return `הקואליציה הקודמת שוחזרה: ${members.join(' + ')}${out ? ` · ${out}` : ''}`;
    },
    // [text, css class, always shown]; zero counts are hidden except head-on clashes and no data.
    breakdown: (a, mi, m, c, w) => [
      [`${topicsN(a)} בהסכמה`, 'bd-ok', false],
      [`${mi} בפער קל`, 'bd-minor', false],
      [`${m} בפער מהותי`, 'bd-major', false],
      [`${c} בסתירה חזיתית`, 'bd-clash', true],
      [`${w} בלי נתונים`, 'bd-none', true],
    ],
    resultsEmpty: 'עדיין לא בחרתם מפלגות.',
    resultsEmptyLink: 'לבחירת מפלגות',
    noData: 'אין מספיק עמדות מוצהרות כדי להשוות בין חברות הקואליציה',
    coverageLine: (toName, n) => `* ${toName} אין עמדה מוצהרת ב-${n} מתוך 8 הנושאים.`,
    coverageTail: 'נושאים בלי עמדה לא נספרים, ולכן ייתכן שהקואליציה נראית הרמונית יותר משהיא באמת.',
    // The results view's h1 (#11), for screen readers: the view's own visible headings are the cards'.
    viewTitle: 'ניתוח הקואליציה',
    live: (name, n) => `${name}: ${topicsN(n)} בסתירה חזיתית בקואליציה`,
    // After a party is toggled off or removed (#7): it is no longer in, so the count is the coalition without it.
    liveRemoved: (name, n) => `${name} הוסרה. ${topicsN(n)} בסתירה חזיתית בקואליציה`,
  },

  completions: {
    title: 'מה חסר לרוב של 61 חברות קואליציה?',
    note: 'תומכות ונמנעות לא נספרות כאן. הן משפיעות רק על הצבעת האמון.',
    intro: (have) => `לחברות הקואליציה יש ${have} מנדטים. אלה הצירופים הקטנים ביותר של מפלגות נוספות שמביאים אותן ל-61: אם מורידים מצירוף מפלגה אחת, הוא כבר לא מגיע. הסדר: קודם צירופים עם הכי מעט מפלגות, ואז לפי מספר המנדטים שנוספים. זו לא המלצה. לחיצה מוסיפה את המפלגות לקואליציה.`,
    currentRedLines: (n, list) => `הקואליציה הנוכחית כבר חוצה ${n === 1 ? 'קו אדום אחד' : `${n} קווים אדומים`}: ${list}`,
    seats: (added, total) => `+${added} מנדטים (סה״כ ${total})`,
    // Head-on clash topics in the resulting coalition, and how many of them the addition creates.
    clashes: (n, fresh) => (n === 0 ? 'אין נושא בסתירה חזיתית'
      : `${topicsN(n)} בסתירה חזיתית (${fresh === 0 ? 'אין חדשים' : fresh === 1 ? 'אחד חדש' : `${fresh} חדשים`})`),
    newRedLines: (n, list) => `${n === 1 ? 'קו אדום נוסף' : `${n} קווים אדומים נוספים`}: ${list}`,
    noNewRedLines: 'אין קווים אדומים נוספים',
    nowRole: { supporter: '(כיום תומכת)', abstainer: '(כיום נמנעת)' },
    verb: 'הוספת',
    showAll: (n) => `הציגו את כל ${n}`,
    showFewer: 'הציגו פחות',
    none: 'אין צירוף של המפלגות הנותרות שמביא את חברות הקואליציה ל-61.',
    applied: (names) => `נוספו לקואליציה: ${names}`,
  },

  // "הקואליציות הקרובות לעמדות של X" (#22, results mode): from the party sheet or the build view. Never "best".
  closest: {
    button: (x) => `הקואליציות הקרובות לעמדות של ${x}`,
    title: (x) => `הקואליציות הקרובות לעמדות של ${x}`,
    back: (x) => `חזרה לכרטיס של ${x}`,
    intro: (x) => `הסדר: קווים אדומים · סתירות עם ${x} · סתירות בקואליציה כולה · הסכמה · מנדטים. זו לא המלצה.`,
    howLink: 'איך זה מחושב?',
    ownCoverage: (toX, n) => `${toX} עמדה מוצהרת ב-${n} מתוך 8 נושאים, ורק הם מושווים.`,
    noRedLines: (toX) => `${toX} אין קו אדום מוצהר.`,
    agree: (n) => `${topicsN(n)} בהסכמה או בפער קל`,
    xClash: (n, x) => `${n} בסתירה חזיתית עם ${x}`,
    wholeClash: (n) => `${n} בסתירה חזיתית בקואליציה כולה`,
    redLines: (n, list) => (n === 0 ? 'אף קו אדום שלה לא נחצה' : `${n === 1 ? 'קו אדום אחד שלה נחצה' : `${n} קווים אדומים שלה נחצים`}: ${list}`),
    seats: (n) => `${n} מנדטים`,
    // Partners without a position on 3+ topics; the first names the scale, the rest give the count only.
    warn: (list) => `מעט עמדות מוצהרות: ${list}`,
    warnItem: (name, missing, first) => (first ? `${name} (אין עמדה ב-${missing} מתוך 8)` : `${name} (${missing})`),
    orList: (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} או ${names.at(-1)}`),
    showPartial: (n, list) => (n === 1 ? `הציגו גם קואליציה אחת שכוללת את ${list}` : `הציגו גם ${n} קואליציות שכוללות את ${list}`),
    hidePartial: (list) => `הסתירו את הקואליציות שכוללות את ${list}`,
    onlyPartial: (list) => `כל הקואליציות האלה כוללות את ${list}`,
    partialNote: 'למפלגות האלה אין עמדה מוצהרת בחלק מהנושאים, ולכן ההשוואה איתן חלקית והמספרים עשויים להיות נמוכים מהמציאות. למשל, קו אדום לא נספר כשאין עמדה בנושא.',
    none: 'אין קואליציה מינימלית של 61 מנדטים שכוללת את המפלגה הזאת.',
    verb: 'בחירת הקואליציה',
    applied: (names) => `נבחרה קואליציה: ${names}`,
    pickerChoose: 'בחרו מפלגה',
  },

  matrix: {
    title: 'מפת העמדות',
    reference: '● נקודת ייחוס',
    relBase: (n) => `הצבע = הפער מול ${n} (הבסיס)`,
    relWorst: 'הצבע = ההתנגשות החמורה ביותר של המפלגה בנושא מול שותפה כלשהי',
    colorBy: 'צבע לפי:',
    colorByAll: 'הכל',
    baseNull: 'לבסיס אין עמדה',
    cellLabel: (party, topic, level, ref) => ref
      ? `${party}, ${topic}: ${level} מול ${ref}`
      : `${party}, ${topic}: ${level}`,
  },

  sheet: {
    siteTranslation: '(תרגום חופשי של האתר)',
    translationBy: (n) => `(תרגום: ${n})`,
    close: 'סגירה',
    source: 'מקור',
    extraSource: 'מקור נוסף',
    // Above the red-line quote (#49): the party's or its leader's own words that make the topic a coalition condition.
    redLineEvidence: 'הקו האדום, בלשונם',
    via: 'דרך בקלפי',
    sourceTypes: { platform: 'מצע', statement: 'הצהרה', record: 'רקורד חקיקתי' },
    // A year alone: an older platform whose exact date is not known.
    date: (d) => (/^\d{4}$/.test(d) ? `משנת ${d}` : `מתאריך ${d}`),
    why: 'למה בצבע הזה?',
    noPosition: 'לא מצאנו עמדה מוצהרת של המפלגה בנושא הזה במקור שעומד בכללים שלנו.',
    officialName: 'שם הרשימה הרשמי',
    archive: 'עותק בארכיון',
    correction: 'מצאתם טעות בעמדה הזו?',
    correctionBody: 'הקישור לעמוד:',
    correctionSubject: (party, topic) => `תיקון: ${party} · ${topic}`,
    refExplain: 'זו מפלגת הבסיס. שאר העמודה נצבעת לפי המרחק ממנה.',
    noneExplain: 'לאחת המפלגות אין עמדה מוצהרת בנושא, ולכן אין השוואה. התא לא נספר בתוצאות.',
    agree: (a, b) => `${a} ו${b} באותה נקודה בסולם.`,
    gapTitle: (a, b, d) => `${a} ↔ ${b}: פער של ${d === 1 ? 'דרגה אחת' : `${d} דרגות`}`,
    // In an expanded pair row there is no matrix cell, so only the first sentence of noneExplain.
    noneExplainPair: 'לאחת המפלגות אין עמדה מוצהרת בנושא, ולכן אין השוואה.',
    redByLine: (party) => `${party} הצהירה שהנושא הוא קו אדום שלה, ולכן פער של 2 דרגות נחשב סתירה חזיתית.`,
    axisTitle: 'הסולם בנושא הזה',
    noPositionLabel: 'אין עמדה מוצהרת',
    partyProfile: 'כל העמדות',
    nobodyHere: 'אין',
    // #15: the coalition members' seats at each label of the topic's scale (members only). Poll seats are approximate.
    membersSeats: (n, exact) => `חברות הקואליציה: ${exact ? plural(n, 'מנדט אחד', 'מנדטים') : `כ-${n} מנדטים`}`,
    membersOnly: 'נספרים רק המנדטים של חברות הקואליציה, בלי תומכות מבחוץ ונמנעות.',
  },

  pair: {
    title: 'השוואת זוג',
    compareWith: 'השוו עם…',
    choose: 'בחרו מפלגה להשוואה',
    viewTitle: 'השוואה בין שתי מפלגות',
    intro: (n) => `העמדות המוצהרות של שתי מפלגות זו לצד זו, ב-${topicsN(n)}, עם מקור לכל עמדה. זו לא המלצה ולא תחזית.`,
    pickA: 'מפלגה ראשונה',
    pickB: 'מפלגה שנייה',
    pickBoth: 'בחרו שתי מפלגות כדי לראות את העמדות שלהן בכל נושא.',
    // summary: pair.summary(...) for the two parties, all four levels.
    shareText: (a, b, summary) => `השוואת עמדות: ${a} ↔ ${b} · ${summary}`,
    summary: (agree, minor, major, clash, n) =>
      `מסכימות ב-${agree}, פער קל ב-${minor}, פער מהותי ב-${major}, סתירה חזיתית ב-${clash}, מתוך ${topicsN(n)}`,
  },

  share: {
    button: 'שתפו',
    copied: 'הטקסט והקישור הועתקו',
    whatsapp: 'שלחו בוואטסאפ',
    // names: the members. outside: [name, role] of the supporters and abstainers, with periphery = their head-on clashes
    // with the members; without outside parties the text is unchanged.
    text: (names, clashes, periphery = null, outside = []) => (outside.length
      ? `הקואליציה שבניתי: ${names} · מחוץ לקואליציה: ${outside.map(([n, r]) => `${n} (${r})`).join(', ')} · ${topicsN(clashes)} בסתירה חזיתית בין חברות הקואליציה · ${clashesN(periphery)} עם המפלגות מחוץ לקואליציה`
      : `הקואליציה שבניתי: ${names} · ${topicsN(clashes)} בסתירה חזיתית`),
  },

  method: {
    title: 'מתודולוגיה, מקורות והבהרות',
    // Progressive disclosure: the five groups (the fourth is titled by changes.title).
    groups: { calc: 'איך מחושב', rules: 'מקורות וכללים', data: 'הנתונים', privacy: 'פרטיות ונגישות', promises: 'הבטחות מול מעשים' },
    // On a translation only: what was translated and how it was checked (the Hebrew is the original).
    translationTitle: '',
    translation: '',
    colorRule: 'אדום = המפלגות רחוקות 3 דרגות או יותר בסולם, או 2 דרגות כשאחת מהן הצהירה שזה קו אדום שלה.',
    disclaimer: 'זה לא המלצת הצבעה.',
    independent: 'האתר עצמאי ואינו קשור לבקלפי או לאף מפלגה.',
    names: 'שמות הרשימות לפי פרסום ועדת הבחירות המרכזית.',
    intro: (n) => `לכל אחת מ-${n} המפלגות קבענו מיקום בסולם של 5 נקודות בכל אחד מ-8 נושאים, לפי מה שהמפלגה עצמה אמרה או כתבה. ההתאמה בין מפלגות מחושבת אוטומטית מהמרחק בסולם, בלי שיפוט ידני של זוגות.`,
    levelsTitle: 'איך נקבע הצבע',
    levelRules: [
      ['AGREE', 'אותה נקודה בסולם'],
      ['MINOR', 'דרגה אחת'],
      ['MAJOR', 'שתי דרגות'],
      ['CLASH', '3 דרגות או יותר, או 2 דרגות כשאחת המפלגות הצהירה שזה קו אדום שלה'],
      ['NONE', 'לאחת המפלגות אין עמדה מוצהרת, ולכן לא נספר'],
    ],
    impactRule: 'בבחירת מפלגות: ליד כל מפלגה שעוד לא נבחרה מופיעים שלושה מספרים ביחס לקואליציה הנוכחית. בכל נושא נבדק הפער הגדול ביותר של המפלגה מול החברות הנוכחיות: ✓ = הסכמה או פער קל (בסיכום התוצאות הם נספרים בנפרד), ✕ = סתירה חזיתית, ? = אין עמדה מוצהרת (של המפלגה, או של כל החברות הנוכחיות). פער מהותי אינו נספר באף אחד מהם. המספרים הם מידע בלבד: הם לא משנים את סדר המפלגות ואינם המלצה.',
    breakdownRule: 'בתוצאות: נושא נספר "בהסכמה" כשכל חברות הקואליציה שהביעו עמדה באותה נקודה, "בפער קל" כשהפער הגדול ביותר בו הוא דרגה אחת, "בפער מהותי" כשהוא פער מהותי, "בסתירה חזיתית" כשיש בו סתירה חזיתית, ו"בלי נתונים" כשלפחות לשתי חברות אין עמדה מוצהרת. אין ציון כולל.',
    pairRule: 'בהשוואה בין שתי מפלגות מוצגים כל הנושאים בסדר הקבוע שלהם, עם אותן דרגות פער כמו בשאר האתר. נושא שלאחת המפלגות אין בו עמדה מוצהרת מסומן ״אין עמדה מוצהרת״ ולא נספר בסיכום.',
    closestTitle: 'הקואליציות הקרובות לעמדות של מפלגה',
    // The rule, as lists (#32): checked against closestTo() and completions(). The order is lexicographic: each rule breaks
    // the ties of the ones before it, and the last (fewer partners, then party order) is the completions order.
    closestRule: {
      intro: 'בוחרים מפלגה, ורואים קואליציות של רוב שהיא חלק מהן.',
      includedTitle: 'מה נכלל',
      included: [
        'רק מפלגות שעברו את אחוז החסימה.',
        'רק קואליציות שבלי כל אחת מהשותפות בהן אין רוב של 61.',
        'תומכות ונמנעות לא נספרות.',
        'קואליציה עם שותפה שאין לה עמדה ב-3 נושאים או יותר מוצגת בנפרד, כי ההשוואה איתה חלקית.',
      ],
      orderTitle: 'איך הרשימה מסודרת',
      orderIntro: 'לפי הכלל הראשון. כשיש שוויון, לפי הבא אחריו:',
      order: [
        'פחות קווים אדומים של המפלגה שנחצים.',
        'פחות נושאים שבהם היא בסתירה חזיתית עם שותפה.',
        'פחות נושאים בסתירה חזיתית בקואליציה כולה.',
        'יותר נושאים שבהם היא מסכימה או בפער קל עם השותפות שיש להן עמדה בנושא.',
        'יותר מנדטים.',
        'פחות שותפות, ואז סדר המפלגות.',
      ],
      after: ['זו לא המלצה ולא תחזית.'],
    },
    matrixRule: 'במפה: ב״צבע לפי״ אפשר לבחור מפלגת בסיס, ואז כל תא נצבע לפי הפער מהבסיס. בלי בסיס, כל תא מראה את ההתנגשות החמורה ביותר של המפלגה בנושא מול שותפה כלשהי.',
    resultsRule: (seats) => `המשברים: הנושאים עם הפער החמור ביותר, לפי חומרה, מרחק${seats ? ', קו אדום ואז סך המנדטים של הזוג' : ' וקו אדום'}. השותפה שמייצרת הכי הרבה חיכוך: 3 נקודות על כל סתירה חזיתית ונקודה על כל פער מהותי מול שאר השותפות (מפלגת הבסיס לא נספרת). מפלגה עם פחות עמדות מוצהרות צוברת פחות נקודות.`,
    axesTitle: 'הסולמות',
    sourcesTitle: 'מקורות',
    sourceRules: [
      ['platform', 'מצע: מצע הבחירות או תוכנית שהמפלגה פרסמה.'],
      ['statement', 'הצהרה: דברי המפלגה או מנהיגיה בלשונם: אתר, חשבון רשמי, ריאיון מוקלט או ציטוט ישיר. תיאור של עיתונאי אינו מקור.'],
      ['record', 'רקורד חקיקתי: הצעת חוק שהמפלגה עצמה יזמה או קידמה. תכננו לכלול גם הצבעות שבהן מפלגה חרגה מהקו של הגוש שלה, אבל בפועל אף עמדה לא נשענת על הצבעה. הצבעה רגילה במשמעת קואליציונית אינה ראיה לעמדה.'],
    ],
    corrections: 'מצאתם טעות? כתבו לנו ונתקן.',
    researchDocs: 'נימוקי המיקום והחלטות הבדיקה',
    researchDocsNote: 'לכל עמדה יש תיעוד של הראיות ושל החלטות הבדיקה, כולל קווי אדום ושיקולים שעלו.',
    // Data changes (#19): site/data/changelog.json, loaded when the method page opens. A placement line is built from the
    // data (party name, topic, the two axis labels); the other kinds have their own text in the file.
    changes: {
      title: 'שינויים בנתונים',
      intro: 'שינויים במה שמוצג באתר: תוצאות, מיקומים, שמות, תרחישים, המלצות לנשיא והערות מתוארכות. הנימוקים המלאים ביומן ההחלטות.',
      logLink: 'יומן ההחלטות',
      logUrl: 'https://github.com/Lioo7/mi-im-mi/blob/main/docs/research/decisions.md',
      kinds: { results: 'תוצאות', placement: 'מיקום', name: 'שם', scenario: 'תרחיש', recommendations: 'המלצות לנשיא', notes: 'הערה מתוארכת', sources: 'מקורות', redlines: 'קווים אדומים', government: 'ממשלה', promises: 'הבטחות מול מעשים' },
      placement: (p, t, from, to) => `${p}, ${t}: מ-״${from}״ ל-״${to}״`,
    },
    // Data download (#18): the files are site/download/, written by scripts/export-download.mjs. positionNote and license
    // also go into the JSON file's metadata, so these strings are the one source for both.
    download: {
      title: 'הורדת הנתונים',
      line: (n) => `כל ${n} העמדות, עם הסיכומים, הציטוטים והמקורות:`,
      csv: 'CSV',
      json: 'JSON',
      positionNote: 'עמודת position היא המיקום על הציר של כל נושא (\u200E−2 עד 2). הכיוון נקבע לכל נושא בנפרד, והוא לא ציון של שמאל וימין.',
      redLineNote: 'עמודות red_line_quote, red_line_quote_translation_en, red_line_by, red_line_channel, red_line_url ו-red_line_date: בתאים שמסומנים בקו אדום, הציטוט שבו המפלגה או מנהיגה הציבו את התנאי (כלשונו), התרגום שלנו לאנגלית, הדובר (ריק: המפלגה עצמה), הערוץ שבו נאמרו הדברים (ריק: לפי אתר המקור), הקישור והתאריך.',
      csvNote: 'בקובץ ה-CSV, תא טקסט שמתחיל ב-=, +, - או @ מקבל גרש (\') בתחילתו, כדי שגיליון אלקטרוני לא יריץ אותו כנוסחה. בקובץ ה-JSON הטקסט מופיע כמו שהוא.',
      license: 'הנתונים שלנו (מיקומים, סיכומים ותוויות הצירים) ברישיון CC BY 4.0: מותר לשתף ולעבד בציון המקור. הציטוטים והמקורות המקושרים שייכים לבעליהם.',
      licenseName: 'CC BY 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    },
    redLineRule: 'קו אדום מסומן רק כשהמפלגה או מנהיגה אמרו במפורש, בלשונם ובפומבי, שהנושא הוא תנאי לכניסה לקואליציה. לא מדיווחים בתקשורת.',
    redLineTest: 'מבחן הניסוח: נדרשת אמירה שבלי X המפלגה לא תיכנס לממשלה או לא תתמוך בה ("לא נהיה שותפים בשום ממשלה ש…", "תנאי סף"), או ש-X אינו נתון למשא ומתן ("שום ויתור", "לא נוותר"). סדר עדיפויות ("בראש הדרישות שלנו") אינו קו אדום. הבדיקה לפי הניסוח בלבד, בלי קשר לגוש.',
    redLinesCrossedRule: 'בתמונת המצב מופיעה שורה אחת על קווים אדומים: קו אדום של חברה בקואליציה נחצה כשחברה אחרת רחוקה ממנה 2 דרגות או יותר באותו נושא (אותו כלל שהופך פער של 2 דרגות לסתירה חזיתית). נספרים רק קווים אדומים מוצהרים, ונושא בלי עמדה מוצהרת לא נספר. כשאין קו אדום שנחצה, השורה אומרת זאת. זו אותה רשימה שמופיעה בכרטיס "מה חסר לרוב". השורה הזו בודקת רק את חברות הקואליציה. קווים אדומים של התומכות והנמנעות לא נבדקים בה. בכרטיס שלהן, 🚩 מסמן פער של 2 דרגות שנחשב סתירה חזיתית בגלל קו אדום.',
    // The default view (#57): the government in office, results mode only.
    defaultRule: 'הכתובת הראשית פותחת את הממשלה המכהנת, כפי שהושבעה, עם המקור. זו עובדה, לא בחירה של האתר. התרחישים שעלו בתקשורת אינם ברירת מחדל.',
    // The rolesRules item that #not-computed links to (the same text, so the page can find it).
    notComputed: NOT_COMPUTED,
    rolesTitle: 'תפקידים והצבעת אמון',
    // With seats hidden (polls mode, showSeats off) the vote is not shown, so its rules are left out.
    // linked: polls mode, where the parties of one list count as one unit in the completions.
    rolesRules: (seats, linked) => [
      'לכל מפלגה אחד מארבעה תפקידים: בקואליציה, תומכת מבחוץ, נמנעת, או מתנגדת. מתנגדת היא ברירת המחדל לכל מפלגה שלא נבחרה.',
      'המשברים, מה שמאחד, החיכוך ומפת העמדות נבדקים רק בין חברות הקואליציה. הפערים של תומכות ונמנעות מול חברות הקואליציה מוצגים בכרטיס נפרד.',
      seats
        ? 'כשלחברות הקואליציה לבדן יש פחות מ-61 מנדטים, הקואליציה תלויה בתומכות ובנמנעות, ולכן הכרטיס שלהן פתוח. כשיש להן 61 לפחות, הכרטיס מקופל ואפשר לפתוח אותו.'
        : 'הכרטיס של התומכות והנמנעות פתוח, ואפשר לסגור אותו.',
      ...(seats ? [
        'הצבעת האמון: בעד = המנדטים של חברות הקואליציה ושל התומכות. נמנעות = המנדטים של הנמנעות. נגד = כל השאר, בהנחה שכל מפלגה שלא סומנה מצביעה נגד. הממשלה זוכה באמון כשיש יותר קולות בעד מאשר נגד (רוב המצביעים).',
        'בנפרד מוצג אם לחברות הקואליציה לבדן יש 61 מנדטים.',
        'בכרטיס "מנדטים והצבעת אמון" מופיע כמה מחברות הקואליציה הכרחיות לרוב. המספר לא אומר שהמפלגות האלה מספיקות לרוב: כל אחת נבדקת לבד, ובלי כל אחת מהן אין רוב. מפלגה הכרחית לרוב כשבלעדיה לחברות הקואליציה כבר אין 61, או שאין רוב בהצבעת האמון (בעד לא גדול מנגד, כולל תיקו). מפלגה שיוצאת נספרת כמתנגדת, כמו כל מפלגה שלא נבחרה. נמנעת נבדקת כאילו הצביעה נגד. כשיש תומכות או נמנעות, מופיע גם כמה מהן הכרחיות לרוב. בפירוט לכל מפלגה מוצגים המספרים בלעדיה: המנדטים של חברות הקואליציה כשאין תומכות ונמנעות, ובעד מול נגד כשיש (ומספר המנדטים של חברות הקואליציה כשהם יורדים מתחת ל-61). המפלגות מוצגות לפי תפקיד ואז לפי סדר המפלגות, בלי דירוג. כשהממשלה לא זוכה באמון, הפירוט לא מוצג.',
        NOT_COMPUTED,
        `מה חסר לרוב של 61: הצירופים הקטנים ביותר של מפלגות שאינן חברות בקואליציה (כולל תומכות ונמנעות) שמביאים את חברות הקואליציה לבדן ל-61 מנדטים לפחות. צירוף נחשב "קטן ביותר" כשהורדת כל אחת מהמפלגות בו משאירה את הקואליציה מתחת ל-61. ${linked ? 'הציונות הדתית וזהות, שרצו ברשימה אחת, נספרות כיחידה אחת כשאף אחת מהן לא בקואליציה. ' : ''}הסדר: קודם צירופים עם הכי מעט רשימות, אחר כך לפי מספר המנדטים שנוספים, ואחר כך סדר המפלגות. מוצגים 3, ואפשר להציג את כולם. לכל צירוף מוצגים מספר הנושאים בסתירה חזיתית בקואליציה שתתקבל וכמה מהם חדשים, ורק הקווים האדומים שהצירוף חוצה לראשונה. קווים אדומים שהקואליציה הנוכחית כבר חוצה מוצגים פעם אחת מעל הרשימה. זה מידע, לא המלצה.`,
      ] : []),
    ],
    jointTitle: 'רשימות משותפות',
    // Results mode: replaces jointRules[0] (the two are chosen independently after the election).
    jointResults: 'רשימות שהודיעו שיתפצלו לאחר הבחירות מוצגות כמפלגות נפרדות. הציונות הדתית וזהות רצו ברשימה אחת (ט), אבל הודיעו שהחיבור ביניהן "טכני" ושאחרי הבחירות יתפצלו וינהלו את המשא ומתן הקואליציוני בנפרד. אחרי הבחירות בוחרים כל אחת מהן בנפרד, וגם בחישוב "מה חסר לרוב" כל אחת נספרת לבד.',
    jointRules: [
      'רשימות שהודיעו שיתפצלו לאחר הבחירות מוצגות כמפלגות נפרדות. הציונות הדתית וזהות רצו ברשימה אחת (ט), אבל הודיעו שהחיבור ביניהן "טכני" ושאחרי הבחירות יתפצלו וינהלו את המשא ומתן הקואליציוני בנפרד. כשבוחרים אחת מהן, השנייה מתווספת אוטומטית, ואפשר להסיר כל אחת.',
      'רשימות משותפות אחרות מוצגות כרשימה אחת. כשהמרכיבים שלהן מחזיקים בעמדות שונות בבירור בנושא מסוים, התא מסומן ◐ והתקציר מפרט את עמדת כל מרכיב בשמו.',
    ],
    // Shown only while seats are shown (it quotes poll figures).
    jointSeats: 'המנדטים שלהן הם חלוקה של ממוצע הרשימה המשותפת (כ-7) לפי המקומות של זהות ברשימה (2, 8, 10, 11): כ-1 לזהות וכ-6 לציונות הדתית. זו הערכה שלנו, לא תוצאת סקר.',
    jointSource: 'מקור על הפיצול',
    nullRule: 'כשלא מצאנו מקור שעומד בכללים, העמדה מסומנת "אין עמדה מוצהרת". אנחנו לא מנחשים. כשנמצאו דברים של המפלגה שאינם עמדה על הציר (למשל אמירה כללית, או התייחסות לחלק אחר של הנושא), הם מוצגים עם המקור שלהם, אבל העמדה לא ממוקמת ולא נספרת. כשאין עמדה עדכנית, אפשר להציג גם סעיף ממצע רשמי מבחירות קודמות, כהערה עם השנה ועם המקור. הוא אף פעם לא משמש למיקום, והכלל זהה לכל המפלגות.',
    bakalpi: 'נקודת המוצא למחקר הייתה האתר העצמאי בקלפי, שמרכז את עמדות המפלגות. התקצירים נכתבו מחדש, וכל עמדה מקושרת למקור הראשוני.',
    sourceMixTitle: 'סוגי מקורות לפי גוש',
    sourceMixIntro: 'לא לכל המפלגות יש מצע לבחירות 2026, ולכן סוג המקור משתנה בין מפלגות וגושים. הטבלה מראה כמה מהעמדות שנקבעו נשענות על כל סוג מקור, וכמה נושאים נותרו בלי עמדה. החלוקה לגושים לפי בקלפי (חדשות 12).',
    sourceMixCols: ['גוש', 'מצע', 'הצהרה', 'רקורד', 'אין עמדה'],
    blocNames: { coalition: 'גוש הקואליציה', opposition: 'גוש האופוזיציה', arab: 'מפלגות ערביות', none: 'לא משויכות לגוש' },
    undatedNote: 'מקורות שאין עליהם תאריך מוצגים בלי תאריך.',
    coverageTitle: 'כיסוי הנתונים',
    coverageCols: ['מפלגה', 'עמדות', 'אין עמדה', 'קווים אדומים', 'מצע 2026'],
    platformStatus: { full: 'פורסם', partial: 'חלקי', none: 'לא פורסם' },
    orderTitle: 'סדר והצגה',
    // With seats hidden (election day), nothing here may reveal poll standings.
    // Results mode: seat order, and media scenarios instead of the bloc presets.
    orderRulesResults: [
      'המפלגות מסודרות לפי מספר המנדטים בתוצאות, ובשוויון לפי מספר הקולות. לכל המפלגות אותו צבע.',
      'תרחישים שעלו בתקשורת: עד 4 הרכבים שדווחו בכלי תקשורת או שהציע פרשן, עם מקור ותאריך לכל אחד. שם התרחיש הוא ההרכב עצמו, בלי כינוי. התפקידים (בקואליציה, תומכת, נמנעת) לפי המקור. מפלגה שלא הוזכרה נחשבת מתנגדת. כשמקור מזכיר מפלגה שרצה ברשימה משותפת, נכללת כל הרשימה (למשל הציונות הדתית וזהות). כשמפלגה שבתרחיש הכחישה את הדיווח, ההכחשה מופיעה בשורת המקור, עם המקור שלה. התרחישים מסודרים לפי האלף-בית, והם נקודת מוצא בלבד, לא תחזית.',
      'המספרים של הסולם לא מוצגים, וכיוון הסולם (מי "מימין" ומי "משמאל") אינו בעל משמעות.',
    ],
    // order: 'polls' | 'ballot' (polls mode with seats hidden).
    orderRules: (order, unityPartner) => [
      { polls: 'המפלגות מסודרות לפי ממוצע הסקרים. לכל המפלגות אותו צבע.', ballot: 'המפלגות מסודרות לפי אותיות הפתק, בסדר האלף-בית. לכל המפלגות אותו צבע.' }[order],
      'התרחישים המוכנים מסודרים לפי האלף-בית.',
      'חלוקת הגושים לפי בקלפי וחדשות 12. מפלגות שאינן בגוש לא נכללות באף תרחיש, אבל אפשר להוסיף אותן.',
      { polls: 'אחדות = הליכוד ועוד המפלגה הגדולה ביותר בגוש האופוזיציה לפי ממוצע הסקרים. את השאר בוחרים אתם.', ballot: `אחדות = הליכוד ועוד ${unityPartner} (את השאר בוחרים אתם).` }[order],
      'המספרים של הסולם לא מוצגים, וכיוון הסולם (מי "מימין" ומי "משמאל") אינו בעל משמעות.',
    ],
    examplesTitle: 'דוגמאות מתוך הנתונים',
    exampleBloc: { coalition: 'בתוך גוש הקואליציה', opposition: 'בתוך גוש האופוזיציה' },
    example: (a, b, topic, level) => `${a} ↔ ${b}, ${topic}: ${level}`,
    pollsTitle: 'סקרים',
    pollsText: 'מספרי המנדטים הם ממוצע חמשת הסקרים האחרונים לכל מפלגה, כפי שמופיע בבקלפי. הם מוצגים רק כדי להראות סדר גודל.',
    pollsGuidance: 'תקופת ההגבלה על פרסום סקרים החלה בסוף יום שישי שלפני הבחירות. לפי מדריך הבחירות באתר gov.il (סעיף 16ה(ח) לחוק הבחירות), פרסום חוזר של סקר מוקדם בתקופה זו מותר רק בציון בהבלטה שהסקר אינו עדכני ושאין ללמוד ממנו על דפוסי הצבעה או עמדות הציבור ביום הפרסום. לכן המשפט הזה מופיע בכל מקום שבו מוצגים מנדטים.',
    pollsGuidanceLink: 'מדריך הבחירות (gov.il)',
    updated: (d) => `עדכון אחרון של הנתונים: ${d}`,
  },

  privacy: {
    title: 'פרטיות',
    lines: [
      'אין עוגיות, ואנחנו לא אוספים מידע אישי.',
      'מונה הכניסות (GoatCounter) מקבל רק את נתיב העמוד, הכותרת, רוחב המסך והדומיין שממנו הגעתם, ורק מהאתר עצמו.',
      'שרת האחסון (Netlify) רואה כתובות IP, כמו בכל אתר.',
      'הקואליציה שבוחרים נשמרת רק בכתובת שבדפדפן, אחרי הסימן #, ולכן לא נשלחת לשרת. כשמשתפים קישור, הבחירה מופיעה בו. קישורים בפורמט הישן מומרים אוטומטית.',
    ],
    contact: 'שאלות על פרטיות:',
  },

  a11y: {
    title: 'הצהרת נגישות',
    standard: 'האתר שואף לעמוד בתקן הישראלי ת״י 5568, המבוסס על הנחיות WCAG 2.0 ברמה AA.',
    doneTitle: 'מה עשינו:',
    done: [
      'HTML סמנטי: כותרות, רשימות, טבלאות וכפתורים אמיתיים.',
      'ניווט מלא במקלדת, עם מיקוד גלוי.',
      'תוויות ותפקידי ARIA לתיבות הסימון, לכפתורים, למפה ולחלונות.',
      'צבע תמיד מלווה בסמל או בטקסט, אף פעם לא לבדו.',
      'ניגודיות צבעים ברמת AA.',
      'כתיבה מימין לשמאל בעברית ומשמאל לימין באנגלית, ועיצוב שמותאם קודם כול לטלפון.',
      'קישור דילוג לכותרת הראשית של כל תצוגה.',
      'בטלפון, קישורי המקור, משבצות מפת העמדות וכפתור השיתוף בגובה 44 פיקסלים לפחות.',
    ],
    limitsTitle: 'מגבלות ידועות:',
    limits: [
      'בטלפון, כותרות הנושאים בראש מפת העמדות צרות (כ-30 פיקסלים), כדי שכל שמונת הנושאים ייכנסו לרוחב המסך.',
      'המקורות שאליהם אנחנו מקשרים (אתרי חדשות, מצעים ורשתות חברתיות) אינם בשליטתנו, ונגישותם תלויה בהם.',
    ],
    contactName: 'לפניות בנושא נגישות: ליעוז עקירב.',
    contact: 'נתקלתם בבעיית נגישות? כתבו לנו ונטפל בהקדם:',
    date: 'ההצהרה עודכנה ב-9.11.2026.',
  },

  why: {
    title: 'למה בניתי את זה',
    p1: 'אני ליעוז, מהנדס תוכנה וחוקר, ועסקתי במחקר בבחירה חברתית חישובית. לפני כל בחירות מדברים על \'גושים\', אבל כמעט אף פעם לא בודקים אם המפלגות שאמורות לשבת יחד מסכימות זו עם זו בכלל. רציתי כלי פשוט שמראה את זה, עם מקור לכל עמדה, ומשאיר את המסקנות לכם. אין לי קשר לאף מפלגה, והכלי לא ממליץ למי להצביע.',
    p2: 'הקוד והנתונים פתוחים בכוונה: כדי שכל אחד יוכל לבדוק את העמדות ואת המקורות, כדי שהכלי יתעדכן לפי התפתחויות, וכדי שישתפר בזכות משוב של משתמשים. מצאתם טעות או מקור טוב יותר?',
    writeMe: 'כתבו לי',
  },

  footer: {
    by: 'נבנה על ידי ליעוז עקירב · Lioz Akirav',
    githubLabel: 'GitHub',
    emailLabel: 'שלחו מייל',
    why: 'למה בניתי את זה',
    how: 'איך זה עובד',
    openData: 'הנתונים והמקורות פתוחים לבדיקה',
    privacy: 'פרטיות',
    a11y: 'הצהרת נגישות',
    notAdvice: 'לא המלצת הצבעה',
  },

  // The promise tracker (#74), in the party sheet (results mode) and on the method page. No counts anywhere.
  promises: {
    title: 'הבטחות מול מעשים',
    asOf: 'נכון ל-',
    howLink: 'איך נקבע הסימון',
    // The same sentence at the top of the section and of the method page's group.
    asymmetry: 'רק המפלגות שהצטרפו לממשלה נבחנו במעשה הקמתה: הצטרפות, חתימה על הסכם והצבעה בכנסת. לכן אצל שאר המפלגות ההתחייבויות מוצגות בלי סימון.',
    none: (party) => `לא נמצאו התחייבויות מאומתות של ${party} מלפני הבחירות.`,
    loading: 'טוען את ההבטחות…',
    loadError: 'לא הצלחנו לטעון את ההבטחות. סגרו את הכרטיס ופתחו אותו שוב.',
    kinds: { A: 'עם מי ישבו בממשלה', B: 'על מי תישען הממשלה', C: 'התחייבויות מדיניות', D: 'הודאות אחרי הבחירות' },
    // In the order of C.PROMISE_STATUSES (the data's values).
    status: ['קוימה', 'הופרה', 'טרם הגיע המועד', 'המועד עבר'],
    noLabel: 'ללא סימון',
    evidence: 'על מה זה מבוסס',
    decided: (date) => `הכרעת האתר, ${date}.`,
    clauseRef: (title, section, page) => `${title}, סעיף ${section}, עמ׳ ${page}`,
    pdf: 'ההסכם (PDF)',
    actOn: (date) => `${date}:`,
    gov: (n, date, members, supporters, abstainers) => [`הממשלה ה-${n} הושבעה ב-${date}.`, `חברות בה: ${members}.`, supporters ? `תמכה בה מבחוץ: ${supporters}.` : '', abstainers ? `נמנעה: ${abstainers}.` : ''].filter(Boolean).join(' '),
    due: (date) => `המועד שנקבע: ${date}.`,
    dependence: (party, cFor, cAgainst, cNo, rFor, rAgainst, rNo) => `אילו ${party} הצביעה נגד הממשלה: לפי מנדטי הרשימות ${cFor} בעד ו-${cAgainst} נגד (${cNo ? 'אין רוב' : 'יש רוב'}), ובהצבעה שנרשמה ${rFor} בעד ו-${rAgainst} נגד (${rNo ? 'אין רוב' : 'יש רוב'}).`,
    minority: (seats) => `למפלגות החברות בממשלה יש ${seats} מנדטים לפי מנדטי הרשימות.`,
    conflictSources: 'הדיווחים:',
    source: 'מקור',
    mkTitle: 'הערות על חברי כנסת',
    mkNote: 'הערה על אדם, לא סימון של המפלגה.',
    relatedTitle: 'דברים שנאמרו אחרי הבחירות',
    // The English page's one line until the English version is approved (unused in Hebrew).
    heOnly: 'הבטחות מול מעשים: בעברית בלבד בינתיים.',
    heLink: 'לכרטיס בעברית',
    // The method page's group (results mode only). [bold lead, text] paragraphs.
    method: {
      collected: ['מה נאסף.', 'התחייבויות של המפלגות ושל חברי הכנסת שלהן מלפני הבחירות (27.10.2026), במילים שלהם ובמקור ראשוני. שלושה סוגים: עם מי ישבו בממשלה, על מי תישען הממשלה, והתחייבויות מדיניות מוחשיות. חיפשנו גם דברים שנאמרו אחרי הבחירות שבהם מפלגה מודה שלא עמדה בהתחייבות, באותן מילות חיפוש לכל המפלגות, ולא נמצאה הודאה כזו לגבי התחייבות מסוימת.'],
      shown: ['מה מוצג.', 'רק התחייבויות שעברו בדיקה עצמאית: שהמילים מדויקות, שהדובר ומועד הדברים נכונים, ושהדברים הם אכן התחייבות מהסוג הזה. התחייבות שלא עברה את הבדיקה אינה מוצגת. ציטוט שפורסם רק בתרגום של כלי תקשורת מוצג רק כשנמצאו המילים בשפה שבה נאמרו. האיסוף נעשה באותו היקף לכל מפלגה. מספר ההתחייבויות שמוצגות תלוי במה שנמצא ובמה שעבר את הבדיקה, ואינו מלמד כמה מפלגה הבטיחה. ההתחייבויות מסודרות לפי הסוג ואחר כך לפי התאריך, לעולם לא לפי הסימון. אין ספירות, סיכומים או השוואה בין מפלגות.'],
      basis: ['על מה נשען סימון.', 'רק על מעשים מתועדים: הרכב הממשלה כפי שהושבעה ב-10.12.2026 (פרוטוקול הכנסת), נוסח הסכמים קואליציוניים שהמפלגה חתמה עליהם (הסעיף מצוטט מילה במילה, עם העמוד), החלטות ממשלה והצבעות בכנסת. אין מקור, אין סימון. בנוסח הסעיפים תוקנו לתצוגה בלבד סימני פיסוק שהתהפכו בחילוץ הטקסט מקובץ ה-PDF, ומילה אחת שנחצתה בו. הקישור לקובץ ההסכם, עם העמוד, נשאר ליד כל סעיף.'],
      labelsTitle: 'הסימונים.',
      labels: [
        ['קוימה', 'מעשה מתועד עושה את מה שהובטח.'],
        ['הופרה', 'מעשה מתועד של המפלגה עצמה סותר את מה שהובטח.'],
        ['טרם הגיע המועד', 'הסכם שהמפלגה חתמה עליו קובע מועד, והוא עוד לא הגיע.'],
        ['המועד עבר', 'המועד שנקבע בהסכם עבר. המצב נבדק מחדש בכל עדכון, נכון לתאריך שמופיע בראש הרשימה.'],
      ],
      rulesTitle: 'הכללים.',
      rules: [
        ['עם מי ישבו', 'מפלגה שאמרה שלא תשב עם מפלגה אחרת, והצטרפה לממשלה שהמפלגה האחרת חברה בה: הופרה. אם האחרת אינה חברה: קוימה. מפלגה תומכת מבחוץ או נמנעת אינה חברה. הבטחה שנוגעת לאדם ולא למפלגה מוכרעת לפי מעשיו המתועדים של האדם ושל מפלגתו, וההכרעה והנימוק מוצגים ליד ההתחייבות.'],
        ['על מי תישען הממשלה', 'מפלגה שאמרה שהממשלה לא תישען על מפלגה מסוימת, אפילו בהימנעות, והמפלגה הזו תמכה מבחוץ והצביעה בעד: הופרה. מפלגה שאמרה שלא תהיה בממשלת מיעוט, והצטרפה לממשלה שלחברות בה פחות מ-61 מנדטים לפי מנדטי הרשימות: הופרה. כשהחישוב לפי המנדטים וההצבעה שנרשמה בכנסת לא מסכימים, אין סימון.'],
        ['התחייבויות מדיניות', 'החלטה או הצבעה שעושות את מה שהובטח: קוימה. התחייבות להצטרפות בתנאי, שסעיף בהסכם שהמפלגה חתמה עליו ממלא את התנאי: קוימה. סעיף שקובע מועד: טרם הגיע המועד או המועד עבר. התחייבות כללית מדי, או כזו שתלויה בנספחים להסכמים שלא פורסמו, מוצגת בלי סימון.'],
        ['בדיקה כפולה', 'כל קישור בין התחייבות לסעיף או למעשה נבדק פעם נוספת בבדיקה עצמאית. כשהבדיקות לא מסכימות, אין סימון.'],
        ['מפלגה שלא הצטרפה לממשלה, או רשימה שלא עברה את אחוז החסימה', 'ההתחייבויות מוצגות בלי סימון, כי אין מעשה של הצטרפות, חתימה או הצבעה לבחון.'],
        ['הכרעת האתר', 'כשהכלל דרש פרשנות (למשל הבטחה שנוגעת לאדם ולא למפלגה), ההכרעה והנימוק שלה מוצגים ליד ההתחייבות, עם התאריך.'],
      ],
      mk: ['הערות על חברי כנסת.', 'חברי כנסת מסיעות הממשלה שהצביעו אחרת מסיעתם בהצבעת האמון, או שהתפטרו בגלל התחייבויותיהם, מוזכרים בהערה מתחת להתחייבויות של המפלגה. זו הערה על אדם, לא סימון של המפלגה. גם דברים שנאמרו אחרי הבחירות מוצגים שם, ואינם משנים סימון.'],
    },
  },

  // Quote attribution (links.js): where a quote was published, by source host.
  links: {
    media: {
      'x.com': 'X', 'www.ynet.co.il': 'ynet', 'www.mako.co.il': 'מאקו', 'www.maariv.co.il': 'מעריב', 'www.walla.co.il': 'וואלה',
      'www.i24news.tv': 'i24NEWS', 'www.inn.co.il': 'ערוץ 7', 'www.israelnationalnews.com': 'ערוץ 7', 'www.kipa.co.il': 'כיפה',
      '13tv.co.il': 'חדשות 13', 'www.arab48.com': 'Arab48', 'bokra.net': 'בוקרא', 'www.hakalkalit.org': 'הכלכלית',
      'main.knesset.gov.il': 'הצעת חוק בכנסת',
      // The promise tracker's sources (#74).
      'srugim.co.il': 'סרוגים', 'www.srugim.co.il': 'סרוגים', 'www.kikar.co.il': 'כיכר השבת', 'kikar.co.il': 'כיכר השבת', 'inn.co.il': 'ערוץ 7',
      'www.ice.co.il': 'ice', '90fm.co.il': 'רדיו 90FM', 'www.bizportal.co.il': 'ביזפורטל', 'zman-kibbutz.co.il': 'זמן קיבוץ', 'www.jdn.co.il': 'JDN',
    },
    platform: 'מצע המפלגה',
    partySite: 'אתר המפלגה',
    translatedBy: (who) => `(תרגום: ${who})`,
  },
};

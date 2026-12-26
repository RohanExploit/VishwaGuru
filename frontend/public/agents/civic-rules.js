// The civic desk's rules: which place, which office, which date. No page, no network and no
// AI here, so the page's own form, the agents and other sites' agents all get the same answer.
// A question the data cannot answer comes back as {ok: false, reason}, never as a guess.
import { CIVIC_DATA } from './civic-data.js';

export const LANGUAGES = ['en', 'hi', 'mr'];
export const SEVERITIES = Object.keys(CIVIC_DATA.targetHours);
export const ISSUE_IDS = CIVIC_DATA.issues.map((issue) => issue.id);

const DAY_MS = 24 * 60 * 60 * 1000;
const refuse = (field, reason) => ({ ok: false, field, reason });

/** Today's date in India, as YYYY-MM-DD, whatever the visitor's computer is set to. */
export function todayInIndia(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** A date in the form the tools take and in the form a person reads. */
export function describeDate(iso) {
  const label = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(`${iso}T00:00:00Z`));
  return { date: iso, label };
}

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  // Date.parse accepts nothing here that rolls over, but check, so Feb 30 never passes.
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value ? null : time;
}

/** Find the district of a pincode. Overlapping ranges return every match. */
export function findPlace({ pincode }) {
  const code = String(pincode ?? '').replace(/\s/g, '');
  if (!/^[1-9]\d{5}$/.test(code)) {
    return refuse('pincode', 'A pincode has six digits and does not start with 0.');
  }
  const localBody = {
    known: false,
    note: 'VishwaGuru has no list of which municipal corporation, council or gram panchayat covers a pincode. Ask the citizen which one it is.',
  };
  const listed = CIVIC_DATA.pincodes[code];
  if (listed) {
    return {
      ok: true, pincode: code, state: CIVIC_DATA.state, districts: [listed], certain: true,
      rule: `Pincode ${code} is listed in ${CIVIC_DATA.pincodeSource}`, localBody,
    };
  }
  const matches = CIVIC_DATA.districtRanges.filter(({ from, to }) => Number(code) >= from && Number(code) <= to);
  if (!matches.length) {
    return refuse('pincode', `I don't know where ${code} is. VishwaGuru's pincode data covers only parts of ${CIVIC_DATA.state}.`);
  }
  return {
    ok: true,
    pincode: code,
    state: CIVIC_DATA.state,
    districts: matches.map((match) => match.district),
    // A range is an approximation, and some ranges overlap.
    certain: false,
    note: matches.length > 1
      ? 'This pincode falls in more than one district range. Ask the citizen which district is right.'
      : 'This comes from a range of pincodes, not a list of each one. Ask the citizen to confirm the district.',
    rule: matches.map((m) => `${m.from} to ${m.to} is ${m.district}`).join('; ') + ` (${CIVIC_DATA.rangeSource})`,
    localBody,
  };
}

/** Pick the office for an issue, with the rule that picked it. */
export function findOffice({ issue }) {
  const entry = CIVIC_DATA.issues.find((item) => item.id === issue);
  if (!entry) return refuse('issue', `VishwaGuru has no rule for that issue. It covers: ${ISSUE_IDS.join(', ')}.`);
  const category = CIVIC_DATA.categories[entry.category];
  return {
    ok: true,
    issue: entry.id,
    office: entry.office,
    about: entry.about,
    level: category.level,
    routedTo: category.authority,
    rules: [entry.source, category.source].filter((rule, index, all) => all.indexOf(rule) === index),
    contact: 'VishwaGuru has no other contact details for this office: no email address and no named officer.',
    ...(entry.id === 'women_safety' && { urgent: 'If anyone is in danger now, call 112 first.' }),
  };
}

/** Work out the date an office should act by, and who to write to after it. */
export function planFollowUp({ issue, severity, reportedOn }, now = new Date()) {
  const office = findOffice({ issue });
  if (!office.ok) return office;
  const hours = CIVIC_DATA.targetHours[severity];
  if (!Object.hasOwn(CIVIC_DATA.targetHours, severity ?? '')) {
    return refuse('severity', `Severity is one of: ${SEVERITIES.join(', ')}.`);
  }
  const start = parseDate(reportedOn);
  if (start === null) return refuse('reportedOn', 'Give the date the complaint was sent, as YYYY-MM-DD.');
  const today = todayInIndia(now);
  if (reportedOn > today) return refuse('reportedOn', `That date is in the future. Today is ${describeDate(today).label}.`);

  const actBy = new Date(start + Math.ceil(hours / 24) * DAY_MS).toISOString().slice(0, 10);
  const { levels, maxLevel } = CIVIC_DATA;
  const position = levels.indexOf(office.level);
  const nextLevel = position < levels.indexOf(maxLevel) ? levels[position + 1] : null;
  return {
    ok: true,
    issue,
    severity,
    office: office.office,
    today: describeDate(today),
    reportedOn: describeDate(reportedOn),
    targetHours: hours,
    actBy: describeDate(actBy),
    overdue: today > actBy,
    next: nextLevel && {
      level: nextLevel, authority: CIVIC_DATA.levelAuthorities[nextLevel], rule: CIVIC_DATA.levelSource,
    },
    meaning: "This date is VishwaGuru's own target for a reply, not a legal deadline.",
    rule: CIVIC_DATA.targetSource,
  };
}

const LIMITS = { whatsapp: 1000, emailSubject: 150, emailBody: 3000 };

/** Check a letter before it goes on the page. The office always comes from the rules. */
export function checkLetter({ issue, language, whatsapp, emailSubject, emailBody }) {
  const office = findOffice({ issue });
  if (!office.ok) return office;
  if (!LANGUAGES.includes(language)) return refuse('language', `Language is one of: ${LANGUAGES.join(', ')}.`);
  const text = { whatsapp, emailSubject, emailBody };
  for (const [field, limit] of Object.entries(LIMITS)) {
    text[field] = String(text[field] ?? '').trim();
    if (!text[field]) return refuse(field, `${field} is empty.`);
    if (text[field].length > limit) return refuse(field, `${field} is longer than ${limit} characters.`);
    if (/\[[^\]]*\]|<[^>]*>|\bTODO\b/.test(text[field])) {
      return refuse(field, `${field} still has a blank to fill in. Ask the citizen for it, or leave it out.`);
    }
  }
  if (/[\r\n]/.test(text.emailSubject)) return refuse('emailSubject', 'emailSubject must be one line.');
  return { ok: true, issue, language, office: office.office, ...text };
}

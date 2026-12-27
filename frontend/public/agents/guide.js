// Guided mode: what the agents say when the visitor has not connected an AI model.
// It stands in for the model only. The same five agents, tools and consent cards run, and every
// fact still comes from a tool. It understands keywords, not free conversation, and says so.
import { ISSUE_IDS, LANGUAGES, SEVERITIES, todayInIndia } from './civic-rules.js';
import { formLetter, GUIDE, ISSUE_NAMES, TEXT } from './strings.js';

// Checked in this order, so a safety problem near a college is a safety problem.
const KEYWORDS = {
  women_safety: /harass|stalk|women|woman|unsafe|छेड़|महिला|छेडछाड/i,
  streetlight: /street ?-?lights?|lamp ?post|light.*(road|street|lane|pole)|स्ट्रीट ?लाइट|बत्ती|पथदिव|रस्त्यावरील दिव|दिवे|लाईट/i,
  garbage: /garbage|trash|rubbish|waste|litter|कचर|कूड/i,
  water: /\bwater|tap\b|पानी|पाणी|पाण्य|नल|नळ/i,
  college_infra: /college|university|classroom|hostel|कॉलेज|महाविद्यालय|विश्वविद्यालय/i,
  health: /hospital|clinic|dengue|malaria|mosquito|health|अस्पताल|मच्छर|स्वास्थ्य|रुग्णालय|डास|आरोग्य/i,
  revenue: /land record|7\/12|satbara|property tax|revenue|सातबारा|भूमि|जमीन|भूमी|महसूल|राजस्व/i,
  road: /pot ?-?hole|\broads?\b|footpath|pavement|गड्ढ|सड़क|खड्ड|रस्त/i,
};
const WANTS = {
  letter: /letter|e-?mail|whats ?app|\bwrite|\bdraft|complaint for|पत्र|चिट्ठी|ईमेल|व्हाट्स|संदेश|लिख|लिह/i,
  followUp: /nobody|no one|no reply|not replied|no response|follow.?up|ask again|remind|what now|जवाब नहीं|दोबारा|उत्तर नाही|उत्तर आले नाही|पुन्हा|पाठपुरा/i,
  impossible: /\bsend (it|this|my|the)|\btrack|phone|mobile|officer'?s? name|भेज दो|भेज दीजिए|पाठवून|नंबर|क्रमांक/i,
};
const MONTHS = [
  /jan|जनवरी|जानेवारी/i, /feb|फ़रवरी|फरवरी|फेब्रुवारी/i, /mar|मार्च/i, /apr|अप्रैल|एप्रिल/i, /may|मई|मे\b/i, /jun|जून/i,
  /jul|जुलाई|जुलै/i, /aug|अगस्त|ऑगस्ट/i, /sep|सितंबर|सप्टेंबर/i, /oct|अक्टूबर|ऑक्टोबर/i, /nov|नवंबर|नोव्हेंबर/i, /dec|दिसंबर|डिसेंबर/i,
];

const latinDigits = (text) => text.replace(/[०-९]/g, (digit) => digit.codePointAt(0) - 0x966);
const plain = (text) => String(text ?? '').replace(/[|[\]<>]/g, ' ').replace(/\s+/g, ' ').trim();

export function findIssue(text) {
  return Object.keys(KEYWORDS).find((id) => KEYWORDS[id].test(text)) || null;
}

export function findLanguage(text) {
  if (!/[\u0900-\u097F]/.test(text)) return 'en';
  return /आहे|नाही|आमच|माझ|मला|कोण |ची |चा |झाल|लिहू|खड्ड|ळ/.test(text) ? 'mr' : 'hi';
}

/** The latest day a phrase can mean, as YYYY-MM-DD, or null. Never a day after today. */
export function findDate(text, today = todayInIndia()) {
  const words = latinDigits(text);
  const iso = words.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (iso) return iso[0];
  const dayBefore = (days) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
  if (/yesterday/i.test(words)) return dayBefore(1);
  if (/\btoday\b|आज/i.test(words)) return today;
  const found = words.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([a-z\p{Script=Devanagari}]{3,})/iu) || words.match(/([a-z]{3,})\s+(\d{1,2})\b/i);
  if (!found) return null;
  const [day, name] = /^\d/.test(found[1]) ? [found[1], found[2]] : [found[2], found[1]];
  const month = MONTHS.findIndex((pattern) => new RegExp(`^(?:${pattern.source})`, 'i').test(name));
  if (month < 0) return null;
  const inYear = (year) => `${year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
  const year = Number(today.slice(0, 4));
  return inYear(year) <= today ? inYear(year) : inYear(year - 1);
}

function findSeverity(text) {
  if (/critical|life|जान|जीव/i.test(text)) return 'critical';
  if (/danger|urgent|serious|accident|खतर|गंभीर|धोका|अपघात/i.test(text)) return 'high';
  return 'medium';
}

const asText = (content) => (typeof content === 'string' ? content : JSON.stringify(content ?? ''));
const call = (tool, args) => ({ tool, args });
const say = (text) => ({ text });

/** An agent's answer arrives in the runtime's envelope. Take out its text. */
function answerText(content) {
  try {
    const data = JSON.parse(content);
    return typeof data?.text === 'string' && data.cruse ? data.text : content;
  } catch {
    return content;
  }
}

/** The citizen's words about the problem, without "write me a letter" or "who fixes it?". */
function describeProblem(text) {
  const sentences = text.match(/[^.।?!\n]+[.।?!]*/g) || [text];
  const kept = sentences.filter((part) => !WANTS.letter.test(part) && !WANTS.impossible.test(part) && !/\bwho\b|\bwhich office|कौन|कोण/i.test(part));
  return (kept.length ? kept : sentences).join('').trim();
}

/** The tool results since the last user message: tool name to text. */
function resultsOf(messages) {
  const start = messages.findLastIndex((message) => message.role === 'user');
  const names = new Map();
  const results = new Map();
  for (const message of messages.slice(start + 1)) {
    for (const item of message.tool_calls || []) names.set(item.id, item.function.name);
    if (message.role === 'tool') results.set(names.get(message.tool_call_id) || message.name, answerText(asText(message.content)));
  }
  return results;
}

/** The value a site action returned, or null when it did not run. */
function valueOf(text) {
  try {
    const data = JSON.parse(text);
    if (data?.status && data.status !== 'succeeded') return null;
    return data?.result ?? data;
  } catch {
    return null;
  }
}

// One agent passes the others its facts on one line, such as "issue: water | language: mr".
const note = (facts) => Object.entries(facts).filter(([, value]) => value).map(([key, value]) => `${key}: ${plain(value)}`).join(' | ');
function readNote(text) {
  const facts = {};
  for (const part of text.split('|')) {
    const [, key, value] = part.match(/^\s*(\w+): (.*)$/s) || [];
    if (key) facts[key] = value.trim();
  }
  const language = LANGUAGES.includes(facts.language) ? facts.language : findLanguage(text);
  const issue = ISSUE_IDS.includes(facts.issue) ? facts.issue : findIssue(text);
  return { ...facts, language, issue };
}

/** What the citizen has told the front desk so far. */
function readChat(messages) {
  const facts = {};
  let asked = '';
  for (const message of messages) {
    const text = asText(message.content);
    if (message.role === 'assistant' && text) asked = text;
    if (message.role !== 'user') continue;
    const issue = findIssue(text);
    const pincode = latinDigits(text).match(/\b[1-9]\d{2}\s?\d{3}\b/)?.[0].replace(/\s/g, '');
    const answersPlace = LANGUAGES.some((id) => asked.includes(GUIDE[id].askPlace));
    const answersDate = LANGUAGES.some((id) => asked.includes(GUIDE[id].askDate));
    if (issue && issue !== facts.issue && !answersPlace) Object.assign(facts, { issue, problem: describeProblem(text), place: '', pincode: '' });
    if (pincode) facts.pincode = pincode;
    if (answersPlace) facts.place = text;
    if (!answersPlace && !answersDate) {
      facts.letter = WANTS.letter.test(text);
      facts.followUp = WANTS.followUp.test(text);
      facts.impossible = WANTS.impossible.test(text);
    }
    if (!answersPlace) facts.date = findDate(text) || (answersDate ? facts.date : null);
    if (!/^[\d\s-]*$/.test(text)) facts.language = answersPlace || answersDate ? facts.language || findLanguage(text) : findLanguage(text);
    facts.severity = findSeverity(text);
    facts.pincodeNow = Boolean(pincode);
    facts.understood = Boolean(issue || pincode || answersPlace || answersDate || facts.letter || facts.followUp || facts.impossible);
    asked = '';
  }
  facts.language ||= 'en';
  return facts;
}

function frontDesk({ messages, has, results }) {
  const facts = readChat(messages);
  const words = GUIDE[facts.language];
  const { issue, language, pincode, severity } = facts;
  if (facts.impossible && !facts.letter && !facts.followUp) return say(words.cannot);
  if (!facts.understood) return say(words.askIssue);
  if (!issue) {
    if (facts.pincodeNow && !results.has('place_finder')) return call('place_finder', { request: note({ pincode, language }) });
    return say([results.get('place_finder'), words.askIssue].filter(Boolean).join('\n\n'));
  }
  if (facts.letter && !facts.place && !pincode) return say(words.askPlace);
  if (facts.followUp && !facts.date) return say(words.askDate);

  const steps = [
    facts.pincodeNow && ['place_finder', { pincode, language }],
    !facts.letter && !facts.followUp && ['office_finder', { issue, language }],
    facts.letter && ['letter_writer', { issue, language, place: facts.place, pincode, problem: facts.problem }],
    facts.followUp && ['follow_up', { issue, language, severity, date: facts.date }],
  ].filter(Boolean);
  const next = steps.find(([tool]) => has(tool) && !results.has(tool));
  if (next) return call(next[0], { request: note(next[1]) });
  const answers = steps.map(([tool]) => results.get(tool)).filter(Boolean);
  // Only this page has a place for a letter. Another site's visitor is not looking at it.
  if (!facts.letter && !facts.followUp && has('website_get_desk')) answers.push(words.offerLetter);
  if (facts.impossible) answers.push(words.cannot);
  return say(answers.join('\n\n'));
}

const levelOf = (office, language) => TEXT[language].levels[office.level];

function placeFinder({ facts, results }) {
  const words = TEXT[facts.language];
  const found = results.has('website_find_place') ? valueOf(results.get('website_find_place')) : null;
  if (!results.has('website_find_place')) return call('website_find_place', { pincode: facts.pincode || '' });
  if (!found?.ok) return say(GUIDE[facts.language].unknownPlace);
  const districts = found.districts.join(` ${words.or} `);
  return say(`${words.district}: ${districts}${found.certain ? '' : ` (${words.unsure})`}\n${words.rule}: ${found.rule.replace(/ \([^)]*\)$/, '')}`);
}

function officeFinder({ facts, results }) {
  const words = TEXT[facts.language];
  if (!facts.issue) return say(GUIDE[facts.language].askIssue);
  if (!results.has('website_find_office')) return call('website_find_office', { issue: facts.issue });
  const office = valueOf(results.get('website_find_office'));
  if (!office?.ok) return say(GUIDE[facts.language].failed);
  return say([
    office.urgent && words.urgent,
    `${words.office}: ${office.office} (${levelOf(office, facts.language)})`,
    `${words.rule}: ${office.rules[0].split('/').at(-1)}`,
  ].filter(Boolean).join('\n'));
}

function letterWriter({ facts, has, results }) {
  const guide = GUIDE[facts.language];
  if (!facts.issue) return say(guide.askIssue);
  if (!results.has('website_find_office')) return call('website_find_office', { issue: facts.issue });
  const office = valueOf(results.get('website_find_office'));
  if (!office?.ok) return say(guide.failed);
  const letter = formLetter({
    language: facts.language,
    issue: facts.issue,
    place: facts.place || `${guide.pincode} ${facts.pincode}`,
    // The pincode is often part of the place already.
    pincode: facts.place && !latinDigits(facts.place).replace(/\s/g, '').includes(facts.pincode) ? facts.pincode : '',
    problem: facts.problem || ISSUE_NAMES[facts.language][facts.issue],
    office: office.office,
    reportedOn: todayInIndia(),
  });
  if (!has('website_put_letter_on_page')) return say(`${letter.whatsapp}\n\n${letter.emailSubject}\n\n${letter.emailBody}`);
  if (!results.has('website_put_letter_on_page')) {
    return call('website_put_letter_on_page', { issue: facts.issue, language: facts.language, ...letter });
  }
  if (!valueOf(results.get('website_put_letter_on_page'))?.ok) return say(guide.failed);
  return say(`${TEXT[facts.language].office}: ${office.office} (${levelOf(office, facts.language)})\n${guide.letterReady}`);
}

function followUp({ facts, results }) {
  const words = TEXT[facts.language];
  const guide = GUIDE[facts.language];
  if (!facts.issue) return say(guide.askIssue);
  if (!facts.date) return say(guide.askDate);
  if (!results.has('website_plan_follow_up')) {
    const severity = SEVERITIES.includes(facts.severity) ? facts.severity : 'medium';
    return call('website_plan_follow_up', { issue: facts.issue, severity, reportedOn: facts.date });
  }
  const plan = valueOf(results.get('website_plan_follow_up'));
  if (!plan?.ok) return say(guide.askDate);
  return say([
    `${words.actBy}: ${plan.actBy.label}. ${plan.overdue ? guide.overdue : guide.notYet}`,
    plan.next && `${words.next}: ${plan.next.authority}`,
    words.target,
  ].filter(Boolean).join('\n'));
}

/** The demo residents' site, which asks VishwaGuru's desk through a consent card. */
function residents({ messages, tools, results }) {
  if (!results.has('website_get_notices')) return call('website_get_notices', {});
  const board = valueOf(results.get('website_get_notices'));
  const question = asText(messages.findLast((message) => message.role === 'user').content);
  const list = (board?.notices || []).map((item) => `- ${item.title}`).join('\n');
  const issue = findIssue(question);
  if (/\bbook|\bhall/i.test(question)) return say('This site cannot book the hall, change a notice or send a complaint.');
  if (!issue || !/who|office|responsible|complain|fix|follow/i.test(question)) return say(`On the notice board:\n${list}`);
  const notice = board.notices.find((item) => findIssue(`${item.title} ${item.detail}`) === issue);
  const partner = tools.find((name) => !name.startsWith('website_') && name !== 'render_cruse');
  if (partner && !results.has(partner)) {
    return call(partner, { request: `Which office is responsible for this: ${ISSUE_NAMES.en[issue]}${notice ? `, pincode ${notice.pincode}` : ''}?` });
  }
  const reply = results.get(partner) || '';
  if (!reply || /declined|^Skipped|^Error/i.test(reply)) return say(`VishwaGuru was not asked, so I can't say which office it is. You can ask there yourself: ${board.vishwaguruPage}`);
  return say(`${notice ? `The notice: ${notice.title}.\n\n` : ''}VishwaGuru's agents answered:\n${reply}\n\nIts own page writes the complaint: ${board.vishwaguruPage}`);
}

/** The next step of whichever agent is asking: {tool, args} or {text}. */
export function guideStep({ messages, tools = [] }) {
  const names = tools.map((tool) => tool.function.name);
  const has = (name) => names.includes(name);
  const results = resultsOf(messages);
  if (has('website_get_notices')) return residents({ messages, tools: names, results });
  if (has('letter_writer')) return frontDesk({ messages, has, results });
  const facts = readNote(asText(messages.findLast((message) => message.role === 'user')?.content));
  const input = { facts, has, results };
  const job = messages.filter((message) => message.role === 'system').map((message) => asText(message.content)).join('\n');
  if (/You write complaints/.test(job)) return letterWriter(input);
  if (/You plan follow-ups/.test(job)) return followUp(input);
  if (/You find where a place is/.test(job)) return placeFinder(input);
  if (/You pick the responsible office/.test(job)) return officeFinder(input);
  return say(GUIDE[facts.language].needsModel);
}

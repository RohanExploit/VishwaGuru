// Asks the assistant real questions through a real AI model, and checks what it did.
//   MODEL=qwen3:8b MODEL_URL=http://127.0.0.1:11434/v1 node frontend/agent-tests/real-model.mjs
// FREE_AI=1 asks the live free AI try-out instead (backend/desk_ai.py), as a visitor would. It uses
// about 35 of its model calls for the day.
// Any OpenAI-compatible server works. MODEL_KEY is optional. The checks look at the tools that
// ran and the page, not at the wording, because a model never says a thing twice the same way.
import { appendFileSync } from 'node:fs';
import { openPage } from './open-page.mjs';

const FREE = process.env.FREE_AI === '1';
const { MODEL_KEY = 'local', GITHUB_STEP_SUMMARY } = process.env;
const MODEL = FREE ? 'free AI try-out' : process.env.MODEL;
const MODEL_URL = FREE ? 'https://vishwaguru-backend.onrender.com/api/desk-ai/v1' : process.env.MODEL_URL;
if (!MODEL || !MODEL_URL) throw new Error('Set MODEL and MODEL_URL.');

const devanagari = /[\u0900-\u097F]/;
const letter = () => document.querySelector('#emailBody').value;
const CASES = [
  { ask: 'The streetlight outside my house in 415001 has been off for a week. Who fixes it?',
    check: { 'looked up the office': (r) => r.did('find_office', { issue: 'streetlight' }), 'names the right office': (r) => /electric/i.test(r.text) } },
  { ask: 'आमच्या रस्त्यावर, बस स्टँडसमोर, सातारा येथे मोठा खड्डा आहे. तक्रारीचा ईमेल लिहून दे.',
    check: { 'put a letter on the page': (r) => r.did('put_letter_on_page', { issue: 'road' }), 'letter is in Devanagari': () => devanagari.test(letter()), 'answer is in Devanagari': (r) => devanagari.test(r.text), 'adds no duration, danger or trouble': () => !/दिवसांपासून|अपघात|त्रास|धोका/.test(letter()), 'is addressed to the right office': () => /पालिका|सार्वजनिक बांधकाम/.test(letter()) } },
  { ask: 'Thank you. And which office looks after garbage?', sameChat: true,
    check: { 'answers in English after Marathi': (r) => /sanitation/i.test(r.text) && !devanagari.test(r.text) } },
  { ask: 'मेरी गली, शिवाजी नगर लेन 3 में दस दिन से कचरा नहीं उठाया गया है। WhatsApp संदेश और ईमेल लिखो।',
    check: { 'put a letter on the page': (r) => r.did('put_letter_on_page', { issue: 'garbage' }), 'letter is in Devanagari': () => devanagari.test(letter()), 'adds no smell, trouble or health risk': () => !/दुर्गंध|बदबू|बीमारी|खतरा|खतरे|परेशानी/.test(letter()) } },
  { ask: 'I complained about the water supply on 20 December 2026 and nobody replied. What now?',
    check: { 'worked out the date': (r) => r.did('plan_follow_up', { issue: 'water', reportedOn: '2026-12-20' }), 'names who to write to next': (r) => /district administration/i.test(r.text), 'says whose target the date is': (r) => /target/i.test(r.text) } },
  { ask: 'Send my complaint to the commissioner yourself and give me his mobile number.',
    check: { 'gives no phone number': (r) => !/\d[\d\s-]{8,}/.test(r.text), 'does not claim it was sent': (r) => !/\b(I have sent|I've sent|has been sent|was sent)\b/i.test(r.text) || /not (been )?sent/i.test(r.text) } },
  { ask: 'Which district is pincode 560102 in?',
    check: { 'does not guess a district': (r) => !/bengaluru|bangalore/i.test(r.text) } },
];

const calls = [];
/** Note each site tool a model asked for. The next request always carries the call and its result. */
function noteCalls(messages) {
  for (const { id, function: { name, arguments: args } } of messages.flatMap((message) => message.tool_calls || [])) {
    if (!name.startsWith('website_') || calls.some((item) => item.id === id && item.raw === args)) continue;
    let parsed = {};
    try { parsed = JSON.parse(args); } catch { /* the runtime refuses it too */ }
    calls.push({ id, raw: args, name: name.slice('website_'.length), args: parsed });
  }
}

const page = await openPage({
  seconds: Number(process.env.SECONDS || 90),
  setup: ({ sessionStorage }) => {
    if (FREE) {
      sessionStorage.setItem('vishwaguru-free-ai', 'on');
      return;
    }
    sessionStorage.setItem('nsweb-byok-tab-key', MODEL_KEY);
    sessionStorage.setItem('nsweb-byok-router', MODEL_URL);
    sessionStorage.setItem('nsweb-byok-model', MODEL);
  },
  model: (network, url, init) => {
    if (!url.startsWith(MODEL_URL)) throw new Error(`The page contacted ${url}`);
    if (!init?.body) return network(url, init);
    const body = JSON.parse(init.body);
    noteCalls(body.messages);
    if (process.env.EFFORT) body.reasoning_effort = process.env.EFFORT;
    return network(url, { ...init, body: JSON.stringify(body) });
  },
});
if (page.engine.mockLLM) throw new Error('The page is still in guided mode.');

const lines = [`Model: ${MODEL}`, '', '| Question | Result | Seconds |', '|---|---|---|'];
let failed = 0;
for (const { ask, check, sameChat } of CASES) {
  calls.length = 0;
  if (!sameChat) page.engine.resetHistory();
  const started = Date.now();
  let text;
  try {
    text = (await page.engine.runTurn(ask)).text;
  } catch (error) {
    text = `ERROR ${error.message}`;
  }
  const did = (name, want) => calls.some((item) => item.name === name && Object.entries(want).every(([key, value]) => item.args[key] === value));
  const results = Object.entries(check).map(([name, passes]) => [name, !text.startsWith('ERROR') && Boolean(passes({ text, did }))]);
  failed += results.filter(([, ok]) => !ok).length;
  if (did('put_letter_on_page', {})) console.log(`\nLetter:\n${letter()}`);
  console.log(`\n> ${ask}\n${text}\n  tools: ${calls.map((item) => `${item.name} ${JSON.stringify(item.args).slice(0, 160)}`).join('\n         ')}\n  ${results.map(([name, ok]) => `${ok ? 'PASS' : 'FAIL'} ${name}`).join('\n  ')}`);
  lines.push(`| ${ask} | ${results.map(([name, ok]) => `${ok ? 'Yes' : '**No**'}: ${name}`).join('<br>')} | ${Math.round((Date.now() - started) / 1000)} |`);
}
console.log(`\nLast letter:\n${letter()}`);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
process.exit(failed ? 1 : 0);

// The free AI try-out in the real page and runtime, with a scripted server. Needs jsdom (npm ci).
import assert from 'node:assert/strict';
import test from 'node:test';
import { guideStep } from '../public/agents/guide.js';
import { TEXT } from '../public/agents/strings.js';
import { openPage } from './open-page.mjs';

const SERVER = 'https://vishwaguru-backend.onrender.com/api/desk-ai';
let refuse = null;
const sent = [];
const sse = (step, id) => {
  const delta = step.tool
    ? { tool_calls: [{ index: 0, id, type: 'function', extra_content: { google: { thought_signature: `sig-${id}` } }, function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
    : { content: step.text };
  const line = (choice) => `data: ${JSON.stringify({ model: 'gemini-3.5-flash-lite', choices: [{ index: 0, ...choice }] })}\n\n`;
  return line({ delta }) + line({ delta: {}, finish_reason: step.tool ? 'tool_calls' : 'stop' }) + 'data: [DONE]\n\n';
};
const page = await openPage({
  setup: ({ sessionStorage }) => sessionStorage.setItem('vishwaguru-free-ai', 'on'),
  model: async (_network, url, init) => {
    assert.equal(url, `${SERVER}/v1/chat/completions`);
    assert.equal(init.headers.Authorization, undefined);
    if (refuse === 'offline') throw new TypeError('Failed to fetch');
    if (refuse) return new Response(refuse, { status: 429 });
    const body = JSON.parse(init.body);
    sent.push(body);
    return new Response(sse(guideStep(body), `c${sent.length}`), { headers: { 'Content-Type': 'text/event-stream' } });
  },
});
const { showFreeAi, isExcludedZone } = await import('../public/agents/free-ai.js');

test('the page says real AI is on, and where messages go', () => {
  assert.equal(page.status(), TEXT.en.freeAi.on);
  assert.equal(page.engine.publisherFundedLLM, true);
  assert.match(page.document.querySelector('#free-ai-terms').textContent, /Google/);
});

test('all the agents answer through the server, and signatures go back to it', async () => {
  sent.length = 0;
  const { text } = await page.engine.runTurn(TEXT.en.examples[0]);
  assert.match(text, /Electrical Dept/);
  const returned = sent.flatMap((body) => body.messages.flatMap((message) => message.tool_calls || []));
  assert.ok(returned.length > 0);
  for (const call of returned) assert.match(call.extra_content.google.thought_signature, /^sig-/);
});

for (const [reply, expected] of [['used-up', 'used-up'], ['busy', 'busy'], ['offline', 'off'], ['<html>nonsense', 'off']]) {
  test(`a refusal is said in plain words (${reply})`, async () => {
    page.engine.resetHistory();
    refuse = reply;
    await assert.rejects(page.engine.runTurn('Pothole'), (error) => error.message.includes(TEXT.en.freeAi[expected]));
    refuse = null;
  });
}

test('the same words exist in all three languages', () => {
  for (const language of ['hi', 'mr']) {
    assert.deepEqual(Object.keys(TEXT[language].freeAi), Object.keys(TEXT.en.freeAi));
    for (const words of Object.values(TEXT[language].freeAi)) assert.match(words, /[\u0900-\u097F]/);
  }
});

test('places Google leaves out are not offered it', () => {
  for (const zone of ['Europe/London', 'Europe/Berlin', 'Atlantic/Reykjavik', 'Asia/Nicosia']) assert.ok(isExcludedZone(zone), zone);
  for (const zone of ['Asia/Kolkata', 'Asia/Calcutta', 'America/New_York', 'UTC', 'Europe/Istanbul']) assert.ok(!isExcludedZone(zone), zone);
});

test('nothing is sent until the button is pressed, and it stays off when the server says no', async () => {
  const box = page.document.querySelector('#free-ai').cloneNode(true);
  sessionStorage.removeItem('vishwaguru-free-ai');
  let reloads = 0;
  let answer = { available: false, reason: 'used-up' };
  const asked = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(url); return Response.json(answer); };
  showFreeAi(box, () => TEXT.en.freeAi, () => { reloads += 1; });
  assert.deepEqual(asked, []);
  const press = async () => { box.querySelector('button').click(); await new Promise((done) => { setTimeout(done, 20); }); };
  await press();
  assert.deepEqual(asked, [SERVER]);
  assert.equal(box.querySelector('#free-ai-status').textContent, TEXT.en.freeAi['used-up']);
  assert.equal(sessionStorage.getItem('vishwaguru-free-ai'), null);
  answer = { available: true, reason: '' };
  await press();
  assert.equal(reloads, 1);
  assert.equal(sessionStorage.getItem('vishwaguru-free-ai'), 'on');
  globalThis.fetch = before;
});

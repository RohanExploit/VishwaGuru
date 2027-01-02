// Uses both sites in a real Chrome, in guided mode, as a visitor would: no AI and no key.
//   node frontend/agent-tests/browser.mjs shots
// DESK and SITE choose the addresses. The defaults are the local ones in docs/CIVIC_DESK.md.
// Needs playwright-core and Chrome. Saves pictures and a screen recording in the folder given.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { guideStep } from '../public/agents/guide.js';

const DESK = process.env.DESK || 'http://127.0.0.1:8080/';
const SITE = process.env.SITE || 'http://localhost:8081/';
const folder = process.argv[2] || 'shots';
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const size = { width: 1280, height: 720 };

async function open(address, options = {}) {
  const context = await browser.newContext({ viewport: size, locale: 'en-IN', timezoneId: 'Asia/Kolkata', ...options });
  const page = await context.newPage();
  const problems = [];
  const requests = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(message.text()); });
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(address, { timeout: 90000 });
  await page.locator('#examples button').first().waitFor({ timeout: 30000 });
  return { context, page, problems, requests };
}
const shot = (page, name) => page.screenshot({ path: `${folder}/${name}.png` });
const lastAnswer = (page, text) => page.locator('#ns-msgs .ns-msg.bot', { hasText: text }).last().waitFor({ timeout: 20000 });
async function checkWidth(page, name) {
  const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert.ok(content <= screen, `${name} is ${content} wide on a ${screen} screen`);
}

// 1. The desk, in English and Marathi, with a recording.
{
  const { context, page, problems, requests } = await open(DESK, { recordVideo: { dir: folder, size } });
  await shot(page, '1-desk-start');
  await page.locator('#examples button').first().click();
  await lastAnswer(page, 'Electrical Dept');
  await page.locator('#assistant').scrollIntoViewIfNeeded();
  await shot(page, '2-office-and-rule');
  await page.selectOption('#language', 'mr');
  await page.locator('#examples button').nth(1).click();
  await lastAnswer(page, 'नेमके कुठे');
  await page.fill('#ns-input', 'बस स्टँडसमोर, सातारा');
  await page.click('#ns-send');
  await lastAnswer(page, 'तुमचे पत्र');
  await shot(page, '3-marathi-chat');
  assert.match(await page.inputValue('#emailBody'), /बस स्टँडसमोर, सातारा/);
  await page.locator('#letter-title').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('#letter-title').scrollIntoView());
  await shot(page, '4-marathi-letter');
  await page.waitForTimeout(1000);
  const away = requests.filter((url) => new URL(url).origin !== new URL(DESK).origin && !url.startsWith('data:') && !url.startsWith('blob:'));
  assert.deepEqual(away, [], 'guided mode contacted another address');
  assert.deepEqual(problems, []);
  await context.close();
  console.log('PASS the desk answers, writes a Marathi letter and contacts nobody');
}

// 2. The desk on a phone.
{
  const { context, page } = await open(DESK, { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await checkWidth(page, 'the desk');
  await page.locator('#examples button').first().click();
  await lastAnswer(page, 'Electrical Dept');
  await checkWidth(page, 'the desk after an answer');
  await page.locator('#ns-msgs').scrollIntoViewIfNeeded();
  await shot(page, '5-phone');
  await context.close();
  console.log('PASS the desk fits a phone');
}

// 2b. The free AI try-out, with a scripted server in place of ours and Google's.
if (new URL(DESK).hostname === '127.0.0.1') {
  const { context, page, problems, requests } = await open(DESK);
  const server = 'https://vishwaguru-backend.onrender.com/api/desk-ai';
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
  let asked = 0;
  await page.route(`${server}**`, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fulfill({ headers, json: { available: true, reason: '' } });
    asked += 1;
    const step = guideStep(request.postDataJSON());
    const delta = step.tool
      ? { tool_calls: [{ index: 0, id: `c${asked}`, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
      : { content: step.text };
    const line = (choice) => `data: ${JSON.stringify({ model: 'scripted', choices: [{ index: 0, ...choice }] })}\n\n`;
    return route.fulfill({
      headers: { ...headers, 'Content-Type': 'text/event-stream' },
      body: `${line({ delta })}${line({ delta: {}, finish_reason: step.tool ? 'tool_calls' : 'stop' })}data: [DONE]\n\n`,
    });
  });
  const ours = () => requests.filter((url) => url.startsWith(server));
  await page.locator('#free-ai-switch').waitFor();
  assert.deepEqual(ours(), [], 'the server was contacted before the visitor asked for it');
  await page.locator('#free-ai').scrollIntoViewIfNeeded();
  await shot(page, '8-free-ai-offer');
  await page.click('#free-ai-switch');
  await page.getByText('Real AI is on').waitFor({ timeout: 20000 });
  await page.locator('#examples button').first().click();
  await lastAnswer(page, 'Electrical Dept');
  assert.ok(asked >= 5, 'the agents did not use the server');
  await page.locator('#assistant').scrollIntoViewIfNeeded();
  await shot(page, '9-free-ai-on');
  await page.setViewportSize({ width: 375, height: 740 });
  await checkWidth(page, 'the desk with free AI');
  await shot(page, '10-free-ai-phone');
  await page.click('#free-ai-switch');
  await page.getByText('You are in guided mode').waitFor({ timeout: 20000 });
  assert.deepEqual(problems, []);
  await context.close();
  console.log('PASS the free AI starts only on request, answers, and switches off again');
}

// 3. The residents' site asks the desk, only after the visitor allows it.
for (const [answer, expected] of [['decline', 'was not asked'], ['allow', 'Jal Board']]) {
  const { context, page, problems, requests } = await open(SITE, answer === 'allow' ? { recordVideo: { dir: folder, size } } : {});
  const toDesk = () => requests.filter((url) => new URL(url).origin === new URL(DESK).origin);
  await page.locator('#examples button').nth(1).click();
  const card = page.locator('.ns-consent').last();
  await card.locator('button[data-d]').first().waitFor({ timeout: 20000 });
  assert.deepEqual(toDesk(), [], 'the desk was contacted before the visitor agreed');
  await card.scrollIntoViewIfNeeded();
  if (answer === 'allow') await shot(page, '6-residents-consent');
  await card.locator(`button[data-d="${answer}"]`).click();
  await lastAnswer(page, expected);
  assert.equal(toDesk().length > 0, answer === 'allow');
  if (answer === 'allow') await shot(page, '7-residents-answer');
  await checkWidth(page, "the residents' site");
  await page.waitForTimeout(1000);
  assert.deepEqual(problems, []);
  await context.close();
  console.log(`PASS the residents' site, visitor's choice: ${answer}`);
}
await browser.close();

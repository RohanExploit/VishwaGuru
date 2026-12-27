// Records the demo video: a real visit to both sites in Chrome, with captions, in guided mode.
//   DESK=https://... SITE=https://... node frontend/agent-tests/record-demo.mjs folder
// It saves one .webm. The sites are the ones at those addresses, and nothing is sped up.
import { chromium } from 'playwright-core';

const DESK = process.env.DESK || 'http://127.0.0.1:8080/';
const SITE = process.env.SITE || 'http://localhost:8081/';
const size = { width: 1280, height: 720 };
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: size, locale: 'en-IN', timezoneId: 'Asia/Kolkata', recordVideo: { dir: process.argv[2] || 'video', size } });

// A caption bar and a visible pointer, drawn over the page. The sites themselves are unchanged.
await context.addInitScript(() => {
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      body { padding-bottom: 110px !important; }
      #cap { position: fixed; inset: auto 0 0 0; z-index: 99999; min-height: 92px; display: flex; align-items: center; justify-content: center; padding: 12px 60px; background: #111827; color: #fff; font: 600 25px/1.35 "Noto Sans", system-ui, sans-serif; text-align: center; }
      #dot { position: fixed; z-index: 99998; left: -40px; top: -40px; width: 26px; height: 26px; margin: -13px; border-radius: 50%; background: #f59e0b99; border: 2px solid #b45309; pointer-events: none; }
      #dot.down { background: #b45309; }`;
    const cap = Object.assign(document.createElement('div'), { id: 'cap' });
    const dot = Object.assign(document.createElement('div'), { id: 'dot' });
    document.head.append(style);
    document.body.append(cap, dot);
    addEventListener('mousemove', (event) => { dot.style.left = `${event.clientX}px`; dot.style.top = `${event.clientY}px`; }, true);
    addEventListener('mousedown', () => dot.classList.add('down'), true);
    addEventListener('mouseup', () => setTimeout(() => dot.classList.remove('down'), 250), true);
  });
});

const page = await context.newPage();
const started = Date.now();
const say = async (text, seconds = 0) => {
  await page.evaluate((words) => { document.querySelector('#cap').textContent = words; }, text);
  await wait(seconds * 1000);
};
/** Move the pointer to something, as a person would, then press it. */
async function press(target) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.mouse.move(box.x + Math.min(box.width / 2, 200), box.y + box.height / 2, { steps: 25 });
  await wait(350);
  await target.click({ position: { x: Math.min(box.width / 2, 200), y: box.height / 2 } });
}
const scrollTo = (selector, offset = 16) => page.evaluate(([where, gap]) => {
  scrollTo({ top: document.querySelector(where).getBoundingClientRect().top + scrollY - gap, behavior: 'smooth' });
}, [selector, offset]);
const answer = (text) => page.locator('#ns-msgs .ns-msg.bot', { hasText: text }).last().waitFor({ timeout: 30000 });
async function open(address) {
  await page.goto(address, { timeout: 90000 });
  await page.locator('#examples button').first().waitFor({ timeout: 30000 });
}

await open(DESK);
await say('A streetlight on my road has been off for a week. Who do I complain to?', 5);
await say('The corporation? The electricity company? PWD? Most people stop right there.', 5);
await scrollTo('#agents');
await say('VishwaGuru has five agents that run in your browser. No sign-in and no key.', 4.5);
await press(page.locator('#examples button').first());
await say('One finds the district. One finds the office.');
await answer('Electrical Dept');
await wait(3500);
await say('It shows the rule it used. If there is no rule, it says it doesn\'t know.', 6);

await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' }));
await wait(700);
await say('It speaks Hindi and Marathi too.');
await page.selectOption('#language', 'mr');
await wait(2500);
await scrollTo('#agents');
await wait(700);
await say('In Marathi: "There is a big pothole on our road. Write a complaint."');
await press(page.locator('#examples button').nth(1));
await answer('नेमके कुठे');
await wait(3000);
await say('It asks exactly where. I answer: in front of the bus stand, Satara.');
await page.locator('#ns-input').pressSequentially('बस स्टँडसमोर, सातारा', { delay: 90 });
await wait(800);
await press(page.locator('#ns-send'));
await answer('तुमचे पत्र');
await wait(2000);
await scrollTo('#letter-title', 24);
await say('The letter writer puts a WhatsApp message and an email on the page.', 5.5);
await say('It can\'t send anything. I read it, change it and send it myself.', 5.5);

await open(SITE);
await say('This is a different website: a made-up residents\' group, at its own address.', 5.5);
await scrollTo('#examples', 60);
await say('Its agent knows the notice board, but not the government offices.', 4.5);
await press(page.locator('#examples button').nth(1));
await page.locator('.ns-consent button[data-d="allow"]').waitFor({ timeout: 30000 });
await say('So it asks VishwaGuru\'s agents. First, I see exactly what it wants to send.', 6);
await press(page.locator('.ns-consent button[data-d="allow"]'));
await say('I allow it...');
await answer('Jal Board');
await wait(500);
await say('...and the right office comes back. If I decline, VishwaGuru is never contacted.', 6.5);

await open(DESK);
await scrollTo('#assistant');
await say('Want to talk freely? Connect any AI model. Your key stays in your browser.', 5);
await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' }));
await say('Any housing society, college or news site can use this desk.', 4);
await say('VishwaGuru. Every complaint finds its office.  Open source, by Rohan Gaikwad.', 5);

console.log(`The visit took ${Math.round((Date.now() - started) / 1000)} seconds`);
await context.close();
await browser.close();

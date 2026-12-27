// Guided mode: the real page, the real agent runtime and no AI model. Needs jsdom (npm ci).
import assert from 'node:assert/strict';
import test from 'node:test';
import { findDate, findIssue, findLanguage } from '../public/agents/guide.js';
import { todayInIndia } from '../public/agents/civic-rules.js';
import { GUIDE, TEXT } from '../public/agents/strings.js';
import { openPage } from './open-page.mjs';

// openPage throws if the page contacts any other address, so this also shows nothing leaves it.
const page = await openPage();
const ask = async (text) => (await page.engine.runTurn(text)).text;
const fresh = () => page.engine.resetHistory();
const box = (id) => page.document.querySelector(`#${id}`).value;

test('the page starts in guided mode and says so', () => {
  assert.equal(page.status(), TEXT.en.guided);
});

test('it finds the district and the office, with the rules', async () => {
  fresh();
  const answer = await ask(TEXT.en.examples[0]);
  assert.match(answer, /Satara \(please check this\)/);
  assert.match(answer, /Municipal Corporation \(Electrical Dept\)/);
  assert.match(answer, /responsibility_map\.json > streetlight/);
  const states = [...page.document.querySelectorAll('#agents li')].map((item) => item.className);
  assert.deepEqual(states, ['answered', 'answered', 'answered', '', '']);
});

test('a pincode in the place appears once in the letter', async () => {
  fresh();
  await ask(TEXT.en.examples[1]);
  await ask('Opposite the bus stand, Satara 415001');
  assert.equal(box('whatsapp').match(/415001/g).length, 1);
});

for (const [language, place, office] of [['en', 'Near the bus stand, Satara', /PWD/], ['hi', 'शिवाजी चौक के पास', /Sanitation/], ['mr', 'बस स्टँडसमोर, सातारा', /PWD/]]) {
  test(`it asks for the place, then writes the letter (${language})`, async () => {
    fresh();
    const words = GUIDE[language];
    assert.equal(await ask(TEXT[language].examples[1]), words.askPlace);
    const answer = await ask(place);
    assert.match(answer, office);
    assert.ok(answer.includes(words.letterReady));
    assert.ok(box('emailBody').includes(place));
    assert.ok(box('whatsapp').includes(place));
    assert.doesNotMatch(box('emailBody'), /Write a complaint|शिकायत लिखो|लिहून दे/);
  });
  test(`it plans the follow-up from the date (${language})`, async () => {
    fresh();
    const answer = await ask(TEXT[language].examples[2]);
    assert.match(answer, /22 Dec/);
    assert.match(answer, /Maharashtra District Administration/);
    assert.ok(answer.includes(TEXT[language].target));
  });
  test(`every example names its problem in its own language (${language})`, () => {
    for (const question of TEXT[language].examples) {
      assert.equal(findLanguage(question), language, question);
      assert.ok(findIssue(question), question);
    }
  });
}

test('it asks when it does not understand, and does not repeat an old answer', async () => {
  fresh();
  await ask(TEXT.en.examples[0]);
  assert.equal(await ask('hello'), GUIDE.en.askIssue);
});

test('it says what the desk cannot do', async () => {
  fresh();
  assert.equal(await ask('Send my complaint to the commissioner and share the mobile number.'), GUIDE.en.cannot);
});

test('it does not guess an unknown pincode', async () => {
  fresh();
  assert.match(await ask('No water in 560102. Who is responsible?'), /don't know where this pincode is/);
});

test('it shows the emergency line for a safety problem', async () => {
  fresh();
  assert.match(await ask('A man is harassing women near the college gate'), /112/);
});

test('dates never land after today', () => {
  assert.equal(findDate('on 20 December', '2026-12-27'), '2026-12-20');
  assert.equal(findDate('on 30 December', '2026-12-27'), '2025-12-30');
  assert.equal(findDate('२० डिसेंबर', '2027-01-05'), '2026-12-20');
  assert.equal(findDate('Dec 3', '2026-12-27'), '2026-12-03');
  assert.equal(findDate('yesterday', '2027-01-01'), '2026-12-31');
  assert.equal(findDate('in 10 minutes', todayInIndia()), null);
});

test('an example button puts the question in the chat and sends it', async () => {
  fresh();
  page.document.querySelector('#examples button').click();
  await new Promise((done) => { setTimeout(done, 3000); });
  assert.match(page.document.querySelector('#ns-msgs').textContent, /Electrical Dept/);
});

test.after(() => { setTimeout(() => process.exit(), 100).unref(); });

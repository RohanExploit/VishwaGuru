// Tests for the civic desk. They use only Node:
//   node --test "frontend/agent-tests/*.test.mjs"
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildData, render } from '../scripts/build-agent-data.mjs';
import { ACTIONS } from '../public/agents/action-definitions.js';
import { CALLERS, registerActions as registerShared } from '../public/agents/bridge/bridge-actions.js';
import {
  checkLetter, findOffice, findPlace, ISSUE_IDS, LANGUAGES, planFollowUp, SEVERITIES, todayInIndia,
} from '../public/agents/civic-rules.js';
import { formLetter, ISSUE_NAMES, TEXT } from '../public/agents/strings.js';

const AGENTS = new URL('../public/agents/', import.meta.url);
const DEMO = new URL('../../demo/shanti-nagar-residents/', import.meta.url);
const read = (name, base = AGENTS) => readFileSync(new URL(name, base), 'utf8');
const NOON = new Date('2026-12-26T06:30:00Z'); // noon in India

test('the data file matches the backend rules', () => {
  assert.equal(read('civic-data.js'), render(buildData()));
});

test('a listed pincode gives one certain district', () => {
  const place = findPlace({ pincode: '411 001' });
  assert.deepEqual([place.ok, place.districts, place.certain], [true, ['Pune'], true]);
});

test('a pincode in a range is not certain, at both ends of the range', () => {
  for (const pincode of ['415001', '415539']) {
    const place = findPlace({ pincode });
    assert.deepEqual([place.districts, place.certain], [['Satara'], false]);
  }
});

test('a pincode in two ranges returns both districts', () => {
  assert.deepEqual(findPlace({ pincode: '413520' }).districts, ['Latur', 'Osmanabad']);
});

test('a pincode outside the data, or not a pincode, is refused', () => {
  assert.match(findPlace({ pincode: '560102' }).reason, /don't know/);
  for (const pincode of ['', '41500', '4150011', '015001', 'abcdef', undefined]) {
    assert.equal(findPlace({ pincode }).ok, false, String(pincode));
  }
});

test('each issue gives its office and the rules that picked it', () => {
  const road = findOffice({ issue: 'road' });
  assert.equal(road.office, 'Municipal Corporation / PWD');
  assert.equal(road.level, 'local');
  assert.deepEqual(road.rules, ['data/responsibility_map.json > road', 'backend/grievance_rules.json > categories.infrastructure']);
  assert.match(findOffice({ issue: 'women_safety' }).urgent, /112/);
  for (const issue of ISSUE_IDS) assert.equal(findOffice({ issue }).ok, true, issue);
  assert.equal(findOffice({ issue: 'passport' }).ok, false);
});

test('the date to ask again follows the severity', () => {
  const dates = { critical: '2026-12-21', high: '2026-12-22', medium: '2026-12-22', low: '2026-12-24' };
  for (const [severity, date] of Object.entries(dates)) {
    const plan = planFollowUp({ issue: 'water', severity, reportedOn: '2026-12-20' }, NOON);
    assert.equal(plan.actBy.date, date, severity);
    assert.equal(plan.overdue, true);
  }
});

test('a complaint is overdue only after the date has passed', () => {
  const plan = (reportedOn) => planFollowUp({ issue: 'water', severity: 'medium', reportedOn }, NOON);
  assert.equal(plan('2026-12-23').overdue, true);
  assert.equal(plan('2026-12-24').overdue, false);
});

test('the next authority is one level up', () => {
  const next = (issue) => planFollowUp({ issue, severity: 'low', reportedOn: '2026-12-26' }, NOON).next.authority;
  assert.equal(next('road'), 'Maharashtra District Administration');
  assert.equal(next('health'), 'Maharashtra State Government');
  assert.equal(next('revenue'), 'Government of India');
});

test('a future date, a date that does not exist and an unknown severity are refused', () => {
  for (const change of [{ reportedOn: '2026-12-27' }, { reportedOn: '2026-02-30' }, { reportedOn: '' }, { severity: 'huge' }, { severity: 'toString' }, { issue: 'x' }]) {
    assert.equal(planFollowUp({ issue: 'road', severity: 'low', reportedOn: '2026-12-20', ...change }, NOON).ok, false, JSON.stringify(change));
  }
});

test('today is the date in India', () => {
  assert.equal(todayInIndia(new Date('2026-12-26T18:29:00Z')), '2026-12-26');
  assert.equal(todayInIndia(new Date('2026-12-26T18:30:00Z')), '2026-12-27');
});

test('a letter takes its office from the rules and refuses blanks', () => {
  const letter = { issue: 'road', language: 'en', whatsapp: 'Hello', emailSubject: 'Pothole', emailBody: 'Please fix it.' };
  assert.equal(checkLetter({ ...letter, office: 'Anyone' }).office, 'Municipal Corporation / PWD');
  for (const change of [{ whatsapp: ' ' }, { emailBody: 'Yours, [name]' }, { emailBody: 'x'.repeat(3001) }, { emailSubject: 'a\nb' }, { language: 'ta' }, { issue: 'x' }]) {
    assert.equal(checkLetter({ ...letter, ...change }).ok, false, JSON.stringify(change).slice(0, 40));
  }
  assert.equal(checkLetter({ ...letter, emailBody: 'x'.repeat(3000) }).ok, true);
});

test("the form's own letter passes in every language, at its longest", () => {
  for (const language of LANGUAGES) {
    for (const issue of ISSUE_IDS) {
      const result = checkLetter({ issue, language, ...formLetter({
        language, issue, place: 'p'.repeat(100), problem: 'x'.repeat(500), pincode: '415001',
        office: findOffice({ issue }).office, reportedOn: '2026-12-26',
      }) });
      assert.equal(result.ok, true, `${language} ${issue}: ${result.reason}`);
    }
  }
});

test('all three languages have the same words, and the page asks for no others', () => {
  const keys = Object.keys(TEXT.en).sort();
  for (const language of LANGUAGES) {
    assert.deepEqual(Object.keys(TEXT[language]).sort(), keys);
    assert.deepEqual(Object.keys(ISSUE_NAMES[language]), ISSUE_IDS);
    for (const severity of SEVERITIES) assert.ok(TEXT[language][severity]);
  }
  for (const [, key] of read('index.html').matchAll(/data-text="([^"]+)"/g)) assert.ok(TEXT.en[key], key);
});

test('other sites get only the three look-ups, and only named sites get them', () => {
  const shared = [];
  registerShared({ register: (action) => shared.push(action) });
  assert.deepEqual(shared.map((action) => action.name), ['find_place', 'find_office', 'plan_follow_up']);
  for (const action of shared) {
    assert.equal(action.effect, 'read');
    assert.equal(action.availability, 'bridge');
    assert.equal(action.callerOrigins, CALLERS);
    // Any site may call these, so none may ever change anything.
    assert.equal(action.effect, 'read');
  }
});

// These read the source files as text. The contest toolkit's own build checks them fully.
for (const [name, base] of [['vishwaguru_civic_desk', AGENTS], ['shanti_nagar_residents', DEMO]]) {
  test(`${name}: the network, the manifest and the actions agree`, () => {
    const hocon = read(`${name}.hocon`, base);
    const manifest = JSON.parse(read('agent-manifest.json', base));
    const agents = hocon.slice(hocon.indexOf('\n    "tools": ['));
    const names = [...agents.matchAll(/\n {12}"name": "([^"]+)"/g)].map((match) => match[1]);
    const lists = [...agents.matchAll(/\n {12}"tools": (\[[^\]]*\])/g)].map((match) => JSON.parse(match[1]));
    assert.equal(names.length, lists.length);
    assert.equal(manifest.networks[0].name, name);
    assert.equal(manifest.networks[0].front_man, names[0]);
    const listed = new Set(lists.flat());
    for (const agent of names.slice(1)) assert.ok(listed.has(agent), `nobody calls ${agent}`);
    const website = [...listed].filter((tool) => tool.startsWith('website_')).map((tool) => tool.slice(8));
    assert.deepEqual(website.sort(), [...manifest.actions.agentTools].sort());
    const partners = [...listed].filter((tool) => tool.startsWith('http')).map((tool) => new URL(tool).origin);
    assert.deepEqual(manifest.allowed_peers, partners);
    const queries = JSON.parse(hocon.match(/"sample_queries": (\[[\s\S]*?\n {8}\])/)[1]);
    assert.deepEqual(manifest.networks[0].sample_queries, queries);
    // An agent may name only the website tools it lists.
    agents.split(/\n {12}"name": /).slice(1).forEach((text, index) => {
      for (const [, tool] of text.matchAll(/(website_\w+)/g)) assert.ok(lists[index].includes(tool), `${names[index]}: ${tool}`);
    });
  });
}

test('the five agents and the page offer the same actions', () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), [...JSON.parse(read('agent-manifest.json')).actions.agentTools].sort());
  for (const [key, action] of Object.entries(ACTIONS)) assert.equal(action.name, key);
  assert.equal((read('vishwaguru_civic_desk.hocon').match(/\n {12}"name": /g) || []).length, 5);
});

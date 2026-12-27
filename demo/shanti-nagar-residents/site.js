// Starts the demo site's assistant. The notice board works without it.
// Adapted from the agentify-website template in cognizant-ai-labs/agentic-web (Apache-2.0).
// These come from the civic desk: frontend/scripts/build-demo.mjs copies them into shared/.
import { showExamples } from './shared/examples.js';
import { installGuide } from './shared/guide-router.js';

const status = document.querySelector('#assistant-status');

/** Name the consent card and move focus to its title, so a stray Enter allows nothing. */
function focusConsentCard() {
  const card = [...document.querySelectorAll('#ns-msgs .ns-consent')].at(-1);
  const title = card?.querySelector('.ns-consent-title');
  if (!title) return;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', title.textContent);
  title.tabIndex = -1;
  title.focus();
}

async function start() {
  const base = new URL('./', import.meta.url).href;
  try {
    const manifest = await (await fetch(new URL('agent-manifest.json', base))).json();
    installGuide(manifest.llm_router.base_url);
    const { boot } = await import('./runtime/index.js');
    const { engine } = await boot('#agent-app', {
      originUrl: base,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', base).href,
    });
    const askVisitor = engine.onConsent;
    engine.onConsent = async (info) => {
      const answer = askVisitor(info);
      focusConsentCard();
      const decision = await answer;
      if (document.activeElement === document.body) document.querySelector('#ns-input')?.focus();
      return decision;
    };
    if (engine.mockLLM) {
      status.textContent = 'Guided mode: the agents answer from the notice board and VishwaGuru\'s rules, with no AI and no key.';
      const badge = document.querySelector('#agent-app .ns-llmbadge');
      if (badge) badge.textContent = 'Guided mode, no AI';
    }
    showExamples(document.querySelector('#examples'), 'Try one:', manifest.networks[0].sample_queries);
    if (engine.mockLLM) return;
    const ready = engine.publisherFundedLLM || (engine.byokKey && engine.byokKey !== 'demo');
    status.textContent = ready
      ? 'The assistant is connected.'
      : 'The assistant needs your AI provider key. Add it in the AI model settings below.';
  } catch (error) {
    status.textContent = 'The assistant could not load. The notice board still works.';
    console.error('The assistant did not start', error);
  }
}

await start();

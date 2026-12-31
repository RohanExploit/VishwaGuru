// Starts the assistant in the page. The form and the letter keep working if this fails.
// Adapted from the agentify-website template in cognizant-ai-labs/agentic-web (Apache-2.0).
import { desk } from './desk.js';
import { showAgents } from './agent-strip.js';
import { showExamples } from './examples.js';
import { freeAiIsOn, installFreeAi, showFreeAi } from './free-ai.js';
import { installGuide } from './guide-router.js';
import { TEXT } from './strings.js';

function needsKey(engine) {
  return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === 'demo');
}

async function start() {
  const base = new URL('./', import.meta.url).href;
  try {
    // Until the visitor connects an AI model, the manifest's default address answers here.
    const manifest = await (await fetch(new URL('agent-manifest.json', base))).json();
    installGuide(manifest.llm_router.base_url);
    if (freeAiIsOn()) installFreeAi(new URL('agent-manifest.json', base).href, () => TEXT[desk.language].freeAi);
    const { boot } = await import('./runtime/index.js');
    const { engine } = await boot('#agent-app', {
      originUrl: base,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', base).href,
    });
    if (needsKey(engine)) {
      desk.setStatus('needsKey');
      return;
    }
    desk.setStatus(engine.mockLLM ? 'guided' : engine.publisherFundedLLM ? 'freeAiOn' : 'connected');
    // A visitor who connected their own AI model doesn't need ours.
    const freeAi = engine.mockLLM || engine.publisherFundedLLM
      ? showFreeAi(document.querySelector('#free-ai'), () => TEXT[desk.language].freeAi) : () => {};
    const agents = showAgents(document.querySelector('#agents'), engine.trace, () => TEXT[desk.language].agents);
    const examples = () => showExamples(document.querySelector('#examples'), TEXT[desk.language].tryOne, TEXT[desk.language].examples);
    examples();
    document.querySelector('#language').addEventListener('change', () => { examples(); agents(); freeAi(); });
    const first = document.querySelector('#ns-msgs .ns-msg.bot');
    if (first) first.textContent = TEXT[desk.language].greeting;
  } catch (error) {
    desk.setStatus('failed');
    console.error('The assistant did not start', error);
  }
}

await start();

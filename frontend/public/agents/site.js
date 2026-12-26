// Starts the assistant in the page. The form and the letter keep working if this fails.
// Adapted from the agentify-website template in cognizant-ai-labs/agentic-web (Apache-2.0).
import { desk } from './desk.js';
import { TEXT } from './strings.js';

function needsKey(engine) {
  return !engine.mockLLM && !engine.publisherFundedLLM && (!engine.byokKey || engine.byokKey === 'demo');
}

async function start() {
  const base = new URL('./', import.meta.url).href;
  try {
    const { boot } = await import('./runtime/index.js');
    const { engine } = await boot('#agent-app', {
      originUrl: base,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', base).href,
    });
    if (needsKey(engine)) {
      desk.setStatus('needsKey');
      return;
    }
    desk.setStatus('connected');
    const first = document.querySelector('#ns-msgs .ns-msg.bot');
    if (first) first.textContent = TEXT[desk.language].greeting;
  } catch (error) {
    desk.setStatus('failed');
    console.error('The assistant did not start', error);
  }
}

await start();

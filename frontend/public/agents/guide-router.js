// Answers the page's model requests from guide.js while no AI model is connected. The address
// is the default in agent-manifest.json. Nothing leaves the browser: this replaces the request.
// A visitor who connects an AI model gets that model instead, and this is not used.
import { guideStep } from './guide.js';

const PAUSE_MS = 250; // long enough to see which agent is working

function reply(step, number) {
  const delta = step.tool
    ? { tool_calls: [{ index: 0, id: `guide_${number}`, type: 'function', function: { name: step.tool, arguments: JSON.stringify(step.args) } }] }
    : { content: step.text };
  const chunk = (choice) => `data: ${JSON.stringify({ model: 'vishwaguru-guided-mode', choices: [{ index: 0, ...choice }] })}\n\n`;
  const body = chunk({ delta: { role: 'assistant', ...delta } })
    + chunk({ delta: {}, finish_reason: step.tool ? 'tool_calls' : 'stop' })
    + 'data: [DONE]\n\n';
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'X-Nsdeploy-LLM-Route': 'mock' } });
}

export function installGuide(address, scope = globalThis) {
  const base = address.replace(/\/$/, '');
  const network = scope.fetch.bind(scope);
  let number = 0;
  scope.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (url === `${base}/models`) return Response.json({ data: [] });
    if (url !== `${base}/chat/completions`) return network(input, init);
    await new Promise((done) => { setTimeout(done, PAUSE_MS); });
    init?.signal?.throwIfAborted();
    number += 1;
    return reply(guideStep(JSON.parse(init.body)), number);
  };
}

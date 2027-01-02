// The free AI try-out: real model answers with no key, for visitors who ask for them.
// Until the visitor presses the button nothing is sent. Once on, this tab's model calls go to
// VishwaGuru's server (backend/desk_ai.py), which passes them to Google Gemini. The published
// agent-manifest.json keeps guided mode as its default; only this tab reads the changed router.
const SERVER = 'https://vishwaguru-backend.onrender.com/api/desk-ai';
const ROUTER = `${SERVER}/v1`;
const TAB_ITEM = 'vishwaguru-free-ai';
const WAKE_MS = 90000; // the server sleeps when nobody uses it

// The time zones of the places the server refuses too (see EXCLUDED_COUNTRIES in desk_ai.py),
// and a few more in Europe, because it is better to offer too little than too much.
const EXCLUDED_ZONES = /^(Europe\/(?!(Moscow|Istanbul|Kiev|Kyiv|Minsk|Samara|Volgograd|Saratov|Kaliningrad)$)|Arctic\/|Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|Africa\/Ceuta|Asia\/(Nicosia|Famagusta)|GB|Eire|WET|CET|MET|EET|Iceland|Poland|Portugal)/;

export const isExcludedZone = (zone) => EXCLUDED_ZONES.test(zone || '');
const zoneHere = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function freeAiIsOn() {
  try { return sessionStorage.getItem(TAB_ITEM) === 'on'; } catch { return false; }
}

function setFreeAi(on) {
  if (on) sessionStorage.setItem(TAB_ITEM, 'on');
  else sessionStorage.removeItem(TAB_ITEM);
}

/** Give this tab's runtime our server as its router, and say refusals in the page's language. */
export function installFreeAi(manifestAddress, getWords, scope = globalThis) {
  const network = scope.fetch.bind(scope);
  const refusal = (reason, status) => {
    const words = getWords();
    return new Response(words[reason] || words.off, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  };
  scope.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (url === manifestAddress) {
      const manifest = await (await network(input, init)).json();
      const { byok_router } = manifest.llm_router;
      return Response.json({ ...manifest, llm_router: { base_url: ROUTER, publisher_funded: true, byok_router } });
    }
    if (url === `${ROUTER}/models`) return Response.json({ data: [] });
    if (url !== `${ROUTER}/chat/completions`) return network(input, init);
    let response;
    try {
      response = await network(input, { ...init, credentials: 'omit' });
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      return refusal('off', 503);
    }
    return response.ok ? response : refusal((await response.text()).trim(), response.status);
  };
}

/** Ask the server whether the try-out can answer now. Returns "" or why not. */
async function whyNot() {
  if (isExcludedZone(zoneHere())) return 'place';
  try {
    const response = await fetch(SERVER, { credentials: 'omit', signal: AbortSignal.timeout(WAKE_MS) });
    if (!response.ok) return 'off';
    const { available, reason } = await response.json();
    return available ? '' : reason || 'off';
  } catch {
    return 'off';
  }
}

/** Show the offer, or the way back. Returns a function that writes it again in the page's language. */
export function showFreeAi(box, getWords, reload = () => location.reload()) {
  const part = (name) => box.querySelector(`#free-ai-${name}`);
  const button = part('switch');
  const on = freeAiIsOn();
  let status = '';
  const render = () => {
    const words = getWords();
    part('offer').textContent = on ? '' : words.offer;
    part('terms').textContent = words.terms;
    button.textContent = on ? words.stop : words.start;
    part('status').textContent = words[status] || '';
  };
  button.addEventListener('click', async () => {
    if (on) {
      setFreeAi(false);
      reload();
      return;
    }
    button.disabled = true;
    status = 'starting';
    render();
    status = await whyNot();
    button.disabled = false;
    render();
    if (status) return;
    setFreeAi(true);
    reload();
  });
  render();
  box.hidden = false;
  return render;
}

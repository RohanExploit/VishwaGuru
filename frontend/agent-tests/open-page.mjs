// Opens the civic desk page in jsdom, with the real page code and the real agent runtime.
// Used by guide.test.mjs and by real-model.mjs. One page per process.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const FOLDER = fileURLToPath(new URL('../public/agents/', import.meta.url));
const GLOBALS = ['window', 'document', 'location', 'history', 'localStorage', 'sessionStorage', 'Option', 'HTMLElement', 'Element', 'Node', 'KeyboardEvent', 'MutationObserver', 'DOMParser', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'];

/** Open the page. `model` answers requests that leave it; without one, any such request throws.
 * `seconds` is how long each message may take. Visitors get 90. */
export async function openPage({ origin = 'https://desk.example', query = '', setup = null, model = null, seconds = 90 } = {}) {
  const isOurs = (url) => URL.canParse(url) && new URL(url).origin === origin;
  const file = (url) => FOLDER + new URL(url).pathname.slice(1);
  registerHooks({
    resolve(specifier, context, next) {
      const base = isOurs(context.parentURL) ? context.parentURL : undefined;
      if (isOurs(specifier) || (base && /^[./]/.test(specifier))) {
        return { url: new URL(specifier, base).href, format: 'module', shortCircuit: true };
      }
      return next(specifier, context);
    },
    load(url, context, next) {
      if (!isOurs(url)) return next(url, context);
      return { format: 'module', shortCircuit: true, source: readFileSync(file(url), 'utf8').replace('90_000', String(seconds * 1000)) };
    },
  });

  const { window } = new JSDOM(readFileSync(`${FOLDER}index.html`, 'utf8'), { url: `${origin}/${query}`, pretendToBeVisual: true });
  for (const name of GLOBALS) {
    const value = name === 'window' ? window : window[name];
    const isPlainFunction = typeof value === 'function' && /^[a-z]/.test(name);
    Object.defineProperty(globalThis, name, { value: isPlainFunction ? value.bind(window) : value, configurable: true, writable: true });
  }
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  window.HTMLElement.prototype.scrollIntoView = () => {};
  window.matchMedia ??= () => ({ matches: false, addEventListener() {} });

  const network = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input?.url || input);
    if (isOurs(url)) {
      try {
        return new Response(readFileSync(file(url)));
      } catch {
        return new Response('', { status: 404 });
      }
    }
    if (!model) throw new Error(`The page contacted ${url}`);
    return model(network, url, init);
  };
  window.fetch = (...args) => globalThis.fetch(...args);
  if (setup) await setup(window);

  await import(`${origin}/desk.js`);
  await import(`${origin}/site.js`);
  const { engine } = window.__nsweb;
  return { window, document: window.document, engine, status: () => window.document.querySelector('#assistant-status').textContent };
}

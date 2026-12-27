// Puts the demo residents' site together in one folder, ready for any static host:
//   node frontend/scripts/build-demo.mjs demo/dist
// To try it with a desk on this computer, give both addresses:
//   node frontend/scripts/build-demo.mjs demo/dist --desk http://127.0.0.1:8080 --site http://localhost:8081
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEMO = join(ROOT, 'demo/shanti-nagar-residents');
const AGENTS = join(ROOT, 'frontend/public/agents');
const DESK_ADDRESS = 'https://vishwaguru.onrender.com/agents';
const SITE_ADDRESS = 'https://shanti-nagar-residents.onrender.com';
const SHARED = ['civic-data.js', 'civic-rules.js', 'examples.js', 'guide-router.js', 'guide.js', 'strings.js'];
const WITH_ADDRESSES = ['index.html', 'agent-manifest.json', 'shanti_nagar_residents.network.json', 'bridge/agent-manifest.json'];

const { values, positionals } = parseArgs({ allowPositionals: true, options: { desk: { type: 'string' }, site: { type: 'string' } } });
if (positionals.length !== 1) throw new Error('Give one output folder, such as demo/dist.');
const out = resolve(positionals[0]);
if (existsSync(out)) {
  if (!existsSync(join(out, 'shanti_nagar_residents.network.json'))) throw new Error(`${out} exists and is not an earlier build.`);
  rmSync(out, { recursive: true });
}

cpSync(DEMO, out, { recursive: true, filter: (path) => !['.gitignore', 'README.md'].some((name) => path === join(DEMO, name)) });
cpSync(join(AGENTS, 'runtime'), join(out, 'runtime'), { recursive: true });
for (const name of SHARED) cpSync(join(AGENTS, name), join(out, 'shared', name));

const origin = (address) => new URL(address).origin;
for (const name of WITH_ADDRESSES) {
  let text = readFileSync(join(out, name), 'utf8');
  // The runtime names the partner's tool after its path, so a desk at the root has no agents_ in front.
  if (values.desk) text = text.replaceAll('agents_vishwaguru', 'vishwaguru').replaceAll(DESK_ADDRESS, values.desk).replaceAll(origin(DESK_ADDRESS), origin(values.desk));
  if (values.site) text = text.replaceAll(SITE_ADDRESS, values.site);
  writeFileSync(join(out, name), text);
}
console.log(`Built the demo site in ${out}`);

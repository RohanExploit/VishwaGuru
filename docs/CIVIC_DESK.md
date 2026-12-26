# Civic help desk

Five AI agents that take a local problem to the right office. They run in the visitor's browser and follow the [open agentic web specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

## Status

Built, and tested with a scripted model, not yet with a real one. Update this list as each check is run.

| Check | State |
|---|---|
| Rules, letters, translations and file consistency (`frontend/agent-tests`) | Passes |
| Toolkit build of both networks | Passes with no warnings |
| Toolkit conformance check, public files | Passes on the local server and on this repository's own backend |
| Toolkit conformance check of both sites in Chrome, with a scripted model (`.github/workflows/civic-desk.yml`) | Passes on every change to the desk |
| The page and the runtime in jsdom, with a scripted model | Run by hand: all five agents answer and the letter reaches the page |
| A call from the demo site, allowed and declined, with a scripted model | Run by hand: no contact before Allow, none after Decline, and the desk never gets the key |
| A person using the page, on a phone and a computer | Not done |
| A chat with a real AI model | Not run: it needs a key |
| Hindi and Marathi text read by a native speaker | Not done |

## The agents

| Agent | Job | Tools |
|---|---|---|
| `civic_front_desk` | Talks to the citizen and asks the others | the four agents, `get_desk` |
| `place_finder` | Pincode to district, and how sure that is | `find_place` |
| `office_finder` | The office, and the rule that picked it | `find_office` |
| `letter_writer` | WhatsApp message and email, put on the page to edit | `find_office`, `put_letter_on_page` |
| `follow_up` | The date to ask again, and who to write to next | `plan_follow_up`, `get_desk` |

No tool sends anything. The page opens WhatsApp or the mail app with the text filled in, and the citizen chooses the recipient and sends it.

## Where the facts come from

`frontend/scripts/build-agent-data.mjs` turns the backend's rule files into `frontend/public/agents/civic-data.js`. Run it after changing a rule. A test fails if the two differ.

- **Office:** `data/responsibility_map.json` and `backend/grievance_rules.json`. The table that joins an issue to a routing category is in the script.
- **District:** `backend/data/mh_pincode_sample.json`, then the ranges in `backend/maharashtra_locator.py`. Overlapping ranges return every match, marked as not certain.
- **Follow-up date:** `sla_defaults` in `backend/grievance_rules.json`, rounded up to whole days. This is VishwaGuru's own target, not a legal deadline. The server's grievance system uses a flat 48 hours unless a department setting exists, so its deadline can differ.
- **Next authority:** the jurisdictions in `backend/init_grievance_system.py`.

## Build and run

Needs Node 22 or newer and a clone of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web). `SKILL` is the path of its `skills/agentify-website` folder. Run from the root of this repository.

```bash
# VishwaGuru's network
node $SKILL/scripts/build_network.mjs frontend/public/agents/vishwaguru_civic_desk.hocon --manifest frontend/public/agents/agent-manifest.json

# The demo site's network
cp -R frontend/public/agents/runtime demo/shanti-nagar-residents/runtime
node $SKILL/scripts/build_network.mjs demo/shanti-nagar-residents/shanti_nagar_residents.hocon --manifest demo/shanti-nagar-residents/agent-manifest.json

# Serve both, in two terminals. Two host names, so the demo never sees VishwaGuru's saved key.
node $SKILL/scripts/serve_site.mjs frontend/public/agents --port 8080 --open-as 127.0.0.1
node $SKILL/scripts/serve_site.mjs demo/shanti-nagar-residents --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` and `http://localhost:8081/`. After changing an agent, commit the files the build writes: the `.network.json`, `agent-mcp.json`, `.well-known/` and the two files in `bridge/`.

Tests: `node --test "frontend/agent-tests/*.test.mjs"`

To try the assistant, add a key with a low spending limit under AI model settings. Afterwards delete the saved setup and close the tab.

## Hosting

- Other sites must be able to read the public agent files. GitHub Pages allows that by default, and `backend/main.py` adds the header on Render.
- `netlify.toml` blocks framing for every page, so on Netlify other sites can't call the agents until `agents/bridge/` is exempt.
- For a hosted demo, replace `http://127.0.0.1:8080` in the demo's three files, and add the demo's address to `CALLERS` in `bridge/bridge-actions.js`.

## Privacy

Messages, and the letter on the page, go to the AI provider the visitor picks, with the visitor's own key. Nothing about them is stored by VishwaGuru. Other sites get only the place, office and follow-up look-ups, never the letter.

## Third-party code

`frontend/public/agents/runtime` is copied unchanged from the agentic-web toolkit, commit `3655714`, under Apache-2.0 (`runtime/LICENSE.txt`). The two `site.js` files and the assistant styles are adapted from its templates.

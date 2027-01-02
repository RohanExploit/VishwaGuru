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
| Guided mode in the page and the real runtime, all three languages (`frontend/agent-tests/guide.test.mjs`) | Passes on every change to the desk |
| Both sites used in Chrome, on a computer and at phone width, with no AI (`frontend/agent-tests/browser.mjs`) | Passes on every change to the desk |
| A small open AI model answers six questions (`frontend/agent-tests/real-model.mjs`) | Run by hand with qwen3:8b: five of six right, with the letter in Hindi. It answered the Marathi request in English and wrote no letter |
| A chat with a hosted AI model, through the visitor's own key | Not run: it needs a key |
| The free AI try-out in the page and in Chrome, with a scripted server (`free-ai.test.mjs`, `browser.mjs`), and its server limits (`backend/tests/test_desk_ai.py`) | Passes on every change |
| The free AI try-out with Gemini itself | 2 January 2027, on the live server: all seven questions in `real-model.mjs` pass, in English, Hindi and Marathi. Run it again with the Civic desk model workflow and its free_ai box |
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

## Guided mode

The desk works with no AI account. Until a visitor connects a model, the page answers its own model requests from `guide.js`, inside the browser. The same five agents, tools and consent cards run, and every fact still comes from a tool. It understands keywords and dates in English, Hindi and Marathi, not free conversation, and the page says so. `agent-manifest.json` declares it as a mock, which is what it is.

## Free AI try-out

A visitor can press "Try real AI, free" to use a real model with no key. The five agents still run in the browser. Their model calls go to `backend/desk_ai.py`, which adds the server's key and passes them to Google Gemini. It is off until the visitor asks for it, lasts for that tab, and can be switched off again.

- **Limits:** 400 model calls a day for everyone and 60 in ten minutes for one visitor. One question takes about five to seven calls. Change the first with `DESK_AI_CALLS_PER_DAY`; 0 switches the try-out off. `DESK_AI_MODELS` picks the models.
- **Who it answers:** only requests that start with one of the desk's own five agents' instructions and carry only their tools. It is not an open AI proxy, but someone who copies those instructions could spend the day's allowance.
- **Cost:** none while the key's Google project is on the free plan. If billing is ever linked to that project, Google charges for these calls, so set the limit to 0 first.
- **Privacy:** on the free plan Google may use the messages to improve its products, and people may read them. The page says so before the visitor agrees. Our server does not store or log them.
- **Where:** Google's terms don't allow the free plan to serve the European Economic Area, Switzerland or the United Kingdom, and require adults. The page doesn't offer it there, the server refuses those countries when its host names one, and the page says it is for people aged 18 or over.
- **When it can't answer:** the page says why in the visitor's language. Guided mode always works.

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
node $SKILL/scripts/build_network.mjs demo/shanti-nagar-residents/shanti_nagar_residents.hocon --manifest demo/shanti-nagar-residents/agent-manifest.json --runtime frontend/public/agents/runtime

# Put the demo site together, pointing at a desk on this computer.
node frontend/scripts/build-demo.mjs demo/dist --desk http://127.0.0.1:8080 --site http://localhost:8081

# Serve both, in two terminals. Two host names, so the demo never sees VishwaGuru's saved key.
node $SKILL/scripts/serve_site.mjs frontend/public/agents --port 8080 --open-as 127.0.0.1
node $SKILL/scripts/serve_site.mjs demo/dist --port 8081 --open-as localhost
```

Open `http://127.0.0.1:8080/` and `http://localhost:8081/`. After changing an agent, commit the files the build writes: the `.network.json`, `agent-mcp.json`, `.well-known/` and the two files in `bridge/`.

Tests, after `npm ci` in `frontend`: `node --test "frontend/agent-tests/*.test.mjs"`

To try the assistant, add a key with a low spending limit under AI model settings. Afterwards delete the saved setup and close the tab.

## Hosting

`render-agents.yaml` describes two free static sites on Render, each at its own address, so that one really is another website to the other:

| Site | Address | Published folder |
|---|---|---|
| Civic desk | `https://vishwaguru-desk.onrender.com` | `frontend/public/agents` |
| Demo residents' site | `https://shanti-nagar-residents.onrender.com` | `demo/dist`, made by `frontend/scripts/build-demo.mjs` |

Other sites' browsers must be able to read the public agent files, so both send `Access-Control-Allow-Origin: *`. The main site's own copy at `/agents/` does not send it: people can use that page, but other sites' agents can't call it, and it fails the conformance check. `netlify.toml` blocks framing for every page, which stops calls there too.

If an address changes, change it in the demo's `index.html`, `agent-manifest.json` and `.hocon`, in `build-demo.mjs`, and build the demo's network again.

## Privacy

In guided mode nothing leaves the page. With the free AI try-out on, messages and the letter go through VishwaGuru's server to Google Gemini. With an AI model connected, messages and the letter on the page go to the provider the visitor picks, with the visitor's own key. VishwaGuru stores nothing about them.

Any site's agents may use the three look-ups (place, office, follow-up) after their visitor agrees on a card. The look-ups only read public rules and take no personal details. The letter is never shared.

## Third-party code

`frontend/public/agents/runtime` is copied unchanged from the agentic-web toolkit, commit `3655714`, under Apache-2.0 (`runtime/LICENSE.txt`). The two `site.js` files and the assistant styles are adapted from its templates.

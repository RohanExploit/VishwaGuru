# Browser runtime

This folder runs the agent network in the visitor's browser. Copy it into each
agentified site, and do not change it there.

It is a copy of the [nsdeploy](https://github.com/cognizant-ai-lab/nsdeploy) browser
runtime (Apache 2.0, see `LICENSE.txt`) at nsdeploy commit `53a787c` (2026-11-11), with
the edits listed below.

Why it is edited. A site's page has its own functions, called actions, like a room
search. nsdeploy's runtime does not let an agent use them as tools. The agent can only
offer a button or form. The visitor must click it and, by default, confirm the action.
The agent cannot answer until the visitor writes again.

Without editing the runtime, a site can plug in its own confirmation dialog, but not
tools that run the page's functions: the runtime builds the tool list in its own code. So
the runtime is edited. nsdeploy has no issue or pull request for this, so the edits live
here.

With the edits, each action the site's settings file (`agent-manifest.json`) lists under
`agentTools` becomes a `website_<name>` tool for the agents whose `tools` list name it.
Look-ups and undoable changes, such as
filling in the booking form, run without asking. Only actions the site marks
`irreversible`, like a booking, wait for the visitor to confirm. The AI model cannot
change these marks.

Linked sites need one more edit. When this site calls a partner site's network, that
network runs in this visitor's browser and on their key. In nsdeploy's runtime, the
partner network chooses the model and how many steps it takes, so it chooses what the
visitor pays for. With the edit, it runs on the visitor's model or, if they picked none,
this site's model, within this site's step limit.

Edited files. Each one has a line near its top saying that it was changed:

- `runner.js` offers each local-only action listed in the manifest's `actions.agentTools`
  as a `website_<name>` tool and runs it through the site's action registry. An agent gets
  only the actions its own `tools` list names. The network file holds a toolbox agent for
  each, such as `{"name": "website_add_to_cart", "toolbox": "website_add_to_cart"}`, as
  in neuro-san; the build adds it when an agent lists the name alone. A network file
  built before toolbox agents has none, and then each of its agents gets every action it
  may call, as older runtimes gave them. An older runtime, without toolbox agents, stops
  each agent that lists an action it may call with "Duplicate website tool". So a site
  built with them can be called only by sites with this runtime. Actions with the
  `irreversible` effect ask the visitor first. A partner network never gets this site's
  actions. It gets only the actions its own bridge shares with this site that its own
  `actions.agentTools` lists (`websiteToolRefusal`) and its own agents list. Reads run in
  a frame on the partner's origin. Writes run in the partner's own window, where the visitor
  confirms them, so this page does not ask as well. A partner that shares none gets no
  note telling it to report a missing integration. It also adds a `render_cruse` tool for
  forms and tables in the chat. It stops a partner agent at the step limit `engine.js`
  passes. It checks a partner call's limits before the consent card, so the visitor is
  never asked about a call that would be skipped, and a call the visitor declines does not
  count.
- `engine.js` passes the page's confirmation dialog to `runner.js`. It also runs a partner
  network on the visitor's model or, when the visitor picked none, on this site's
  front-agent model, and passes this site's step limit, so a partner network cannot choose
  what the visitor pays for. Time the visitor spends on a consent card, the confirmation
  dialog or the link prompt does not count against the message's 90 seconds, and they
  are shown one at a time. `engine.js` treats an `onConsent` answer other than "allow",
  "always" or "decline", including no answer, as "decline", and logs a warning.
  A link the visitor types into a link slot, or one saved from an earlier visit, must pass
  the published `peer_policy` of the network that asks for it before the runtime contacts
  that site, and it no longer allows its origin for the rest of the page. A saved link
  the policy refuses is removed, so the next message asks for a link again. A link the
  publisher binds in `links.json` works as before.
- `cruse.js` accepts CRUSE replies without code fences and merges forms from several
  agents into one. It also tells agents about the `render_cruse` tool.
- `ui.js` shows a time picker for `format: "time"` fields and option labels from
  `x-ui.enumLabels`. It groups radio buttons under a legend and links each field to its
  description for screen readers. The ⚙ AI model settings panel lists hosted Otari first,
  the template's default router, and fills in its settings for a key that starts with
  `otk_`. A key that starts with `otk_v1_eu_` gets the EU gateway,
  `https://eu.api.otari.ai/api/v1`, because the default gateway refuses it with HTTP 421.
  The panel has Connect with Otari (US) and Connect with Otari (EU) buttons, one for each
  region an account can be in, and where they work Otari is not also listed with the
  other providers. For an otari.ai key it links to the keys page on
  otari.ai.
  The Google AI Studio model is `models/gemini-3.8-flash`, the name Google's model
  list uses. The panel's model check ignores that prefix on the list (`model.js`), so
  `gemini-3.8-flash` passes too. A Google key may start with `AIza` or with `AQ.`, the
  format AI Studio now creates. The panel also has a Connect with
  OpenRouter button and recognizes OpenRouter keys, which start with `sk-or-`. Where the
  button cannot work, OpenRouter is listed with the other providers instead. For an
  OpenRouter key it links to the key's page on OpenRouter. The panel's first line says
  which provider, model and key the chat uses. When a partner's action needs the
  partner's own window, the chat asks in a message with an Open button that names the
  partner. "Agents working for you" shows each partner's address with its path, such as
  `localhost:8081/marrow_point_harbor_tours`, not only its host. Before the first call it
  names the partner from `link_labels`, as the consent card does. The Enter that confirms
  Japanese, Chinese or Korean input does not send the message (`enter-key.js`).
- `action-transport.js` opens the confirmation dialog with focus on its heading, so a
  stray Enter cannot confirm an action. Closing the dialog puts focus back where it was.
  It lets the chat ask before a partner's window opens (`setActionWindowPrompt`). An
  action marked `confirmsInWindow` shows its own confirmation in that window, so the
  bridge skips its generic dialog.
- `actions.js` keeps an action's `confirmsInWindow` mark, and its `slyData` policy (see
  "Private context" below).
- `hocon.js` stops with a parse error at a `}` inside an array, as when a `]` is
  missing, instead of looping until the page runs out of memory. This covers the site's
  own network files and the partner network files it runs.
- `kernel.js` reads a `sly_data` rule in an `allow` block in all three of neuro-san's
  forms: a list of field names, a dict that maps a field to `true`, `false` or a new
  name, and `true` or `false`. nsdeploy's `filterSlyData` accepts only a list, so a dict
  or boolean rule on a front agent makes every partner call fail. Any other rule, such as
  a plain string, lets nothing through. As in neuro-san, `"*"` in a list names a field
  called `*`; it does not let every field through.
- `engine.js` and `runner.js` apply neuro-san's other two `sly_data` rules. When a
  partner network is done, it sends back only the fields its front agent's
  `allow.to_upstream` lets through, and the agent that called it keeps only the fields its
  `allow.from_downstream` accepts. Without both rules, nothing comes back. The fields join
  the caller's `sly_data`, never the text its model reads. The fields this site's front
  agent's `allow.to_upstream` lets through come back to the page as the turn result's
  `slyData`. As in neuro-san, the agent that calls a partner sets these rules and its
  `allow.to_downstream`, not always the front agent. Also as in neuro-san, `kernel.js`
  reads a plain `allow.sly_data` rule when the agent has no `allow.to_downstream`
  `sly_data` rule. It sets only what goes to a partner, not what comes back.
- `index.js` tells visitors that only actions that cannot be undone ask first, when the
  site offers `website_*` tools. Opening its "website actions connected" line lists the
  page's actions by name and marks the ones that ask first. It also finishes an
  OpenRouter or Otari sign-in before it reads the saved setup.
- `llm.js` keeps Gemini's thought signature (`extra_content`) on each streamed tool call,
  so it goes back to the model on the next step. Gemini 3 refuses that step without it.
  It keeps two tool calls in one step apart when they come with no `index` (Gemini, whose
  ids may be empty), with `index: null`, or all with index 0 (LiteLLM, MLflow, older
  Ollama). A new call id, or with no index a second function name, starts a new call. A
  piece with an id already seen joins that call, even when pieces of two calls
  interleave. For a publisher-funded router
  it sends no key, and shows that router's plain-text refusal as written, keeping the
  HTTP status in the trace (see "Publisher-funded router" below). Any other HTTP error
  from a provider reaches the chat as a short message that says what to do, not as the
  provider's raw reply. The trace keeps that reply, and `ui.js` shows it in the
  ⚙ Developer log (`provider-http-error.js`).
  A tool call streamed with no arguments goes back to the model with `"{}"`, not an
  empty string, which a provider can reject as malformed JSON. The trace shows a stopped
  model call by why it stopped, whatever error the client gave: as steered when the
  visitor's new message stopped it, otherwise as failed with the reason, such as the
  message's 90 seconds running out.
- `model.js` adds `isPublishedModel`, the panel's model check. It ignores a `models/`
  prefix on the provider's list entries, as Google's list has.
- `remote.js` adds `RemoteRegistry.peerOf`, which finds the network a partner address
  points to: the folder it is served from, and its name. `engine.js` and the cycle check
  in `runner.js` both use it, so they always mean the same network. A relative address,
  such as `/other_network`, is read the way a browser reads a link on the site of the
  network that lists it, so in a partner network it points to the partner's site, not the
  visitor's. The name is decoded, so `my%20net` finds the network `my net`.
  It fetches a site's `agent-manifest.json` and network files with `credentials: "omit"`,
  so they go without cookies, as `engine.js` does for `links.json` and for the manifest it
  reads to check a saved router.
- `engine.js`, `ui.js` and `in-use-line.js` also support a publisher-funded router; see
  below.
- `ui.js`, `cruse-render.js`, `discovered-actions.js`, `form-actions.js` and `sandbox.js`
  pass what they write as HTML, parse as HTML or load as a script through
  `trusted-types.js`, so the chat works under `require-trusted-types-for 'script'`. `ui.js`
  also escapes the provider links, the theme's logo address and the log's event names.
- `mcp.js` does not follow a redirect from an MCP server. The peer policy is checked on
  the server's listed URL only, so the call fails instead of reaching another origin.
- `actions.js`, `action-transport.js`, `runner.js`, `engine.js` and `ui.js` carry
  private context for site actions; see "Private context" below.
  `ui.js` also no longer sends nsdeploy's demo `backend_token` with every message.
- `discovered-actions.js` fills its copy of a source page's form inside the parsed page,
  not the live page, so nothing in the form loads or runs.
- `engine.js` and `runner.js` report a call to a partner network that fails while it runs
  as a failed tool call, so the turn's events say `tool.failed`, not `tool.completed`.
  The calling agent still reads `Error from <host>: ...` (`toolFailure`).
- `engine.js` and `runner.js` hold every model call to the message's 90 seconds, on this
  site and in a partner network (`DeadlineClock`). A call still running when they pass is
  stopped, one that would start after them fails at once, and the message fails with the
  reason. The clock stops while the visitor has a dialog open. The checks that skip an
  agent or partner call that would start after the 90 seconds ask the same clock, so a
  call that starts while a dialog is open is not skipped as late. An agent whose model
  calls tools on every step until its steps run out fails, instead of giving an empty
  answer. The LangChain runner (`?runner=langchain`) still gives the empty answer: its
  loop is in the prebuilt `generated/agent-runner.bundle.js`.

Private context. A value such as a booking code can go to the visitor without any model
seeing it, as neuro-san's sly_data does. No model request ever holds sly_data.

- An action's definition may add `slyData: {reads: [...], writes: [...]}`, as a neuro-san
  coded tool gets `sly_data`. The action gets only the keys it reads, in its call
  context's `slyData`. It returns new values in its result's `sly_data` field. The runtime
  keeps only the keys it writes and takes the field out before the model reads the result
  (`actions.js`, `runner.js`). As in neuro-san, a key set to `null` changes nothing. Across
  a bridge, the partner's own definition decides again (`action-transport.js`).
- The chat keeps the keys its front agent's `allow.to_upstream` lets through, in memory
  only, and sends them with each later message (`engine.js`). As neuro-san's client does,
  it merges new values in and never drops a key; New chat clears them all. It shows each
  new or changed value to the visitor in a "Private to you" note, as plain text (`ui.js`).

Publisher-funded router. nsdeploy's runtime can run without a visitor key only on its
mock router. Spec §4 ("Default inference") also allows a default router that the
publisher runs or pays for. A site marks one with `llm_router.publisher_funded: true`
in `agent-manifest.json` (ignored when `mock` is true). Then:

- `engine.js` calls `base_url` with no key and no `Authorization` header. When the
  visitor adds a key, the chat switches to `byok_router`, even if the saved Provider URL
  is `base_url`. A partner network this site calls runs on `base_url` too, so the site
  pays for its model calls. `isPublisherFundedRouter(manifest, url)` tells whether a URL
  is that router.
- `ui.js` never sends a visitor's key to `base_url`. An unrecognized key entered while
  the Provider URL box holds `base_url` clears the box, which means `byok_router`, and
  the model check before Save and start skips a keyed request to `base_url`.
- `in-use-line.js` says the site pays and shows no key.

Added files:

- `openrouter-connect.js` runs the Connect with OpenRouter sign-in (OAuth with PKCE). It
  sends the visitor to OpenRouter, checks the reply, swaps the one-time code for a key on
  the visitor's own account, and saves the key like a pasted one. Sites need no app
  registration.
- `otari-connect.js` runs the Connect with Otari sign-in (OAuth with PKCE). It sends the
  visitor to otari.ai with the site's origin as its client ID and a suggested spending
  limit and expiry, which the visitor can change on otari.ai's consent screen. It checks
  the reply's state and issuer, swaps the one-time code for a key in the visitor's
  workspace, and saves the key like a pasted one, for the API of the key's region (US or
  EU). Sites need no app registration. The sign-in starts and the code is swapped on the
  API host of the region the visitor picked, `api.otari.ai` or `eu.api.otari.ai`, and the
  reply must name that host as its issuer.
- `in-use-line.js` builds the "In use" line of ⚙ AI model settings: the provider, the
  model and the last four characters of the key the chat uses.
- `enter-key.js` tells whether Enter in the chat box sends the message. It does not while
  an input method (IME) is composing text, such as Japanese, Chinese or Korean, so the
  Enter that confirms the characters does not send a half-written message.
- `provider-http-error.js` turns an AI provider's HTTP error into the message the chat
  shows. It says what happened and what the visitor can do, such as "has reached its
  limit (HTTP 429)" and where to choose another provider, then adds the first sentence of
  the provider's own message. It leaves out HTML error pages.
  It removes the visitor's key from the message and from the reply the trace keeps, in
  case the provider repeats it.
- `trusted-types.js` holds the runtime's one Trusted Types policy, `agentify-website`. It
  returns each string unchanged. That is safe because the runtime escapes every value it
  puts in its own HTML, cleans a model's HTML with `renderSafeHtml`, keeps the pages it
  parses with `DOMParser` out of the live page, and loads no script but its own sandbox
  worker.

Protocol name: `nsdeploy`. Use it for `<protocol_name>` in `agent-manifest.json`. It
names the discovery files, such as `.well-known/nsdeploy.json`, that nsdeploy's tools read.

This runtime is an example. The skill copies it unchanged, and a coding agent following
the skill does not edit it. After that, a site's copy is the site owner's to change. Bugs
and conflicts with the spec are fixed in the skill's copy. To share a new feature with
other sites, open a pull request. This copy is for use until nsdeploy's own runtime
offers these tools and partner limits.

nsdeploy plans to move to a runtime built on the neuro-san TS package (nsdeploy PR #10).
That runtime has no `website_*` tools yet. Before a site switches to it, move the edits
above to it and check that it offers those tools and runs a partner network on the
caller's model and step limit.

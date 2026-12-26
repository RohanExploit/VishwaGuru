// What VishwaGuru shares with other agent sites: three look-ups, and nothing about the citizen
// or the letter on their page. The runtime loads this in a hidden frame that has no page.
import { ACTIONS } from '../action-definitions.js';
import { findOffice, findPlace, planFollowUp } from '../civic-rules.js';

// The sites that may call these look-ups, as exact origins. Only the local demo site is here.
// Add the demo's https origin when it has one.
export const CALLERS = ['http://localhost:8081'];

const share = (definition, execute) => ({
  ...definition, availability: 'bridge', callerOrigins: CALLERS, execute,
});

export function registerActions(actions) {
  actions.register(share(ACTIONS.find_place, findPlace));
  actions.register(share(ACTIONS.find_office, findOffice));
  actions.register(share(ACTIONS.plan_follow_up, (args) => planFollowUp(args)));
}

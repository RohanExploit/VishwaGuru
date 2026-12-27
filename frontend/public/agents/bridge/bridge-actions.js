// What VishwaGuru shares with other agent sites: three look-ups, and nothing about the citizen
// or the letter on their page. The runtime loads this in a hidden frame that has no page.
import { ACTIONS } from '../action-definitions.js';
import { findOffice, findPlace, planFollowUp } from '../civic-rules.js';

// Any site may call these: they only read public rules, and take no personal details. The
// visitor still agrees on a card on the calling site first. Never share a write this way.
export const CALLERS = ['*'];

const share = (definition, execute) => ({
  ...definition, availability: 'bridge', callerOrigins: CALLERS, execute,
});

export function registerActions(actions) {
  actions.register(share(ACTIONS.find_place, findPlace));
  actions.register(share(ACTIONS.find_office, findOffice));
  actions.register(share(ACTIONS.plan_follow_up, (args) => planFollowUp(args)));
}

// The page's operations, offered to the agents as website_<name> tools.
// agent-manifest.json names this module and lists which actions the agents may call.
import { desk } from './desk.js';
import { findOffice, findPlace, planFollowUp } from './civic-rules.js';
import { ACTIONS } from './action-definitions.js';

export function registerActions(actions) {
  actions.register({ ...ACTIONS.get_desk, execute: () => desk.getState() });
  actions.register({ ...ACTIONS.find_place, execute: findPlace });
  actions.register({ ...ACTIONS.find_office, execute: findOffice });
  // The runtime passes its own context second, so do not hand planFollowUp over directly.
  actions.register({ ...ACTIONS.plan_follow_up, execute: (args) => planFollowUp(args) });
  actions.register({ ...ACTIONS.put_letter_on_page, execute: (args) => desk.setLetter(args) });
}

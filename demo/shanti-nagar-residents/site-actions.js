// The one thing the demo site's agent can do on its own page: read the notice board.
import { readNotices } from './notices.js';

export function registerActions(actions) {
  actions.register({
    name: 'get_notices',
    description: "Read the residents' notice board and the link to VishwaGuru's page. Call it before answering about a notice, and in each turn that needs one.",
    effect: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: () => readNotices(),
  });
}

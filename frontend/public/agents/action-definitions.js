// What each action is called, what it takes and when an agent should use it. The page and
// the bridge for other sites both use these, so the two can never drift apart.
import { ISSUE_IDS, LANGUAGES, SEVERITIES } from './civic-rules.js';

const object = (properties) => ({
  type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
});

const issue = {
  type: 'string',
  enum: ISSUE_IDS,
  description: 'The kind of problem. road includes potholes; revenue is land records and taxes. If none fits, do not call this: say the desk has no rule for it.',
};

export const ACTIONS = {
  get_desk: {
    name: 'get_desk',
    description: "Read today's date in India, the page's language, and the letter now on the page, if any. Changes nothing. Call it again in each turn that needs the letter: the citizen can edit it.",
    effect: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  find_place: {
    name: 'find_place',
    description: 'Look up the district of a pincode in Maharashtra. Returns districts, whether that is certain, and the rule used, or ok false when the data does not cover it. It never knows which municipal corporation or gram panchayat covers the place.',
    effect: 'read',
    inputSchema: object({
      pincode: { type: 'string', minLength: 6, maxLength: 7, description: 'The six-digit pincode the citizen gave. Never guess one from a place name.' },
    }),
  },
  find_office: {
    name: 'find_office',
    description: 'Pick the office responsible for a problem. Returns the office, its level (local, district, state) and the rules that picked it. It has no email address or officer name for any office.',
    effect: 'read',
    inputSchema: object({ issue }),
  },
  plan_follow_up: {
    name: 'plan_follow_up',
    description: "Work out the date to ask again after a complaint, whether that date has passed, and which authority to write to next. The date is VishwaGuru's own target, not a legal deadline.",
    effect: 'read',
    inputSchema: object({
      issue,
      severity: { type: 'string', enum: SEVERITIES, description: 'How serious it is. critical is a danger to life, high is a danger or many people without a basic service, low is a small nuisance. Use medium when unsure.' },
      reportedOn: { type: 'string', format: 'date', description: 'The date the complaint was or will be sent, as YYYY-MM-DD, not later than today.' },
    }),
  },
  put_letter_on_page: {
    name: 'put_letter_on_page',
    description: 'Put a WhatsApp message and an email on the page for the citizen to read, edit and send themselves. Call it only when the citizen asks for a message, letter or complaint. It replaces the letter already there and sends nothing. The site adds the office from its own rules.',
    effect: 'write',
    inputSchema: object({
      issue,
      language: { type: 'string', enum: LANGUAGES, description: 'The language the letter is written in.' },
      whatsapp: { type: 'string', maxLength: 1200, description: 'The WhatsApp message: short and polite, with the place, the problem and what is asked for.' },
      emailSubject: { type: 'string', maxLength: 200, description: 'One line.' },
      emailBody: { type: 'string', maxLength: 3500, description: 'The formal email, with line breaks. No blanks to fill in, such as [name].' },
    }),
  },
};

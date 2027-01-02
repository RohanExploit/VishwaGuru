// The civic desk page. Its form and the assistant's tools call the same methods here, and
// those use civic-rules.js, so both follow one set of rules.
import { checkLetter, findOffice, findPlace, planFollowUp, todayInIndia, describeDate, ISSUE_IDS, LANGUAGES } from './civic-rules.js';
import { formLetter, ISSUE_NAMES, TEXT } from './strings.js';

const LETTER_FIELDS = ['whatsapp', 'emailSubject', 'emailBody'];
const $ = (selector) => document.querySelector(selector);

export class Desk {
  constructor() {
    this.language = Desk.startLanguage();
    this.letter = null;
    this.answer = null;
    this.status = 'connecting';
    $('#language').addEventListener('change', (event) => this.setLanguage(event.target.value));
    $('#desk-form').addEventListener('submit', (event) => this.submit(event));
    $('#open-whatsapp').addEventListener('click', () => this.openWhatsapp());
    $('#open-email').addEventListener('click', () => this.openEmail());
    $('#clear-letter').addEventListener('click', () => this.clearLetter());
    for (const field of LETTER_FIELDS) {
      $(`#${field}`).addEventListener('input', (event) => { this.letter[field] = event.target.value; });
    }
    $('#reportedOn').value = todayInIndia();
    $('#reportedOn').max = todayInIndia();
    this.setLanguage(this.language);
  }

  static startLanguage() {
    const asked = new URLSearchParams(location.search).get('lang') || navigator.language || 'en';
    const short = asked.slice(0, 2).toLowerCase();
    return LANGUAGES.includes(short) ? short : 'en';
  }

  setLanguage(language) {
    this.language = LANGUAGES.includes(language) ? language : 'en';
    const words = TEXT[this.language];
    document.documentElement.lang = this.language;
    document.title = `${words.title} | VishwaGuru`;
    $('#language').value = this.language;
    for (const element of document.querySelectorAll('[data-text]')) {
      element.textContent = words[element.dataset.text];
    }
    const chosen = $('#issue').value;
    $('#issue').replaceChildren(...ISSUE_IDS.map((id) => new Option(ISSUE_NAMES[this.language][id], id)));
    if (chosen) $('#issue').value = chosen;
    this.setStatus(this.status);
    this.renderAnswer();
  }

  setStatus(status) {
    this.status = status;
    const words = TEXT[this.language];
    $('#assistant-status').textContent = status === 'freeAiOn' ? words.freeAi.on : words[status];
  }

  submit(event) {
    event.preventDefault();
    const value = (id) => $(`#${id}`).value.trim();
    const place = value('pincode') ? findPlace({ pincode: value('pincode') }) : null;
    const plan = planFollowUp({ issue: value('issue'), severity: value('severity'), reportedOn: value('reportedOn') });
    const office = findOffice({ issue: value('issue') });
    if (!plan.ok) {
      this.showError(plan.reason);
      return;
    }
    // An unknown pincode does not stop the letter: the office does not depend on it.
    const letter = this.setLetter({
      issue: value('issue'),
      language: this.language,
      ...formLetter({
        language: this.language, issue: value('issue'), place: value('place'), problem: value('problem'),
        pincode: value('pincode'), office: office.office, reportedOn: value('reportedOn'),
      }),
    });
    if (!letter.ok) {
      this.showError(letter.reason);
      return;
    }
    this.answer = { place, office, plan };
    this.renderAnswer();
    this.showError(place && !place.ok ? TEXT[this.language].unknownPincode : '');
    $('#answer-title').focus();
  }

  showError(message) {
    $('#form-error').textContent = message;
  }

  renderAnswer() {
    $('#answer').hidden = !this.answer;
    if (!this.answer) return;
    const { place, office, plan } = this.answer;
    const words = TEXT[this.language];
    const rows = [[words.office, office.office], [words.level, words.levels[office.level]]];
    if (place?.ok) {
      rows.push([words.district, place.districts.join(` ${words.or} `) + (place.certain ? '' : ` (${words.unsure})`)]);
    }
    rows.push([words.actBy, this.formatDate(plan.actBy.date)]);
    if (plan.next) rows.push([words.next, plan.next.authority]);
    rows.push([words.rule, [...office.rules, plan.rule].join('; ')]);
    $('#answer-list').replaceChildren(...rows.flatMap(([label, text]) => {
      const term = document.createElement('dt');
      term.textContent = label;
      const detail = document.createElement('dd');
      detail.textContent = text;
      return [term, detail];
    }));
    $('#urgent').hidden = !office.urgent;
  }

  formatDate(iso) {
    return new Intl.DateTimeFormat(`${this.language}-IN`, { timeZone: 'UTC', dateStyle: 'full' })
      .format(new Date(`${iso}T00:00:00Z`));
  }

  /** Put a letter in the editable boxes. It is not sent anywhere. */
  setLetter(input) {
    const checked = checkLetter(input);
    if (!checked.ok) return checked;
    const { ok, ...letter } = checked;
    this.letter = letter;
    for (const field of LETTER_FIELDS) $(`#${field}`).value = letter[field];
    $('#letter-office').textContent = letter.office;
    this.showLetter(true);
    return { ok, ...this.getState() };
  }

  clearLetter() {
    this.letter = null;
    this.showLetter(false);
  }

  showLetter(shown) {
    $('#letter').hidden = !shown;
    $('#no-letter').hidden = shown;
  }

  openWhatsapp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(this.letter.whatsapp)}`, '_blank', 'noopener');
  }

  openEmail() {
    // Mail programs want CRLF line breaks. The citizen fills in the address.
    const body = this.letter.emailBody.replace(/\r?\n/g, '\r\n');
    location.href = `mailto:?subject=${encodeURIComponent(this.letter.emailSubject)}&body=${encodeURIComponent(body)}`;
  }

  /** What the page shows now, as plain data the assistant can read. */
  getState() {
    return {
      today: describeDate(todayInIndia()),
      pageLanguage: this.language,
      letter: this.letter ? { ...this.letter } : null,
      sent: 'This page cannot send anything. The citizen presses Open in WhatsApp or Open in email, then sends it from there.',
      coverage: 'Office rules cover the listed issues. Pincode data covers only parts of Maharashtra.',
    };
  }
}

export const desk = new Desk();

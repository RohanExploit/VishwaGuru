// Buttons that ask the assistant a ready question, so nobody has to think of one first.

/** Show the questions in `box`. A press puts the question in the chat and sends it. */
export function showExamples(box, label, questions) {
  const title = document.createElement('span');
  title.textContent = label;
  box.replaceChildren(title, ...questions.map((question) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = question;
    button.addEventListener('click', () => {
      document.querySelector('#ns-input').value = question;
      document.querySelector('#ns-send').click();
    });
    return button;
  }));
  box.hidden = false;
}

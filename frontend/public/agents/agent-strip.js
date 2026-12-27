// Shows the five agents above the chat, and which of them is working or has answered.
// It listens to the runtime's own trace, so it shows what ran, not what we expected to run.
export function showAgents(box, trace, getWords) {
  const states = new Map();
  const render = () => {
    const { names, working, answered } = getWords();
    box.replaceChildren(...Object.entries(names).map(([id, name]) => {
      const item = document.createElement('li');
      const state = states.get(id);
      item.textContent = name;
      if (state) {
        item.className = state;
        const mark = document.createElement('small');
        mark.textContent = state === 'working' ? working : answered;
        item.append(' ', mark);
      }
      return item;
    }));
  };
  trace.addEventListener('event', ({ detail }) => {
    if (detail.kind !== 'agent' || detail.phase === 'update') return;
    if (detail.phase === 'start' && detail.isTopFrontMan) states.clear();
    states.set(detail.agent, detail.phase === 'start' ? 'working' : 'answered');
    render();
  });
  render();
  box.hidden = false;
  return render;
}

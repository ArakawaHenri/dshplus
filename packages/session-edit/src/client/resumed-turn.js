// DSH renders a stopped turn's summary and interrupted reply independently.
// Scope their visibility to this Chat flow and keep the native reply and footer.
function stoppedLabelStyles(snapshot, turn) {
  const nodes = keys => keys.map(key => snapshot.nodes.get(key)).filter(Boolean);
  const next = nodes(snapshot.locations.getStep(turn + 1, 1));
  // The first assistant row appears after the step's inputs have been admitted.
  // A new prompt or notification starts separate work and keeps the stop label.
  if (!next.some(node => node.kind === 'assistant-step')) return '';
  const hasNewInput = next.some(({ kind, data }) => {
    if (kind === 'turn-trigger') return data.source?.kind !== 'retry' || data.content?.length !== 0;
    return kind === 'user' || kind === 'steering';
  });
  if (hasNewInput) return '';

  const scope = `[data-chat-flow]:not([data-step-process-content]):has([data-dshplus-resumed-turn="${turn}"])`;
  const seat = '> [data-slot="conversation.chat.node"]';
  const summary = `${scope} [data-chat-flow-kind="turn-process"][data-chat-turn="${turn}"] ${seat}`;
  const labels = [`${summary} > span[role="status"]`, `${summary} > button[data-turn-process]:disabled`];
  for (const node of nodes(snapshot.locations.getTurn(turn))) {
    if (node.kind !== 'assistant-step' || node.data.status !== 'interrupted') continue;
    const reply = `${scope} [data-chat-flow-kind="assistant-step"][data-chat-node-key=${CSS.escape(node.key)}]`;
    const hasResponse = node.data.blocks.some(block => block.kind !== 'reasoning' && block.kind !== 'tool-call');
    const part = hasResponse ? ':not([data-chat-group-part="reasoning"])' : '';
    labels.push(`${reply}${part} ${seat} > div > div > span:last-child`);
  }
  return `${labels.join(',\n')} { display: none; }`;
}

export function createResumedTurnTail(React) {
  function ResumedTurnStyles({ turn, useChat }) {
    const css = useChat(snapshot => stoppedLabelStyles(snapshot, turn));
    return css ? React.createElement('style', { 'data-dshplus-resumed-turn': turn }, css) : null;
  }

  return function ResumedTurnTail({ turn, useChat }) {
    const reason = turn?.end?.data.reason;
    if (reason?.kind !== 'aborted' || reason.reason?.kind !== 'user') return null;
    return React.createElement(ResumedTurnStyles, { turn: turn.turn, useChat });
  };
}

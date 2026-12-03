const ADMITTED_WORK_KINDS = new Set([
  'assistant-step',
  'tool-call',
  'model-retry',
  'turn-max-tokens',
  'compaction',
]);

function escapeCssIdent(value) {
  if (typeof globalThis.CSS?.escape === 'function') return globalThis.CSS.escape(value);
  return String(value).replace(/[^a-zA-Z0-9_-]/g, ch => `\\${ch}`);
}

function isNewInput(node) {
  if (node.kind === 'turn-trigger') {
    return node.data.source?.kind !== 'retry' || node.data.content?.length !== 0;
  }
  return node.kind === 'user' || node.kind === 'steering';
}

function hasVisibleBlock(block) {
  if (block.kind === 'tool-call') return false;
  if (block.kind === 'text' || block.kind === 'reasoning') return block.text.trim() !== '';
  return true;
}

function subsequentTurns(snapshot, turn) {
  const turns = snapshot.timeline?.turns;
  const order = snapshot.timeline?.turnOrder;
  if (Array.isArray(order) && turns) {
    const index = order.indexOf(turn);
    if (index >= 0) {
      return order.slice(index + 1).map(number => [number, turns.get(number)]).filter(([, value]) => Boolean(value));
    }
  }
  const following = [];
  if (turns) {
    for (let candidate = turn + 1; ; candidate++) {
      const value = turns.get(candidate);
      if (!value) break;
      following.push([candidate, value]);
    }
    return following;
  }
  if (snapshot.locations.getTurn(turn + 1).length > 0 || snapshot.locations.getStep(turn + 1, 1).length > 0) {
    following.push([turn + 1, { status: 'closed' }]);
  }
  return following;
}

export function isTurnResumed(snapshot, turn, { continuing = false } = {}) {
  const nodes = keys => keys.map(key => snapshot.nodes.get(key)).filter(Boolean);
  const following = subsequentTurns(snapshot, turn);
  if (following.length === 0) return Boolean(continuing);

  for (const [number, nextTurn] of following) {
    const step1 = nodes(snapshot.locations.getStep(number, 1));
    // A new human prompt, steering claim, or trigger starts separate work and keeps the stop label.
    if (step1.some(isNewInput)) return false;

    const turnNodes = nodes(snapshot.locations.getTurn(number));
    if (turnNodes.some(node => ADMITTED_WORK_KINDS.has(node.kind))) return true;

    if (nextTurn.status === 'open') return Boolean(continuing);

    const endKind = nextTurn.end?.data?.reason?.kind;
    if (endKind === 'aborted' || endKind === 'interrupted') return true;
  }
  return false;
}

// DSH renders a stopped turn's summary and interrupted reply independently.
// Scope their visibility to this Chat flow and keep the native reply and footer.
export function stoppedLabelStyles(snapshot, turn, options) {
  if (!isTurnResumed(snapshot, turn, options)) return '';
  const nodes = keys => keys.map(key => snapshot.nodes.get(key)).filter(Boolean);

  const scope = `[data-chat-flow]:not([data-step-process-content]):has([data-dshplus-resumed-turn="${turn}"])`;
  const seat = '> [data-slot="conversation.chat.node"]';
  const summaryItem = `${scope} [data-chat-flow-kind="turn-process"][data-chat-turn="${turn}"]`;
  const summary = `${summaryItem} ${seat}`;
  const labels = [
    `${summaryItem}:has(${seat} > button[data-turn-process]:disabled)`,
    `${summary} > span[role="status"]`,
    `${summary} > button[data-turn-process]:disabled`,
  ];
  for (const node of nodes(snapshot.locations.getTurn(turn))) {
    if (node.kind !== 'assistant-step' || node.data.status !== 'interrupted') continue;
    const reply = `${scope} [data-chat-flow-kind="assistant-step"][data-chat-node-key=${escapeCssIdent(node.key)}]`;
    const blocks = node.data.blocks || [];
    const hasResponse = blocks.some(block => block.kind !== 'reasoning' && block.kind !== 'tool-call');
    const part = hasResponse ? ':not([data-chat-group-part="reasoning"])' : '';
    const hasBodyContent = blocks.some(hasVisibleBlock);
    labels.push(hasBodyContent ? `${reply}${part} ${seat} > div > div > span:last-child` : `${reply}${part}`);
  }
  return `${labels.join(',\n')} { display: none; }`;
}

export function createResumedTurnTail(React, { controller, useState } = {}) {
  const emptySession = { running: false, removed: false, pendingSubmissions: [] };

  function ResumedTurnStyles({ turn, endSeq, sessionId, useChat, useSession }) {
    const hasSessionHook = typeof useSession === 'function';
    const session = hasSessionHook
      ? useSession(state => state)
      : emptySession;
    const running = Boolean(session?.running);
    const removed = Boolean(session?.removed);
    const pendingTranscript = Boolean(
      session?.pendingSubmissions?.some(item => item.placement === 'transcript' || item.placement === 'steering'),
    );
    const resumingHeadSeq = useState ? useState(state => state.resuming?.[sessionId] ?? null) : null;
    const busy = controller ? controller.isBusy(sessionId, 'continue') : false;
    const sawRunning = React.useRef(false);
    const sawTail = React.useRef(false);

    const activeSeqMatch =
      resumingHeadSeq === true ||
      (typeof resumingHeadSeq === 'number' && (endSeq === undefined || endSeq <= resumingHeadSeq));

    const tailFlags = useChat(snapshot => {
      const turns = snapshot.timeline?.turns;
      const next = turns?.get(turn + 1);
      const order = snapshot.timeline?.turnOrder;
      const latestTurnNumber = Array.isArray(order) && order.length > 0 ? order.at(-1) : undefined;
      const latest = latestTurnNumber === undefined ? undefined : turns?.get(latestTurnNumber);
      const isTailOrOpenNext = next === undefined || next.status === 'open';
      const nextClosed = next !== undefined && next.status === 'closed';
      const resumedTurnClosed =
        typeof resumingHeadSeq === 'number' &&
        latest !== undefined &&
        latest.status === 'closed' &&
        typeof latest.start?.seq === 'number' &&
        latest.start.seq > resumingHeadSeq;
      return (isTailOrOpenNext ? 1 : 0) | (nextClosed ? 2 : 0) | (resumedTurnClosed ? 4 : 0);
    });
    const isTailOrOpenNext = (tailFlags & 1) !== 0;
    const nextClosed = (tailFlags & 2) !== 0;
    const resumedTurnClosed = (tailFlags & 4) !== 0;

    React.useEffect(() => {
      if (!controller || !sessionId || resumingHeadSeq === null) {
        sawRunning.current = false;
        sawTail.current = false;
        return;
      }
      if (running) sawRunning.current = true;
      if (activeSeqMatch && isTailOrOpenNext) sawTail.current = true;
      const tailSettled = resumedTurnClosed || (sawTail.current && (sawRunning.current || nextClosed));
      if (removed || pendingTranscript || (!busy && !running && tailSettled)) {
        sawRunning.current = false;
        sawTail.current = false;
        controller.clearResuming(sessionId);
      }
    }, [
      sessionId,
      resumingHeadSeq,
      activeSeqMatch,
      running,
      removed,
      pendingTranscript,
      busy,
      isTailOrOpenNext,
      nextClosed,
      resumedTurnClosed,
    ]);

    const continuing = Boolean(activeSeqMatch && !pendingTranscript);
    const css = useChat(snapshot => stoppedLabelStyles(snapshot, turn, { continuing }));
    return css ? React.createElement('style', { 'data-dshplus-resumed-turn': turn }, css) : null;
  }

  return function ResumedTurnTail({ turn, sessionId, useChat, useSession }) {
    const reason = turn?.end?.data.reason;
    if (reason?.kind !== 'aborted' || reason.reason?.kind !== 'user') return null;
    return React.createElement(ResumedTurnStyles, {
      turn: turn.turn,
      endSeq: turn.end?.seq,
      sessionId,
      useChat,
      useSession,
    });
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { isTurnResumed, stoppedLabelStyles } from '../src/client/resumed-turn.js';

function createSnapshot({ turns = [], nodes = [], steps = [], turnLocations = [] } = {}) {
  const nodeMap = new Map(nodes.map(node => [node.key, node]));
  const stepMap = new Map(steps.map(([turn, step, keys]) => [`${turn}:${step}`, keys]));
  const turnNodeMap = new Map(turnLocations.map(([turn, keys]) => [turn, keys]));
  const turnMap = new Map(turns.map(entry => [entry.turn, entry]));
  return {
    nodes: nodeMap,
    timeline: {
      turnOrder: turns.map(entry => entry.turn),
      turns: turnMap,
    },
    locations: {
      getStep: (turn, step) => stepMap.get(`${turn}:${step}`) ?? [],
      getTurn: turn => turnNodeMap.get(turn) ?? [],
    },
  };
}

test('keeps stopped labels when no subsequent turn exists and not continuing', () => {
  const snapshot = createSnapshot({
    turns: [{ turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } }],
    nodes: [{ key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } }],
    turnLocations: [[1, ['a1']]],
  });
  assert.equal(isTurnResumed(snapshot, 1), false);
  assert.equal(stoppedLabelStyles(snapshot, 1), '');
});

test('hides stopped labels immediately when continuing before Turn 2 tokens arrive', () => {
  const snapshot = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'open' },
    ],
    nodes: [{ key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } }],
    turnLocations: [[1, ['a1']], [2, []]],
  });
  assert.equal(isTurnResumed(snapshot, 1, { continuing: true }), true);
  assert.equal(isTurnResumed(snapshot, 1, { continuing: false }), false);
  const css = stoppedLabelStyles(snapshot, 1, { continuing: true });
  assert.match(css, /\[data-chat-flow-kind="turn-process"\]\[data-chat-turn="1"\]:has\(/);
  assert.match(css, /\[data-chat-node-key=a1\]:not\(\[data-chat-group-part="reasoning"\]\)/);
});

test('hides stopped labels when resumed turn starts with a tool call in step 1 and replies in step 2', () => {
  const snapshot = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
    ],
    nodes: [
      { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
      { key: 't2', kind: 'tool-call', data: {} },
      { key: 'a2', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Done' }] } },
    ],
    steps: [
      [2, 1, ['t2']],
      [2, 2, ['a2']],
    ],
    turnLocations: [[1, ['a1']], [2, ['t2', 'a2']]],
  });
  assert.equal(isTurnResumed(snapshot, 1), true);
  assert.notEqual(stoppedLabelStyles(snapshot, 1), '');
});

test('keeps stopped labels when next turn begins with a user prompt, steering claim, or notification trigger', () => {
  for (const trigger of [
    { key: 'u2', kind: 'user', data: {} },
    { key: 's2', kind: 'steering', data: {} },
    { key: 'tr2', kind: 'turn-trigger', data: { source: { kind: 'schedule' }, content: [{ type: 'text', text: 'Run' }] } },
  ]) {
    const snapshot = createSnapshot({
      turns: [
        { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
        { turn: 2, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
      ],
      nodes: [
        { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
        trigger,
        { key: 'a2', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Reply' }] } },
      ],
      steps: [[2, 1, [trigger.key, 'a2']]],
      turnLocations: [[1, ['a1']], [2, [trigger.key, 'a2']]],
    });
    assert.equal(isTurnResumed(snapshot, 1), false, `expected ${trigger.kind} to keep stopped label`);
    assert.equal(isTurnResumed(snapshot, 1, { continuing: true }), false);
  }
});

test('keeps labels hidden when steering is admitted in step 2 of the continued turn', () => {
  const snapshot = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
    ],
    nodes: [
      { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
      { key: 'a2_1', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'tool-call' }] } },
      { key: 's2_2', kind: 'steering', data: {} },
      { key: 'a2_2', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Done' }] } },
    ],
    steps: [
      [2, 1, ['a2_1']],
      [2, 2, ['s2_2', 'a2_2']],
    ],
    turnLocations: [[1, ['a1']], [2, ['a2_1', 's2_2', 'a2_2']]],
  });
  assert.equal(isTurnResumed(snapshot, 1), true);
});

test('allows native empty retry trigger and runtime-context continuation injections', () => {
  for (const marker of [
    { key: 'r2', kind: 'turn-trigger', data: { source: { kind: 'retry' }, content: [] } },
    { key: 'c2', kind: 'context', data: { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'ctx' }] } },
  ]) {
    const snapshot = createSnapshot({
      turns: [
        { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
        { turn: 2, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
      ],
      nodes: [
        { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
        marker,
        { key: 'a2', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Done' }] } },
      ],
      steps: [[2, 1, [marker.key, 'a2']]],
      turnLocations: [[1, ['a1']], [2, [marker.key, 'a2']]],
    });
    assert.equal(isTurnResumed(snapshot, 1), true);
  }
});

test('handles chained empty stopped/errored continuations cleanly', () => {
  const emptyErrorTurn2 = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'closed', end: { data: { reason: { kind: 'error', error: { code: 'TIMEOUT' } } } } },
    ],
    nodes: [{ key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } }],
    turnLocations: [[1, ['a1']], [2, []]],
  });
  assert.equal(isTurnResumed(emptyErrorTurn2, 1), false);

  const recoveredTurn3 = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'closed', end: { data: { reason: { kind: 'error', error: { code: 'TIMEOUT' } } } } },
      { turn: 3, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
    ],
    nodes: [
      { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
      { key: 'a3', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Recovered' }] } },
    ],
    steps: [[3, 1, ['a3']]],
    turnLocations: [[1, ['a1']], [2, []], [3, ['a3']]],
  });
  assert.equal(isTurnResumed(recoveredTurn3, 1), true);

  const doubleStoppedBeforeOutput = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 3, status: 'closed', end: { data: { reason: { kind: 'completed' } } } },
    ],
    nodes: [
      { key: 'a1', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'text', text: 'Partial' }] } },
      { key: 'a3', kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'Finished' }] } },
    ],
    steps: [[3, 1, ['a3']]],
    turnLocations: [[1, ['a1']], [2, []], [3, ['a3']]],
  });
  assert.equal(isTurnResumed(doubleStoppedBeforeOutput, 1), true);
  assert.equal(isTurnResumed(doubleStoppedBeforeOutput, 2), true);
});

test('scopes assistant-step hiding for reasoning-only and empty interrupted steps', () => {
  const snapshot = createSnapshot({
    turns: [
      { turn: 1, status: 'closed', end: { data: { reason: { kind: 'aborted', reason: { kind: 'user' } } } } },
      { turn: 2, status: 'open' },
    ],
    nodes: [
      { key: 'reason', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'reasoning', text: 'Thinking' }] } },
      { key: 'empty', kind: 'assistant-step', data: { status: 'interrupted', blocks: [{ kind: 'tool-call' }] } },
      { key: 'a2', kind: 'assistant-step', data: { status: 'running', blocks: [{ kind: 'text', text: 'More' }] } },
    ],
    steps: [[2, 1, ['a2']]],
    turnLocations: [[1, ['reason', 'empty']], [2, ['a2']]],
  });
  const css = stoppedLabelStyles(snapshot, 1);
  assert.ok(css.includes('[data-chat-node-key=reason] > [data-slot="conversation.chat.node"] > div > div > span:last-child'));
  assert.ok(!css.includes('[data-chat-node-key=reason]:not('));
  assert.match(css, /\[data-chat-node-key=empty\](?:,|\s*\{)/);
  assert.ok(!css.includes('[data-chat-node-key=empty] >'));
});

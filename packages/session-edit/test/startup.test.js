import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { buildClientSource } from '../../../scripts/build.mjs';

const clientSource = await buildClientSource('session-edit');

test('session-edit client bundle registers under @dshplus/session-edit and clears projections on cross-window rewrite', async () => {
  let module;
  runInNewContext(clientSource, {
    window: { __ModuleLoader__: { load: entry => { module = entry; } } },
  });
  assert.equal(module.id, '@dshplus/session-edit');

  const plugin = module.factory(name => {
    if (name === 'react') return { createElement: () => null, Fragment: Symbol('Fragment') };
    if (name === 'react-dom') return { createPortal: () => null };
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return {};
    throw new Error(`Unexpected module: ${name}`);
  });
  assert.deepEqual([...plugin.inject], ['remote']);

  let cleared = 0;
  let aborted = 0;
  let refreshed = 0;
  const slots = new Set();
  const listeners = new Map();
  const mounted = [];
  const manager = {
    projectionStores: new Map([['closed-session', { clear: () => { cleared++; } }]]),
    projectionInflight: new Map([['closed-session', { controller: { abort: () => { aborted++; } } }]]),
    projectionLoads: new Map([['closed-session', { state: 'ready' }]]),
    handleSessionAdded() {},
  };

  const services = {
    remote: {
      $mount: async contribution => { mounted.push(contribution); },
      $on: (event, fn) => {
        const set = listeners.get(event) ?? new Set();
        listeners.set(event, set);
        set.add(fn);
        return () => set.delete(fn);
      },
      sessionEdit: { inspect: async () => ({ ok: true, value: {} }), execute: async () => ({ ok: true, value: {} }) },
    },
    slots: {
      inject: (_name, fn) => {
        const dispose = fn();
        if (typeof dispose === 'function') disposers.push(dispose);
        return dispose;
      },
      register: options => {
        const key = `${options.name}:${options.key || options.id || ''}`;
        slots.add(key);
        return () => slots.delete(key);
      },
    },
    locale: { register: () => () => {}, bind: () => key => key, subscribe: () => () => {}, getSnapshot: () => 'en' },
    sessions: { binding: () => undefined, manager, refresh: async () => { refreshed++; } },
    uiWorkspace: { openSession: () => {} },
    conversation: { blocks: { storeFor: () => {} } },
  };

  const disposers = [];
  const ctx = {
    ...services,
    effect: fn => { const d = fn(); if (typeof d === 'function') disposers.push(d); return d; },
    inject: (_deps, fn) => { fn(ctx); return { dispose: () => { for (const d of disposers.reverse()) d(); } }; },
  };

  await plugin.apply(ctx);
  assert.equal(mounted.length, 1);
  assert.equal(mounted[0].package, '@dshplus/session-edit');
  assert.ok(slots.has('conversation.chat.node:user'));
  assert.ok(slots.has('conversation.chat.node:steering'));
  assert.ok(slots.has('conversation.input.right:dshplus-session-edit.primary'));
  assert.ok(slots.has('shell.overlay:dshplus-session-edit.dialog'));

  for (const fn of listeners.get('api-session/removed') ?? []) fn('closed-session');
  for (const fn of listeners.get('api-session/added') ?? []) fn({ sessionId: 'closed-session' });
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.equal(cleared, 1);
  assert.equal(aborted, 1);
  assert.equal(refreshed, 1);
  assert.equal(manager.projectionLoads.has('closed-session'), false);

  for (const d of disposers.reverse()) d();
  assert.equal(slots.size, 0);
});

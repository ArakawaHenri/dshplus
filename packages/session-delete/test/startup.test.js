import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { buildClientSource } from '../../../scripts/build.mjs';

const clientSource = await buildClientSource('session-delete');

test('session-delete client bundle registers under @dshplus/session-delete and cleans up on dispose', async () => {
  let module;
  runInNewContext(clientSource, {
    window: { __ModuleLoader__: { load: entry => { module = entry; } } },
  });
  assert.equal(module.id, '@dshplus/session-delete');

  const plugin = module.factory(name => {
    if (name === 'react') return { createElement: () => null, Fragment: Symbol('Fragment') };
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return {};
    throw new Error(`Unexpected module: ${name}`);
  });
  assert.deepEqual([...plugin.inject], ['remote']);

  const mounted = [];
  const slots = new Set();
  const menus = new Set();
  const disposers = [];

  const ctx = {
    remote: {
      $mount: async contribution => { mounted.push(contribution); },
      $on: () => () => {},
      sessionDelete: { deleteArchived: async () => ({ ok: true, value: { warnings: [] } }) },
    },
    slots: {
      inject: (_name, fn) => fn(),
      register: options => {
        const key = `${options.name}:${options.key || options.id || ''}`;
        slots.add(key);
        return () => slots.delete(key);
      },
    },
    locale: { register: () => () => {}, bind: () => key => key, subscribe: () => () => {}, getSnapshot: () => 'en' },
    sessions: { list: { getSnapshot: () => ({ ids: [], byId: {} }) }, refresh: async () => {} },
    workspaces: { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }) } },
    contextMenus: {
      register: item => {
        menus.add(item.id);
        return () => menus.delete(item.id);
      },
    },
    remoteAccess: { whenAccess: (_action, fn) => fn() },
    effect: fn => { const d = fn(); if (typeof d === 'function') disposers.push(d); return d; },
    inject: (_deps, fn) => { fn(ctx); return { dispose: () => { for (const d of disposers.reverse()) d(); } }; },
  };

  await plugin.apply(ctx);
  assert.equal(mounted.length, 1);
  assert.equal(mounted[0].package, '@dshplus/session-delete');
  assert.ok(slots.has('contextMenu.icon:dshplus.trash'));
  assert.ok(slots.has('shell.overlay:dshplus-session-delete.dialog'));
  assert.ok(menus.has('dshplus-session-delete.delete'));

  for (const d of disposers.reverse()) d();
  assert.equal(menus.size, 0);
});

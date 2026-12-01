import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import Schema from '@deepseek-ai/schemastery';
import * as nativeSearchPlugin from '../src/index.js';
import { listNativeSearchModels } from '../src/index.js';
import { buildEnableRouteOps, buildModelToggleOps } from '../src/client/ops.js';
import { PI_AI_PLUGIN } from '../src/routes.js';
import { buildClientSource } from '../../../scripts/build.mjs';

const clientSource = await buildClientSource('native-search');

function snapshotStore(initial) {
  let snapshot = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(value) {
      snapshot = value;
      for (const listener of listeners) listener();
    },
  };
}

function findNodes(node, predicate, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children || []) findNodes(child, predicate, out);
  return out;
}

test('Loader Entry.update commits volatile native-search config live without remounting', async () => {
  const ctx = new Context();
  const registered = [];
  ctx.provide('web', {
    searchProviders: new Map(),
    registerSearchProvider(provider) {
      registered.push(provider);
      return () => {};
    },
  });
  await ctx.plugin(Loader).await();
  const loader = ctx.get('loader');
  loader.builtins['dshplus-native-search'] = nativeSearchPlugin;

  await loader.create({
    id: 'dshplus-native-search',
    name: 'cordis:dshplus-native-search',
    config: {
      routes: { gw: { models: { m1: { nativeSearch: true } } } },
    },
  });
  await loader.await();
  const entry = loader.resolve('dshplus-native-search');
  const initialUid = entry.fiber.uid;
  assert.equal(registered.length, 1);
  const provider = registered[0];
  assert.equal(provider.config.routes.gw.models.m1.nativeSearch, true);

  await entry.update({
    config: {
      routes: { gw: { models: { m1: { nativeSearch: false } } } },
    },
  });
  assert.equal(entry.fiber.uid, initialUid, 'volatile update must keep the same fiber');
  assert.equal(registered.length, 1, 'volatile update must not remount plugin');
  assert.equal(provider.config.routes.gw.models.m1.nativeSearch, false);

  // Client configForms rehydrates the serialized schema envelope and validates the JSON-decoded value.
  const rehydrated = new Schema(nativeSearchPlugin.Config.toJSON());
  const validated = rehydrated(JSON.parse(JSON.stringify(provider.config)));
  assert.equal(validated.routes.get().gw.models.m1.nativeSearch, false);

  await ctx.fiber.dispose();
});

test('listNativeSearchModels classifies supported and unsupported routes with per-model states', async () => {
  const ctx = {
    get(name) {
      if (name === 'llm') {
        return {
          listProviders: () => [
            { id: 'magpie-anthropic', name: 'Magpie · Anthropic' },
            { id: 'magpie-responses', name: 'Magpie · Responses' },
            { id: 'magpie', name: 'Magpie' },
          ],
          listModels: async (id) => {
            if (id === 'magpie-anthropic') {
              return [
                { id: 'claude-a', name: 'Claude A' },
                { id: 'claude-b', name: 'Claude B' },
              ];
            }
            if (id === 'magpie-responses') return [{ id: 'gpt-5', name: 'GPT-5' }];
            return [{ id: 'chat-only', name: 'Chat Only' }];
          },
        };
      }
      if (name === 'loader') {
        return {
          entries: () => [
            {
              options: {
                name: PI_AI_PLUGIN,
                config: {
                  providers: {
                    'magpie-anthropic': { api: 'anthropic-messages', baseURL: 'http://127.0.0.1:3425' },
                    'magpie-responses': { api: 'openai-responses', baseURL: 'http://127.0.0.1:3425/v1' },
                    magpie: { api: 'openai-completions', baseURL: 'http://127.0.0.1:3425/v1' },
                  },
                },
              },
            },
          ],
        };
      }
      return undefined;
    },
  };

  const result = await listNativeSearchModels(ctx, {
    autoResolve: true,
    routes: {
      'magpie-anthropic': {
        models: { 'claude-b': { nativeSearch: false } },
      },
    },
  });

  assert.equal(result.providers.length, 3);
  assert.deepEqual(result.providers[0], {
    id: 'magpie-anthropic',
    name: 'Magpie · Anthropic',
    api: 'messages',
    supported: true,
    routeDisabled: false,
    models: [
      { id: 'claude-a', name: 'Claude A', enabled: true },
      { id: 'claude-b', name: 'Claude B', enabled: false },
    ],
  });
  assert.equal(result.providers[1].api, 'responses');
  assert.equal(result.providers[1].supported, true);
  assert.equal(result.providers[2].api, null);
  assert.equal(result.providers[2].supported, false);
});

test('buildModelToggleOps and buildEnableRouteOps emit clean set/unset operations', () => {
  assert.deepEqual(
    buildModelToggleOps({ base: {} }, 'gw', 'm1', false),
    [{ op: 'set', path: ['routes', 'gw', 'models', 'm1', 'nativeSearch'], value: false }],
  );
  assert.deepEqual(
    buildModelToggleOps({ base: {} }, 'gw', 'm1', true),
    [{ op: 'unset', path: ['routes', 'gw', 'models', 'm1'] }],
  );
  assert.deepEqual(
    buildModelToggleOps({ base: { routes: { gw: { models: { m1: { nativeSearch: false } } } } } }, 'gw', 'm1', true),
    [{ op: 'set', path: ['routes', 'gw', 'models', 'm1', 'nativeSearch'], value: true }],
  );
  assert.deepEqual(
    buildEnableRouteOps({ base: {} }, 'gw'),
    [{ op: 'unset', path: ['routes', 'gw', 'nativeSearch'] }],
  );
  assert.deepEqual(
    buildEnableRouteOps({ base: { routes: { gw: { nativeSearch: false } } } }, 'gw'),
    [{ op: 'set', path: ['routes', 'gw', 'nativeSearch'], value: true }],
  );
});

test('native-search client bundle mounts DSH Plus settings section under Agent Presets and saves model toggles', async () => {
  let module;
  runInNewContext(clientSource, {
    window: { __ModuleLoader__: { load: entry => { module = entry; } } },
  });
  assert.equal(module.id, '@dshplus/native-search');

  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => {
      if (typeof type === 'function') return type({ ...(props || {}), children });
      return { type, props: props || {}, children };
    },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
    useEffect(fn) {
      effects.push(fn);
    },
    useSyncExternalStore(subscribe, getSnapshot) {
      const unsub = subscribe(() => {});
      try { return getSnapshot(); } finally { unsub(); }
    },
  };
  const effects = [];
  const ui = {
    Switch: props => ({ type: 'switch', props, children: [] }),
    Input: props => ({ type: 'input', props, children: [] }),
    Button: ({ children = [], ...props }) => ({ type: 'button', props, children }),
    IconSearchOutlineRegular: () => ({ type: 'svg', props: {}, children: [] }),
  };

  const plugin = module.factory(name => {
    if (name === 'react') return React;
    if (name === '@deepseek-ai/dsh-client-ui-primitives') return ui;
    throw new Error(`Unexpected module: ${name}`);
  });
  assert.deepEqual([...plugin.inject], ['remote']);

  const slots = new Map();
  const mutations = [];
  const disposers = [];
  const mounted = [];
  let dictionaries;

  const formStore = snapshotStore({
    status: 'ready',
    value: { routes: { 'magpie-anthropic': { models: { 'claude-b': { nativeSearch: false } } } } },
    base: {},
    user: {},
    revision: 1,
    writable: true,
  });
  class MockConfigForm {
    constructor(store) {
      this.store = store;
    }
    getSnapshot() {
      return this.store.getSnapshot();
    }
    subscribe(listener) {
      return this.store.subscribe(listener);
    }
    async mutate(ops) {
      mutations.push(ops);
      return true;
    }
  }
  const form = new MockConfigForm(formStore);

  const listReply = {
    ok: true,
    value: {
      providers: [
        {
          id: 'magpie-anthropic',
          name: 'Magpie · Anthropic',
          api: 'messages',
          supported: true,
          routeDisabled: false,
          models: [
            { id: 'claude-a', name: 'Claude A', enabled: true },
            { id: 'claude-b', name: 'Claude B', enabled: false },
          ],
        },
        {
          id: 'magpie',
          name: 'Magpie',
          api: null,
          supported: false,
          routeDisabled: false,
          models: [{ id: 'chat-only', name: 'Chat Only', enabled: true }],
        },
      ],
    },
  };

  const ctx = {
    remote: {
      $mount: async contribution => { mounted.push(contribution); },
      $on: () => () => {},
      dshplusNativeSearch: {
        listModels: async () => listReply,
      },
    },
    slots: {
      inject: (_name, fn) => {
        const d = fn();
        if (typeof d === 'function') disposers.push(d);
        return d;
      },
      register: (options, component) => {
        const key = `${options.name}:${options.id}`;
        slots.set(key, { options, component });
        return () => slots.delete(key);
      },
    },
    locale: {
      register: (_ns, value) => { dictionaries = value; return () => {}; },
      bind: () => key => dictionaries.zh[key] ?? key,
      subscribe: () => () => {},
      getSnapshot: () => ({ language: 'zh', revision: 1 }),
    },
    configForms: {
      get(ns) {
        assert.equal(ns, 'dshplus-native-search');
        return form;
      },
    },
    remoteAccess: {
      whenAccess: (action, fn) => {
        assert.equal(action, 'dshplusNativeSearch/listModels');
        return fn();
      },
    },
    effect: fn => {
      const d = fn();
      if (typeof d === 'function') disposers.push(d);
      return d;
    },
    inject: (_deps, fn) => {
      fn(ctx);
      return { dispose: () => { for (const d of disposers.reverse()) d(); } };
    },
  };

  await plugin.apply(ctx);
  assert.equal(mounted.length, 1);
  assert.equal(mounted[0].package, '@dshplus/native-search');

  const sectionReg = slots.get('settings.section:dshplus');
  const iconReg = slots.get('settings.section.icon:dshplus');
  assert.ok(sectionReg, 'settings.section:dshplus must be registered');
  assert.ok(iconReg, 'settings.section.icon:dshplus must be registered');
  assert.equal(sectionReg.options.order, 25);
  assert.equal(sectionReg.options.label(), 'DSH Plus');

  // First render triggers useEffect -> loadCatalog()
  sectionReg.component({});
  assert.equal(effects.length, 1);
  effects[0]();
  await new Promise(resolve => setImmediate(resolve));

  const tree = sectionReg.component({});
  const switches = findNodes(tree, node => node.type === 'switch');
  assert.equal(switches.length, 2);
  assert.equal(switches[0].props.checked, true);
  assert.equal(switches[1].props.checked, false);

  await switches[0].props.onChange(false);
  await switches[1].props.onChange(true);
  assert.equal(mutations.length, 2);
  assert.equal(mutations[0][0].op, 'set');
  assert.deepEqual([...mutations[0][0].path], ['routes', 'magpie-anthropic', 'models', 'claude-a', 'nativeSearch']);
  assert.equal(mutations[0][0].value, false);
  assert.equal(mutations[1][0].op, 'unset');
  assert.deepEqual([...mutations[1][0].path], ['routes', 'magpie-anthropic', 'models', 'claude-b']);

  for (const d of disposers.reverse()) d();
  assert.equal(slots.size, 0);
});

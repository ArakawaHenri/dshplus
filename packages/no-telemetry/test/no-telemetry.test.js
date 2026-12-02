import test from 'node:test';
import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import * as noTelemetryPlugin from '../src/index.js';
import {
  TELEMETRY_PACKAGES,
  TELEMETRY_ROW_IDS,
  isTelemetryEntry,
} from '../src/index.js';

const FIBER_ACTIVE = 2;
const FIBER_DISPOSED = 4;

function createTrackedPlugin(label, events) {
  return {
    name: label,
    apply(ctx) {
      events.push(`start:${label}`);
      ctx.effect(() => () => {
        events.push(`stop:${label}`);
      });
    },
  };
}

const packageForRow = new Map(TELEMETRY_ROW_IDS.map((id, index) => [id, TELEMETRY_PACKAGES[index]]));

async function createLoader(ctx) {
  await ctx.plugin(Loader).await();
  const loader = ctx.get('loader');
  const tree = loader.root.tree;
  const importPlugin = tree.import.bind(tree);
  const aliases = new Map([...packageForRow].map(([id, pkg]) => [pkg, `cordis:${id}`]));
  tree.import = (name, stack) => importPlugin(aliases.get(name) ?? name, stack);
  return loader;
}

function telemetryRow(id, options = {}) {
  return { id, name: packageForRow.get(id), ...options };
}

test('matches official telemetry packages including custom ids but not ids on their own', () => {
  for (const [id, name] of packageForRow) {
    assert.equal(isTelemetryEntry({ options: { id, name } }), true);
    assert.equal(isTelemetryEntry({ options: { id, name: 'custom-pkg' } }), false);
    assert.equal(isTelemetryEntry({ options: { id: 'custom-row-id', name } }), true);
  }
  assert.equal(isTelemetryEntry({ options: { id: 'web', name: '@deepseek-ai/dsh-web' } }), false);
  assert.equal(isTelemetryEntry({ options: { id: 'dshplus-native-search', name: '@dshplus/native-search' } }), false);
  assert.equal(isTelemetryEntry(null), false);
});

test('suppresses running telemetry entries without committing to disk and restores them on unload', async () => {
  const ctx = new Context();
  const events = [];
  const commits = [];

  const loader = await createLoader(ctx);
  loader.commit = change => commits.push(change);
  loader.builtins['otel'] = createTrackedPlugin('otel', events);
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['product-analytics'] = createTrackedPlugin('product-analytics', events);
  loader.builtins['session-log-deepseek'] = createTrackedPlugin('session-log-deepseek', events);
  loader.builtins['normal-plugin'] = createTrackedPlugin('normal-plugin', events);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;

  await loader.root.update([
    telemetryRow('otel'),
    telemetryRow('session-telemetry-otel'),
    telemetryRow('product-analytics', { disabled: true }),
    telemetryRow('session-log-deepseek'),
    { id: 'normal-plugin', name: 'cordis:normal-plugin' },
  ]);
  await loader.await();

  assert.equal(loader.resolve('otel').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('session-telemetry-otel').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('product-analytics').disabled, true);
  assert.equal(loader.resolve('session-log-deepseek').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('normal-plugin').fiber.state, FIBER_ACTIVE);

  commits.length = 0;

  // Activate dshplus-no-telemetry.
  await loader.root.create({ id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' });
  await loader.await();

  assert.equal(commits.length, 0, 'suppressing telemetry must not persist changes to profile config');
  assert.equal(loader.resolve('otel').disabled, true);
  assert.equal(Object.hasOwn(loader.resolve('otel').options, 'disabled'), false);
  assert.equal(loader.resolve('otel').fiber.state, FIBER_DISPOSED);
  assert.equal(loader.resolve('session-telemetry-otel').disabled, true);
  assert.equal(loader.resolve('session-telemetry-otel').fiber.state, FIBER_DISPOSED);
  assert.equal(loader.resolve('session-log-deepseek').disabled, true);
  assert.equal(loader.resolve('session-log-deepseek').fiber.state, FIBER_DISPOSED);
  assert.equal(loader.resolve('normal-plugin').fiber.state, FIBER_ACTIVE);

  // Disabling dshplus-no-telemetry restores only the entries it suppressed, leaving
  // originally disabled entries (product-analytics) untouched.
  await loader.resolve('dshplus-no-telemetry').update({ disabled: true });
  await loader.await();

  assert.equal(loader.resolve('otel').disabled, false);
  assert.equal(loader.resolve('otel').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('session-telemetry-otel').disabled, false);
  assert.equal(loader.resolve('session-telemetry-otel').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('session-log-deepseek').disabled, false);
  assert.equal(loader.resolve('session-log-deepseek').fiber.state, FIBER_ACTIVE);
  assert.equal(loader.resolve('product-analytics').disabled, true, 'pre-disabled entry must remain disabled');
  assert.equal(commits.length, 0, 'restoring telemetry must not write to profile config');

  await ctx.fiber.dispose();
});

test('restores the latest configured telemetry state after a reload', async t => {
  const ctx = new Context();
  t.after(() => ctx.fiber.dispose());
  const events = [];
  const loader = await createLoader(ctx);
  loader.builtins.otel = createTrackedPlugin('otel', events);
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;

  const otel = telemetryRow('otel');
  const sessions = telemetryRow('session-telemetry-otel');
  const privacy = { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' };
  await loader.root.update([otel, { ...sessions, disabled: true }]);
  await loader.root.create(privacy);
  await loader.await();
  events.length = 0;

  await loader.root.update([{ ...otel, disabled: true }, { ...sessions, disabled: false }, privacy]);
  ctx.emit('app-boot/config-reload');
  await loader.await();
  assert.deepEqual(events, []);
  assert.equal(loader.resolve(sessions.id).disabled, true);
  assert.equal(loader.resolve(sessions.id).options.disabled, false);

  await loader.resolve(privacy.id).update({ disabled: true });
  await loader.await();
  assert.equal(loader.resolve(otel.id).disabled, true);
  assert.equal(loader.resolve(sessions.id).disabled, false);
  assert.deepEqual(events, ['start:session-telemetry-otel']);
});

test('blocks newly loaded telemetry entries before their apply executes and survives config reload', async () => {
  const ctx = new Context();
  const events = [];

  const loader = await createLoader(ctx);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['plugin-package-inventory-deepseek'] = createTrackedPlugin('plugin-package-inventory-deepseek', events);
  loader.builtins['normal-plugin'] = createTrackedPlugin('normal-plugin', events);

  await loader.root.update([
    { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' },
  ]);
  await loader.await();

  // Later reconciliation can add official telemetry rows to a running profile.
  await loader.root.update([
    { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' },
    telemetryRow('session-telemetry-otel'),
    telemetryRow('plugin-package-inventory-deepseek'),
    { id: 'normal-plugin', name: 'cordis:normal-plugin' },
  ]);
  ctx.emit('app-boot/config-reload');
  await loader.await();

  assert.equal(events.includes('start:session-telemetry-otel'), false, 'telemetry apply must never run');
  assert.equal(events.includes('start:plugin-package-inventory-deepseek'), false, 'inventory apply must never run');
  assert.equal(events.includes('start:normal-plugin'), true);
  assert.equal(loader.resolve('session-telemetry-otel').disabled, true);
  assert.equal(loader.resolve('plugin-package-inventory-deepseek').disabled, true);
  assert.equal(loader.resolve('normal-plugin').fiber.state, FIBER_ACTIVE);

  // Host shutdown must not resurrect telemetry entries.
  await ctx.fiber.dispose();
  assert.equal(events.includes('start:session-telemetry-otel'), false, 'host shutdown must not resurrect telemetry');
});

test('also stops telemetry that has already started in the same Loader update', async t => {
  const ctx = new Context();
  const events = [];
  const loader = await createLoader(ctx);
  t.after(() => ctx.fiber.dispose());
  const started = Promise.withResolvers();
  const tracked = createTrackedPlugin('otel', events);
  loader.builtins.otel = { ...tracked, apply(pluginCtx) {
    tracked.apply(pluginCtx);
    started.resolve();
  } };
  const tree = loader.root.tree;
  const importPlugin = tree.import.bind(tree);
  tree.import = async (name, stack) => {
    if (name === 'cordis:no-telemetry') await started.promise;
    return importPlugin(name, stack);
  };
  loader.builtins['no-telemetry'] = noTelemetryPlugin;
  await loader.root.update([
    telemetryRow('otel'),
    { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' },
  ]);
  await loader.await();
  assert.deepEqual(events, ['start:otel', 'stop:otel']);
  assert.equal(loader.resolve('otel').disabled, true);
});

test('releases the override when a shared row id is changed to an ordinary package', async t => {
  const ctx = new Context();
  const events = [];
  const loader = await createLoader(ctx);
  t.after(() => ctx.fiber.dispose());
  loader.builtins.otel = createTrackedPlugin('otel', events);
  loader.builtins['ordinary-plugin'] = createTrackedPlugin('ordinary-plugin', events);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;
  const privacy = { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' };
  const target = telemetryRow('otel', { id: 'custom-row' });
  await loader.root.update([privacy]);
  await loader.await();
  await loader.root.update([privacy, target]);
  await loader.await();
  const entry = loader.resolve(target.id);
  assert.equal(entry.disabled, true);

  await loader.root.update([privacy, { id: target.id, name: 'cordis:ordinary-plugin' }]);
  await loader.await();
  assert.equal(loader.resolve(target.id), entry);
  assert.equal(Object.hasOwn(entry, 'disabled'), false);
  assert.equal(entry.disabled, false);
  assert.equal(entry.fiber.state, FIBER_ACTIVE);
  assert.deepEqual(events, ['start:ordinary-plugin']);

  await loader.root.update([privacy]);
  await loader.await();
  assert.equal(Object.hasOwn(entry, 'disabled'), false);
});

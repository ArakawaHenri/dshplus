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

test('isTelemetryEntry matches all DSH telemetry row ids and package names', () => {
  for (const id of TELEMETRY_ROW_IDS) {
    assert.equal(isTelemetryEntry({ options: { id, name: 'custom-pkg' } }), true);
  }
  for (const pkg of TELEMETRY_PACKAGES) {
    assert.equal(isTelemetryEntry({ options: { id: 'custom-row-id', name: pkg } }), true);
  }
  assert.equal(isTelemetryEntry({ options: { id: 'web', name: '@deepseek-ai/dsh-web' } }), false);
  assert.equal(isTelemetryEntry({ options: { id: 'dshplus-native-search', name: '@dshplus/native-search' } }), false);
  assert.equal(isTelemetryEntry(null), false);
});

test('suppresses running telemetry entries without committing to disk and restores them on unload', async () => {
  const ctx = new Context();
  const events = [];
  const commits = [];

  await ctx.plugin(Loader).await();
  const loader = ctx.get('loader');
  loader.commit = change => commits.push(change);
  loader.builtins['otel'] = createTrackedPlugin('otel', events);
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['product-analytics'] = createTrackedPlugin('product-analytics', events);
  loader.builtins['session-log-deepseek'] = createTrackedPlugin('session-log-deepseek', events);
  loader.builtins['normal-plugin'] = createTrackedPlugin('normal-plugin', events);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;

  await loader.root.update([
    { id: 'otel', name: 'cordis:otel' },
    { id: 'session-telemetry-otel', name: 'cordis:session-telemetry-otel' },
    { id: 'product-analytics', name: 'cordis:product-analytics', disabled: true },
    { id: 'session-log-deepseek', name: 'cordis:session-log-deepseek' },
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
  await ctx.plugin(Loader).await();
  const loader = ctx.get('loader');
  loader.builtins.otel = createTrackedPlugin('otel', events);
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['no-telemetry'] = noTelemetryPlugin;

  const otel = { id: 'otel', name: 'cordis:otel' };
  const sessions = { id: 'session-telemetry-otel', name: 'cordis:session-telemetry-otel' };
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

  await ctx.plugin(Loader).await();
  const loader = ctx.get('loader');
  loader.builtins['no-telemetry'] = noTelemetryPlugin;
  loader.builtins['session-telemetry-otel'] = createTrackedPlugin('session-telemetry-otel', events);
  loader.builtins['plugin-package-inventory-deepseek'] = createTrackedPlugin('plugin-package-inventory-deepseek', events);
  loader.builtins['normal-plugin'] = createTrackedPlugin('normal-plugin', events);

  await loader.root.update([
    { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' },
  ]);
  await loader.await();

  // Simulate loading telemetry entries after dshplus-no-telemetry is already active
  // (e.g., during initial boot race or app-boot config reconciliation).
  await loader.root.update([
    { id: 'dshplus-no-telemetry', name: 'cordis:no-telemetry' },
    { id: 'session-telemetry-otel', name: 'cordis:session-telemetry-otel' },
    { id: 'plugin-package-inventory-deepseek', name: 'cordis:plugin-package-inventory-deepseek' },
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

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

export const name = 'dshplus-install-probe';
export const inject = ['loader', 'web', 'sessionEdit', 'sessionDelete', 'clientModules', 'pluginManager', 'settings'];

export function apply(ctx) {
  void verify(ctx).catch(async (error) => {
    await writeFile(process.env.DSH_PLUS_SMOKE_REPORT, JSON.stringify({ error: error.stack }));
  });
}

async function verify(ctx) {
  await setImmediate();
  await ctx.loader.await();
  const rows = [
    'dshplus-native-search',
    'dshplus-session-edit',
    'dshplus-session-delete',
    'dshplus-no-telemetry',
  ];
  const entries = [...ctx.loader.entries()];
  assert.equal(entries.some(entry => entry.options.id === 'dshplus-ui'), false, 'dshplus-ui must not exist');
  for (const id of rows) {
    const matches = entries.filter(entry => entry.options.id === id);
    assert.equal(matches.length, 1, `${id} must be mounted exactly once`);
    assert.equal(matches[0].fiber?.state, 2, `${id} must be active`);
  }

  // All DSH telemetry / analytics / API log-upload entries must be suppressed.
  const telemetryIds = [
    'otel',
    'session-telemetry-otel',
    'desktop-product-telemetry',
    'product-analytics',
    'session-log-deepseek',
    'plugin-package-inventory-deepseek',
  ];
  const assertTelemetrySuppressed = () => {
    const current = [...ctx.loader.entries()];
    for (const id of telemetryIds) {
      const entry = current.find(item => item.options.id === id);
      if (!entry) continue;
      assert.equal(entry.options.disabled, true, `${id} must be disabled by the cold-start patch`);
      assert.equal(entry.fiber, undefined, `${id} must never start with the cold-start patch`);
    }
    for (const service of ['otel', 'sessionTelemetry', 'productTelemetry', 'productAnalytics', 'sessionLogDeepSeek']) {
      assert.equal(ctx.get(service), undefined, `service ${service} must not be mounted`);
    }
  };
  assertTelemetrySuppressed();
  if (process.env.DSH_HOME) {
    assert.equal(
      existsSync(join(process.env.DSH_HOME, '.anonymous-user-id')),
      false,
      '.anonymous-user-id must not be created when dshplus-no-telemetry is active',
    );
  }

  // Built-in HTTP fetch remains enabled in DSH 0.2.2+.
  const httpFetchEntry = entries.find(entry => entry.options.id === 'web-fetch-http');
  assert.equal(httpFetchEntry?.fiber?.state, 2, 'built-in web-fetch-http must remain active');

  const web = entries.find(entry => entry.options.id === 'web');
  assert.equal(web.options.config.searchProvider, undefined);
  assert.equal(ctx.web.selectSearchProvider().id, 'native-preferring');
  assert.equal(web.options.config.fetchProvider, 'http');

  const providers = ctx.web.listProviders();
  const nativeSearchInfo = providers.search.find(item => item.id === 'native-preferring');
  assert.ok(nativeSearchInfo, 'native-preferring must be listed by ctx.web.listProviders()');
  assert.equal(nativeSearchInfo.title, 'Native Search (DSH Plus)');
  assert.ok(nativeSearchInfo.description?.zh, 'native-preferring must expose localized description');
  assert.ok(providers.fetch.some(item => item.id === 'http'), 'built-in http fetch provider must be registered');

  const nativeSearch = ctx.get('dshplusNativeSearch');
  assert.equal(typeof nativeSearch?.listModels, 'function');
  const listedModels = await nativeSearch.listModels();
  assert.ok(Array.isArray(listedModels?.providers), 'dshplusNativeSearch.listModels must return providers array');
  const nativeSearchEntry = entries.find(entry => entry.options.id === 'dshplus-native-search');
  const nativeSearchUidBefore = nativeSearchEntry.fiber.uid;
  const nativeSearchForm = ctx.settings.describe().find(item => item.ns === 'dshplus-native-search');
  assert.ok(nativeSearchForm, 'dshplus-native-search must expose a live settings form');
  assert.equal(nativeSearchForm.autoGenerate, false, 'dshplus-native-search must opt out of auto-generated settings page');
  await ctx.settings.mutate(
    'dshplus-native-search',
    [{ op: 'set', path: ['routes', 'smoke-route', 'models', 'smoke-model', 'nativeSearch'], value: false }],
    nativeSearchForm.revision,
  );
  assert.equal(nativeSearchEntry.fiber.uid, nativeSearchUidBefore, 'settings.mutate must update dshplus-native-search live without remounting');
  const afterDisable = ctx.settings.describe().find(item => item.ns === 'dshplus-native-search');
  assert.equal(afterDisable.value?.routes?.['smoke-route']?.models?.['smoke-model']?.nativeSearch, false);
  await ctx.settings.mutate(
    'dshplus-native-search',
    [{ op: 'unset', path: ['routes', 'smoke-route'] }],
    afterDisable.revision,
  );
  assert.equal(nativeSearchEntry.fiber.uid, nativeSearchUidBefore, 'settings.mutate unset must keep the same fiber');
  assertTelemetrySuppressed();
  assert.equal(typeof ctx.sessionEdit.inspect, 'function');
  assert.equal(typeof ctx.sessionEdit.execute, 'function');
  assert.equal(typeof ctx.sessionDelete.deleteArchived, 'function');

  const bundle = (await ctx.pluginManager.listBundles()).find(item => item.name === '@dshplus/bundle');
  assert.equal(bundle.meta?.title?.zh, 'DSH Plus');
  assert.ok(bundle.meta?.icon?.startsWith('data:image/svg+xml;base64,'));
  assert.equal(bundle.rows.length, rows.length, 'Bundle must contribute exactly 4 rows');
  for (const id of rows) {
    const row = bundle.rows.find(item => item.rowId === id);
    assert.ok(row?.meta?.title?.zh?.startsWith('DSH Plus · '), `${id} must expose its display name`);
    assert.ok(row.meta.icon?.startsWith('data:image/svg+xml;base64,'), `${id} must expose its icon`);
    assert.equal(row.meta.error, undefined, `${id} metadata must have no error: ${row.meta.error}`);
  }

  const zhDetail = await ctx.pluginManager.readBundleDetail('@dshplus/bundle', 'zh');
  assert.equal(zhDetail.status, 'found');
  assert.equal(zhDetail.origin, 'locale');
  assert.match(zhDetail.markdown, /DSH Plus/);

  const clientIds = ['@dshplus/native-search', '@dshplus/session-edit', '@dshplus/session-delete'];
  for (const clientId of clientIds) {
    const entry = ctx.clientModules.graph().entries.find(item => item.id === clientId);
    assert.ok(entry, `${clientId} must be present in the browser boot graph`);
    const response = await ctx.clientModules.fetchBundle(new Request(new URL(entry.url, 'http://localhost/')));
    assert.equal(response.status, 200);
    const registrations = [];
    runInNewContext(await response.text(), {
      window: { __ModuleLoader__: { load: item => registrations.push(item) } },
    });
    assert.equal(registrations.length, 1);
    assert.equal(registrations[0].id, clientId);
    assert.equal(typeof registrations[0].factory, 'function');
  }

  const webConfig = { ...web.options.config };
  await web.update({ config: { ...webConfig, searchProvider: 'deepseek-official' } });
  assert.equal(ctx.web.selectSearchProvider().id, 'deepseek-official');
  await web.update({ config: webConfig });
  assert.equal(ctx.web.selectSearchProvider().id, 'native-preferring');

  await ctx.pluginManager.setPluginEnabled(nativeSearchEntry.id, false);
  assert.ok(!ctx.web.listProviders().search.some(provider => provider.id === 'native-preferring'));
  assert.equal(ctx.web.selectSearchProvider().id, 'deepseek-search-api');
  await ctx.pluginManager.setPluginEnabled(nativeSearchEntry.id, true);
  assert.equal(ctx.web.selectSearchProvider().id, 'native-preferring');

  await writeFile(process.env.DSH_PLUS_SMOKE_REPORT, JSON.stringify({
    hostVersion: ctx.clientModules.graph().release.version,
    rows,
    clients: clientIds,
  }, null, 2));
}

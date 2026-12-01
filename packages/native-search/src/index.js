import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { Config, hasVolatileFields, nativeSearchEnabled, resolveConfig } from './config.js';
import { NativePreferringSearchProvider, PROVIDER_ID } from './provider.js';
import { remoteContribution } from './remote.js';
import { configuredPiAiModels, resolveRouteProfile, supportsNativeSearch } from './routes.js';

export { Config, PROVIDER_ID, NativePreferringSearchProvider, resolveConfig, remoteContribution };

export const name = 'dshplus-native-search';
export const inject = ['web'];

export async function listNativeSearchModels(ctx, config) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : ctx?.llm;
  if (!llm || typeof llm.listProviders !== 'function') {
    return { providers: [] };
  }
  const registered = llm.listProviders();
  const providers = await Promise.all(
    registered.map(async (provider) => {
      const profile = resolveRouteProfile(ctx, config, provider.id);
      const api = supportsNativeSearch(profile?.api) ? profile.api : null;
      const routeDisabled = config?.routes?.[provider.id]?.nativeSearch === false;
      let rawModels = [];
      if (typeof llm.listModels === 'function') {
        try {
          rawModels = await llm.listModels(provider.id);
        } catch {
          rawModels = [];
        }
      }
      if (!Array.isArray(rawModels) || rawModels.length === 0) {
        rawModels = configuredPiAiModels(ctx, provider.id);
      }
      const models = Array.isArray(rawModels)
        ? rawModels.map((model) => ({
            id: model.id,
            name: model.name || model.id,
            enabled: nativeSearchEnabled(config?.routes, provider.id, model.id),
          }))
        : [];
      return {
        id: provider.id,
        name: provider.name || provider.id,
        api,
        supported: api !== null,
        routeDisabled,
        models,
      };
    }),
  );
  return { providers };
}

export class DshPlusNativeSearchService extends TypertRemoteService {
  constructor(ctx, provider) {
    super(ctx, 'dshplusNativeSearch');
    this.provider = provider;
  }

  async listModels() {
    return listNativeSearchModels(this.ctx, this.provider.config);
  }
}

function preferNativeSearch(ctx, provider) {
  const web = ctx.web;
  const original = Object.getOwnPropertyDescriptor(web, 'selectSearchProvider');
  const select = original?.value ?? Object.getPrototypeOf(web)?.selectSearchProvider;
  if (typeof select !== 'function') return;

  // DSH uses the same selector for search and readiness. Keep the default
  // scoped to this plugin and leave explicit Web preferences in effect.
  function selectSearchProvider(llmProvider) {
    const configured = this.config.searchProvider.get() ?? this.searchProviderEnv;
    if (configured === undefined && provider.available()) return provider;
    return select.call(this, llmProvider);
  }

  ctx.effect(() => {
    Object.defineProperty(web, 'selectSearchProvider', {
      configurable: true,
      writable: true,
      value: selectSearchProvider,
    });
    return () => {
      if (Object.getOwnPropertyDescriptor(web, 'selectSearchProvider')?.value !== selectSearchProvider) return;
      if (original) Object.defineProperty(web, 'selectSearchProvider', original);
      else delete web.selectSearchProvider;
    };
  });
}

export function apply(ctx, rawConfig) {
  const liveConfig = hasVolatileFields(rawConfig)
    ? rawConfig
    : Config(rawConfig == null ? {} : structuredClone(rawConfig));
  const provider = new NativePreferringSearchProvider(ctx, liveConfig);
  ctx.web.registerSearchProvider(provider);
  preferNativeSearch(ctx, provider);

  if (typeof ctx.inject === 'function') {
    ctx.inject(['typert'], (typertCtx) => {
      new DshPlusNativeSearchService(typertCtx, provider);
      const contribution = remoteContribution();
      typertCtx.typert.register({
        package: contribution.package,
        face: 'host',
        schemas: [],
        model: { services: [], events: [], objects: [] },
        invocations: contribution.descriptors,
      });
    });

    ctx.inject(['settings'], (settingsCtx) => {
      if (typeof settingsCtx.settings?.configure === 'function') {
        settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
      }
    });
  }
}

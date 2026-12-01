import { inspect } from 'node:util';

import {
  dispatchNativeSearch,
  ERROR_CODES,
  resolveApiKey,
  SearchProviderError,
  abortedError,
  isAbortError,
  throwIfAborted,
} from './dispatch.js';
import { nativeSearchEnabled, unwrapConfig } from './config.js';
import { endpointFor, planSearch, resolveRouteProfile, supportsNativeSearch } from './routes.js';

export const PROVIDER_ID = 'native-preferring';

const DEEPSEEK_MODEL_ROUTES = new Set(['deepseek-official', 'deepseek-account']);

export class NativePreferringSearchProvider {
  id = PROVIDER_ID;
  title = 'Native Search (DSH Plus)';
  description = {
    en: 'Uses the current model’s built-in web search (Anthropic Messages / OpenAI Responses) first, falling back to DSH’s standard search when unavailable.',
    zh: '优先使用当前模型自带的联网搜索（Anthropic Messages / OpenAI Responses），不支持或失败时自动回退到 DSH 默认搜索。',
  };

  constructor(ctx, config, options = {}) {
    this.ctx = ctx;
    this._config = config;
    this.fetchImpl = options.fetchImpl;
  }

  get config() {
    return unwrapConfig(this._config);
  }

  available() {
    const context = this.currentRequestContext();
    if (this.resolveStandard(context?.provider) !== undefined) return true;
    return planSearch(this.ctx, this.config, context).kind === 'native';
  }

  async ready(llmProvider) {
    const providerId = llmProvider ?? this.currentRequestContext()?.provider;
    if (typeof providerId === 'string' && providerId.trim()) {
      const profile = resolveRouteProfile(this.ctx, this.config, providerId);
      if (
        profile &&
        supportsNativeSearch(profile.api) &&
        nativeSearchEnabled(this.config?.routes, providerId, undefined) &&
        endpointFor(profile.api, profile.baseURL, profile.path)
      ) {
        try {
          await resolveApiKey(this.ctx, profile);
          return true;
        } catch {
          // Native route lacks credentials; fall through to standard provider readiness.
        }
      }
    }
    const standard = this.resolveStandard(providerId);
    if (!standard) return false;
    if (typeof standard.available === 'function' && !standard.available()) return false;
    if (typeof standard.ready === 'function') return Boolean(await standard.ready(providerId));
    return true;
  }

  resolveStandard(llmProvider) {
    const registry = this.ctx.web?.searchProviders;
    if (!(registry instanceof Map)) return undefined;
    const configured = typeof this.config.standardProvider === 'string'
      ? this.config.standardProvider.trim()
      : '';
    if (configured && configured !== 'auto') {
      if (configured === PROVIDER_ID) return undefined;
      const provider = registry.get(configured);
      if (!provider || provider === this) return undefined;
      return provider;
    }
    const preferred = DEEPSEEK_MODEL_ROUTES.has(llmProvider)
      ? ['deepseek-official', 'deepseek-search-api']
      : ['deepseek-search-api', 'deepseek-official'];
    const candidates = [];
    const seen = new Set([PROVIDER_ID]);
    for (const id of [...preferred, ...registry.keys()]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const provider = registry.get(id);
      if (provider && provider !== this) candidates.push(provider);
    }
    return candidates.find((provider) => (typeof provider.available === 'function' ? provider.available() : true))
      ?? candidates[0];
  }

  currentRequestContext() {
    const agents = typeof this.ctx.get === 'function' ? this.ctx.get('agents') : this.ctx.agents;
    return agents?.currentInitiator?.()?.session?.requestContext?.();
  }

  async search(request, signal) {
    throwIfAborted(signal);
    const plan = planSearch(this.ctx, this.config, this.currentRequestContext());
    if (plan.kind === 'standard') return this.standardSearch(request, signal, plan);
    try {
      return await dispatchNativeSearch({
        ctx: this.ctx,
        api: plan.api,
        profile: plan.profile,
        request,
        defaults: this.config,
        signal,
        fetchImpl: this.fetchImpl,
      });
    } catch (error) {
      if (signal?.aborted) throw abortedError(signal);
      if (isAbortError(error)) throw error;
      return this.standardSearch(request, signal, {
        providerId: plan.providerId,
        model: plan.model,
        reason: 'native-failed',
        error,
      });
    }
  }

  async standardSearch(request, signal, plan) {
    const provider = this.resolveStandard(plan.providerId);
    if (this.config.debug === true && typeof this.ctx.logger?.info === 'function') {
      this.ctx.logger.info(
        'dshplus-native-search: route "%s" model "%s" selected ordinary search "%s" [%s]%s',
        plan.providerId ?? 'unknown',
        plan.model ?? 'unknown',
        provider?.id ?? this.config.standardProvider,
        plan.reason,
        plan.reason === 'native-failed' ? `: ${inspect(plan.error, { colors: false })}` : '',
      );
    }
    if (!provider) {
      throw new SearchProviderError(
        `no ordinary web search provider is registered as "${this.config.standardProvider}"`,
        ERROR_CODES.STANDARD_MISSING,
      );
    }
    return provider.search(request, signal);
  }
}

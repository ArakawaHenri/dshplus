import { inspect } from 'node:util';
import { WebRuntime } from '@deepseek-ai/dsh-web';

import { dispatchNativeSearch, resolveApiKey, abortedError, isAbortError, throwIfAborted } from './dispatch.js';
import { unwrapConfig } from './config.js';
import { planSearch } from './routes.js';

export const PROVIDER_ID = 'native-preferring';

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

  available(llmProvider) {
    const plan = this.plan(llmProvider);
    if (plan.kind === 'native') return true;
    try {
      return Boolean(this.resolveStandard(plan.providerId));
    } catch (error) {
      // Let execution report the ambiguity instead of appearing unavailable.
      return error?.code === 'WEB_PROVIDER_AMBIGUOUS';
    }
  }

  async ready(llmProvider) {
    const plan = this.plan(llmProvider);
    if (plan.kind === 'native') {
      try {
        await resolveApiKey(this.ctx, plan.profile);
        return true;
      } catch {
        // A native credential miss can still be served by ordinary search.
      }
    }
    let standard;
    try {
      standard = this.resolveStandard(plan.providerId);
    } catch (error) {
      return error?.code === 'WEB_PROVIDER_AMBIGUOUS';
    }
    return await standard.ready?.(plan.providerId) ?? true;
  }

  resolveStandard(llmProvider) {
    const registry = this.ctx.web?.searchProviders;
    const searchProviders = new Map(registry instanceof Map ? registry : []);
    searchProviders.delete(PROVIDER_ID);
    const configured = this.config.standardProvider?.trim();
    const configuredId = !configured || configured === 'auto' ? undefined : configured;
    // Run DSH's own selection rules on a separate registry. The live registry
    // and its explicit preference remain untouched, even for concurrent calls.
    return WebRuntime.prototype.selectSearchProvider.call({
      config: { searchProvider: { get: () => configuredId } },
      searchProviders,
    }, llmProvider);
  }

  plan(llmProvider, config = this.config) {
    const agents = typeof this.ctx.get === 'function' ? this.ctx.get('agents') : this.ctx.agents;
    const context = agents?.currentInitiator?.()?.session?.requestContext?.();
    return planSearch(this.ctx, config, context, llmProvider);
  }

  async search(request, signal) {
    throwIfAborted(signal);
    const config = this.config;
    const plan = this.plan(request.llmProvider, config);
    if (plan.kind === 'standard') return this.standardSearch(request, signal, plan);
    try {
      return await dispatchNativeSearch({
        ctx: this.ctx,
        api: plan.api,
        profile: plan.profile,
        request,
        defaults: config,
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

  standardSearch(request, signal, plan) {
    let provider;
    try {
      provider = this.resolveStandard(plan.providerId);
    } finally {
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
    }
    const routedRequest = request.llmProvider === undefined && plan.providerId !== undefined
      ? { ...request, llmProvider: plan.providerId }
      : request;
    return provider.search(routedRequest, signal);
  }
}

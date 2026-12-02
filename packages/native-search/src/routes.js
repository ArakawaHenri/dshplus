import { API_KINDS, nativeSearchEnabled } from './config.js';

export const PI_AI_PLUGIN = '@deepseek-ai/dsh-llm-pi-ai';

export const STANDARD_REASONS = Object.freeze({
  NO_SESSION: 'no-session',
  NO_MODEL: 'no-model',
  UNMAPPED_ROUTE: 'unmapped-route',
  MODEL_DISABLED: 'model-disabled',
  UNSUPPORTED_PROTOCOL: 'unsupported-protocol',
  MISSING_ENDPOINT: 'missing-endpoint',
});

const PI_AI_APIS = new Map([
  ['anthropic-messages', 'messages'],
  ['openai-responses', 'responses'],
  ['azure-openai-responses', 'responses'],
  ['openai-completions', 'chat-completions'],
]);

const CATALOG_CREDENTIALS = new Map([
  ['anthropic', { origin: 'https://api.anthropic.com', apiKeyEnv: 'ANTHROPIC_API_KEY' }],
  ['openai', { origin: 'https://api.openai.com', apiKeyEnv: 'OPENAI_API_KEY' }],
]);

export function supportsNativeSearch(api) {
  return API_KINDS.includes(api);
}

function httpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const url = URL.parse(value);
  if (url && (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) {
    return url;
  }
  return undefined;
}

// The public LLM catalog exposes names, but it does not identify adapter ownership
// or report a model's endpoint. Keep the rc.5 registry and adapter access here.
export function activePiAiRoute(ctx, provider) {
  if (typeof provider !== 'string' || !provider) return undefined;
  try {
    const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : ctx?.llm;
    const adapter = llm?.adapters?.get(provider)?.adapter;
    const loader = typeof ctx?.get === 'function' ? ctx.get('loader') : ctx?.loader;
    if (!adapter || typeof loader?.entries !== 'function') return undefined;

    const declarations = [];
    for (const entry of loader.entries()) {
      if (entry?.options?.name !== PI_AI_PLUGIN || entry.fiber?.state !== 2) continue;
      const Adapter = entry.moduleNamespace?.PiAiAdapter;
      if (typeof Adapter !== 'function' || !(adapter instanceof Adapter)) continue;
      const providers = entry.fiber.effectiveConfig?.providers?.get?.();
      if (providers && Object.hasOwn(providers, provider)) declarations.push(providers[provider]);
    }
    if (declarations.length !== 1 || !declarations[0]) return undefined;

    const snapshot = adapter.current?.();
    const profile = snapshot?.profiles?.get(provider);
    if (!profile?.piProvider || typeof snapshot.models?.getModel !== 'function' ||
        typeof snapshot.models?.getModels !== 'function') return undefined;

    const [declared] = declarations;
    if (['api', 'baseURL', 'apiKeyEnv'].some(key => declared[key] !== profile[key])) return undefined;
    return { declared, profile, models: snapshot.models };
  } catch {
    return undefined;
  }
}

export function routeFromLoader(ctx, provider, model, active = activePiAiRoute(ctx, provider)) {
  if (!active) return undefined;
  const { declared, profile, models } = active;
  // A written null, invalid URL, or !!js value that resolved to undefined is
  // different from omission, even when the adapter's catalog has a default.
  if (Object.hasOwn(declared, 'baseURL') && !httpUrl(declared.baseURL)) return undefined;
  if (Object.hasOwn(declared, 'api') && (typeof declared.api !== 'string' || !declared.api.trim())) return undefined;
  const namesCredential = Object.hasOwn(declared, 'apiKeyEnv');
  if (namesCredential && (typeof declared.apiKeyEnv !== 'string' || !declared.apiKeyEnv.trim())) return undefined;

  let resolved;
  try {
    resolved = models.getModel(provider, model);
  } catch {
    return undefined;
  }
  const baseURL = resolved?.baseUrl;
  const origin = httpUrl(baseURL)?.origin;
  if (!origin) return undefined;
  const catalog = CATALOG_CREDENTIALS.get(provider);
  const apiKeyEnv = namesCredential
    ? profile.apiKeyEnv
    : catalog?.origin === origin ? catalog.apiKeyEnv : undefined;
  return {
    api: PI_AI_APIS.get(resolved.api),
    baseURL,
    ...(apiKeyEnv === undefined ? {} : { apiKeyEnv, requireApiKey: true }),
    ...(profile.headers === undefined ? {} : { headers: { ...profile.headers } }),
  };
}

export function resolveRouteProfile(ctx, config, provider, model, active) {
  if (typeof provider !== 'string' || !provider) return undefined;
  const discovered = config?.autoResolve === false ? undefined : routeFromLoader(ctx, provider, model, active);
  const explicit = Object.hasOwn(config?.routes ?? {}, provider) ? config.routes[provider] : undefined;
  if (!discovered && !explicit) return undefined;

  const changesOrigin = discovered && Object.hasOwn(explicit ?? {}, 'baseURL') &&
    httpUrl(discovered.baseURL)?.origin !== httpUrl(explicit.baseURL)?.origin;
  // Deployment headers can carry auth under arbitrary names. Only the protocol
  // can be inherited when an explicit search route changes the destination.
  const inherited = changesOrigin ? { api: discovered.api } : discovered;
  return { ...inherited, ...explicit, provider };
}

export function endpointFor(api, baseURL, path) {
  const url = httpUrl(baseURL);
  if (!url) return undefined;
  const base = baseURL.replace(/\/+$/u, '');
  const subpath = typeof path === 'string' && path.length > 0
    ? path
    : supportsNativeSearch(api) ? `${/\/v\d+$/u.test(base) ? '' : '/v1'}/${api}` : undefined;
  if (subpath === undefined) return undefined;
  const endpoint = `${base}${subpath.startsWith('/') ? '' : '/'}${subpath}`;
  return httpUrl(endpoint)?.origin === url.origin ? endpoint : undefined;
}

export function planSearch(ctx, config, requestContext, llmProvider = requestContext?.provider) {
  const providerId = typeof llmProvider === 'string' && llmProvider.trim() ? llmProvider : undefined;
  if (!providerId) return { kind: 'standard', reason: STANDARD_REASONS.NO_SESSION };
  const model = requestContext?.provider === providerId ? requestContext.model : undefined;
  if (typeof model !== 'string' || !model.trim()) {
    return { kind: 'standard', reason: STANDARD_REASONS.NO_MODEL, providerId };
  }
  const profile = resolveRouteProfile(ctx, config, providerId, model);
  if (!profile) {
    return { kind: 'standard', reason: STANDARD_REASONS.UNMAPPED_ROUTE, providerId, model };
  }
  if (!supportsNativeSearch(profile.api)) {
    return { kind: 'standard', reason: STANDARD_REASONS.UNSUPPORTED_PROTOCOL, providerId, model };
  }
  if (!nativeSearchEnabled(config?.routes, providerId, model)) {
    return { kind: 'standard', reason: STANDARD_REASONS.MODEL_DISABLED, providerId, model };
  }
  if (!endpointFor(profile.api, profile.baseURL, profile.path)) {
    return { kind: 'standard', reason: STANDARD_REASONS.MISSING_ENDPOINT, providerId, model };
  }
  return { kind: 'native', api: profile.api, profile: { ...profile, model }, providerId, model };
}

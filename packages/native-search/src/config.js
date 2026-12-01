import Schema from '@deepseek-ai/schemastery';

export const API_KINDS = Object.freeze(['messages', 'responses']);
export const DEFAULT_NATIVE_SEARCH = true;

export const DEFAULTS = Object.freeze({
  standardProvider: 'auto',
  autoResolve: true,
  maxTokens: 2048,
  maxUses: 3,
  timeoutMs: 60000,
  anthropicVersion: '2023-06-01',
  messagesToolType: 'web_search_20250305',
  responsesToolType: 'web_search',
  debug: false,
});

const positiveInteger = () => Schema.number().min(1).step(1);

const modelSchema = Schema.object({
  nativeSearch: Schema.boolean()
    .default(DEFAULT_NATIVE_SEARCH)
    .description("Use this model's native search on Messages or Responses; fall back to standard search on failure."),
});

const routeSchema = Schema.object({
  api: Schema.union(API_KINDS),
  nativeSearch: Schema.boolean().default(DEFAULT_NATIVE_SEARCH),
  baseURL: Schema.string(),
  path: Schema.string(),
  apiKey: Schema.string().role('secret'),
  apiKeyEnv: Schema.string().role('credential-ref'),
  requireApiKey: Schema.boolean(),
  headers: Schema.dict(Schema.string()).default(undefined).role('secret'),
  maxTokens: positiveInteger(),
  maxUses: positiveInteger(),
  timeoutMs: positiveInteger(),
  toolType: Schema.string(),
  toolChoice: Schema.any(),
  anthropicVersion: Schema.string(),
  models: Schema.dict(modelSchema).default({}),
});

export const Config = Schema.object({
  standardProvider: Schema.string()
    .default(DEFAULTS.standardProvider)
    .volatile()
    .description('Fallback search provider id, or "auto" to follow DSH route-aware defaults.'),
  autoResolve: Schema.boolean().default(DEFAULTS.autoResolve).volatile(),
  maxTokens: positiveInteger().default(DEFAULTS.maxTokens).volatile(),
  maxUses: positiveInteger().default(DEFAULTS.maxUses).volatile(),
  timeoutMs: positiveInteger().default(DEFAULTS.timeoutMs).volatile(),
  anthropicVersion: Schema.string().default(DEFAULTS.anthropicVersion).volatile(),
  messagesToolType: Schema.string().default(DEFAULTS.messagesToolType).volatile(),
  responsesToolType: Schema.string().default(DEFAULTS.responsesToolType).volatile(),
  debug: Schema.boolean().default(DEFAULTS.debug).volatile(),
  routes: Schema.dict(routeSchema).default({}).volatile(),
});

export function isVolatileValue(value) {
  return typeof value === 'object' && value !== null && typeof value.get === 'function';
}

export function unwrapConfig(config) {
  if (!config || typeof config !== 'object') return config;
  const out = {};
  for (const [key, value] of Object.entries(config)) {
    out[key] = isVolatileValue(value) ? value.get() : value;
  }
  return out;
}

export function hasVolatileFields(config) {
  if (!config || typeof config !== 'object') return false;
  return Object.values(config).some(isVolatileValue);
}

export function resolveConfig(raw) {
  if (hasVolatileFields(raw)) return structuredClone(unwrapConfig(raw));
  return structuredClone(unwrapConfig(Config(raw == null ? {} : structuredClone(raw))));
}

export function nativeSearchEnabled(routes, provider, model) {
  const route = routes?.[provider];
  if (route?.nativeSearch === false) return false;
  if (route?.models?.[model]?.nativeSearch === false) return false;
  return DEFAULT_NATIVE_SEARCH;
}

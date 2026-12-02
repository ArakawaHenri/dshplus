import { PI_AI_PLUGIN } from '../src/routes.js';

const catalog = {
  openai: { api: 'openai-responses', baseUrl: 'https://api.openai.com/v1' },
  anthropic: { api: 'anthropic-messages', baseUrl: 'https://api.anthropic.com' },
};

export function piAiFixture(providers, { rawProviders = providers, modelFacts = {}, state = 2 } = {}) {
  class PiAiAdapter {
    current() {
      return {
        profiles: new Map(Object.entries(providers).map(([id, profile]) => [id, { ...profile, piProvider: {} }])),
        models: {
          getModel(provider, id) {
            const declared = providers[provider];
            const override = modelFacts[provider]?.find(model => model.id === id);
            return {
              id,
              api: declared.api ?? catalog[provider]?.api,
              baseUrl: declared.baseURL ?? catalog[provider]?.baseUrl,
              ...override,
            };
          },
          getModels(provider) {
            return modelFacts[provider] ?? providers[provider]?.models ?? [];
          },
        },
      };
    }
  }
  const adapter = new PiAiAdapter();
  const entry = {
    options: { name: PI_AI_PLUGIN, config: { providers: rawProviders } },
    moduleNamespace: { PiAiAdapter },
    fiber: { state, effectiveConfig: { providers: { get: () => providers } } },
  };
  const loader = { entries: () => [entry] };
  const llm = { adapters: new Map(Object.keys(providers).map(id => [id, { adapter }])) };
  return { loader, llm, entry, adapter, get: name => ({ loader, llm })[name] };
}

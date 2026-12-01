import enRaw from '../../locale/en.json';
import zhRaw from '../../locale/zh.json';
import { nativeSearchEnabled } from '../config.js';
import { buildEnableRouteOps, buildModelToggleOps } from './ops.js';
import styles from './styles.css';

const stripMeta = ({ meta: _meta, ...rest }) => rest;
const dictionaries = { en: stripMeta(enRaw), zh: stripMeta(zhRaw) };
const localeNamespace = 'dsh.nativeSearch';
const settingsNamespace = 'dshplus-native-search';

function interpolate(template, params) {
  if (!params || typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (_, key) => (params[key] === undefined ? `{${key}}` : String(params[key])));
}

export function mountNativeSearchSettings(ctx, React, ui) {
  const h = React.createElement;
  const { Switch, Input, Button, IconSearchOutlineRegular: SearchIcon } = ui;

  ctx.effect(() => ctx.locale.register(localeNamespace, dictionaries));
  const bindTranslate = ctx.locale.bind(localeNamespace);
  const translate = (key, params) => interpolate(bindTranslate(key, params), params);

  const form = ctx.configForms.get(settingsNamespace);

  let state = { status: 'loading', providers: [], error: null };
  let disposed = false;
  let loadSeq = 0;
  const listeners = new Set();
  const catalogStore = {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  function publish(next) {
    if (disposed) return;
    state = next;
    for (const listener of listeners) listener();
  }

  async function loadCatalog() {
    if (disposed) return;
    const seq = ++loadSeq;
    if (state.status !== 'ready') {
      publish({ ...state, status: 'loading', error: null });
    }
    try {
      const reply = await ctx.remote.dshplusNativeSearch.listModels();
      if (disposed || seq !== loadSeq) return;
      if (!reply?.ok) {
        publish({
          status: 'error',
          providers: state.providers,
          error: reply?.error?.message || null,
        });
        return;
      }
      const providers = Array.isArray(reply.value?.providers) ? reply.value.providers : [];
      publish({ status: 'ready', providers, error: null });
    } catch (error) {
      if (disposed || seq !== loadSeq) return;
      publish({
        status: 'error',
        providers: state.providers,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  ctx.effect(() => () => {
    disposed = true;
    ++loadSeq;
    listeners.clear();
  });

  if (typeof ctx.remote?.$on === 'function') {
    ctx.effect(() =>
      ctx.remote.$on('settings/document-updated', () => {
        if (state.status !== 'loading') void loadCatalog();
      }),
    );
  }
  if (typeof ctx.on === 'function') {
    ctx.effect(() =>
      ctx.on('connection/reset', () => {
        if (state.status !== 'loading') void loadCatalog();
      }),
    );
  }

  function useTranslation() {
    React.useSyncExternalStore(
      fn => ctx.locale.subscribe(fn),
      () => ctx.locale.getSnapshot(),
    );
    return translate;
  }

  function DshPlusNavIcon({ size = 16 }) {
    return h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': true,
      },
      h('path', {
        d: 'M8 2.25L9.45 6.55L13.75 8L9.45 9.45L8 13.75L6.55 9.45L2.25 8L6.55 6.55L8 2.25Z',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinejoin: 'round',
      }),
    );
  }

  function DshPlusSettingsSection() {
    const t = useTranslation();
    const catalog = React.useSyncExternalStore(
      fn => catalogStore.subscribe(fn),
      () => catalogStore.getSnapshot(),
    );
    const formSnapshot = React.useSyncExternalStore(
      fn => form.subscribe(fn),
      () => form.getSnapshot(),
    );
    const [query, setQuery] = React.useState('');
    const [pending, setPending] = React.useState(() => new Set());
    const [saveError, setSaveError] = React.useState(null);

    React.useEffect(() => {
      void loadCatalog();
    }, []);

    const formReady = formSnapshot?.status === 'ready';
    const writable = formReady && formSnapshot.writable !== false;
    const liveRoutes = formReady ? formSnapshot.value?.routes : undefined;

    const markPending = (key, active) => {
      setPending(prev => {
        const next = new Set(prev);
        if (active) next.add(key);
        else next.delete(key);
        return next;
      });
    };

    const toggleModel = async (providerId, modelId, nextEnabled) => {
      const key = `${providerId}\0${modelId}`;
      if (pending.has(key) || !writable) return;
      setSaveError(null);
      markPending(key, true);
      try {
        const ok = await form.mutate(buildModelToggleOps(formSnapshot, providerId, modelId, nextEnabled));
        if (!ok) setSaveError(t('saveError'));
      } catch {
        setSaveError(t('saveError'));
      } finally {
        markPending(key, false);
      }
    };

    const enableRoute = async (providerId) => {
      const key = `route\0${providerId}`;
      if (pending.has(key) || !writable) return;
      setSaveError(null);
      markPending(key, true);
      try {
        const ok = await form.mutate(buildEnableRouteOps(formSnapshot, providerId));
        if (!ok) setSaveError(t('saveError'));
      } catch {
        setSaveError(t('saveError'));
      } finally {
        markPending(key, false);
      }
    };

    const supportedProviders = catalog.providers
      .filter(provider => provider.supported && provider.models.length > 0)
      .map(provider => {
        const routeDisabled = liveRoutes !== undefined
          ? liveRoutes?.[provider.id]?.nativeSearch === false
          : Boolean(provider.routeDisabled);
        const models = provider.models.map(model => ({
          ...model,
          enabled: liveRoutes !== undefined
            ? nativeSearchEnabled(liveRoutes, provider.id, model.id)
            : Boolean(model.enabled),
        }));
        return { ...provider, routeDisabled, models };
      });

    const unsupportedNames = catalog.providers
      .filter(provider => !provider.supported && provider.models.length > 0)
      .map(provider => provider.name);

    const totalModels = supportedProviders.reduce((sum, provider) => sum + provider.models.length, 0);
    const normalizedQuery = query.trim().toLowerCase();
    const visibleProviders = normalizedQuery
      ? supportedProviders
          .map(provider => ({
            ...provider,
            models: provider.models.filter(
              model =>
                model.name.toLowerCase().includes(normalizedQuery) ||
                model.id.toLowerCase().includes(normalizedQuery) ||
                provider.name.toLowerCase().includes(normalizedQuery),
            ),
          }))
          .filter(provider => provider.models.length > 0)
      : supportedProviders;

    return h(
      'section',
      { className: 'dsh-ns-section' },
      h('style', { 'data-dshplus-native-search-styles': true }, styles),
      h('h2', { className: 'dsh-ns-title' }, t('title')),
      h(
        'div',
        { className: 'dsh-ns-group-head' },
        h('h3', { className: 'dsh-ns-group-title' }, t('sectionTitle')),
        h('p', { className: 'dsh-ns-intro' }, t('sectionDescription')),
      ),
      formSnapshot?.status === 'ready' && !writable && h('p', { className: 'dsh-ns-notice' }, t('readOnly')),
      saveError && h('div', { className: 'dsh-ns-error-row', role: 'alert' }, saveError),
      catalog.status === 'loading' && catalog.providers.length === 0
        ? h('div', { className: 'dsh-ns-state' }, t('loading'))
        : catalog.status === 'error' && catalog.providers.length === 0
          ? h(
              'div',
              { className: 'dsh-ns-error-row', role: 'alert' },
              h('span', null, t('loadError')),
              Button
                ? h(Button, { variant: 'outline', size: 'sm', onClick: () => void loadCatalog() }, t('retry'))
                : h('button', { type: 'button', onClick: () => void loadCatalog() }, t('retry')),
            )
          : supportedProviders.length === 0
            ? h('div', { className: 'dsh-ns-state' }, t('empty'))
            : h(
                React.Fragment,
                null,
                totalModels > 6 &&
                  (Input
                    ? h(Input, {
                        className: 'dsh-ns-filter',
                        type: 'search',
                        value: query,
                        placeholder: t('searchPlaceholder'),
                        'aria-label': t('searchPlaceholder'),
                        icon: SearchIcon ? h(SearchIcon, { size: 16 }) : undefined,
                        onChange: event => setQuery(event.target.value),
                      })
                    : h('input', {
                        className: 'dsh-ns-filter',
                        type: 'search',
                        value: query,
                        placeholder: t('searchPlaceholder'),
                        'aria-label': t('searchPlaceholder'),
                        onChange: event => setQuery(event.target.value),
                      })),
                visibleProviders.length === 0
                  ? h('div', { className: 'dsh-ns-state' }, t('noMatches'))
                  : h(
                      'div',
                      { className: 'dsh-ns-cards' },
                      ...visibleProviders.map(provider => {
                        const enabledCount = provider.models.filter(model => model.enabled).length;
                        const routePending = pending.has(`route\0${provider.id}`);
                        return h(
                          'div',
                          { key: provider.id, className: 'dsh-ns-card', 'data-provider-id': provider.id },
                          h(
                            'div',
                            { className: 'dsh-ns-card-head' },
                            h('span', { className: 'dsh-ns-provider-name' }, provider.name),
                            provider.api &&
                              h('span', { className: 'dsh-ns-tag' }, t(`protocol.${provider.api}`)),
                            provider.routeDisabled &&
                              h('span', { className: 'dsh-ns-tag dsh-ns-tag-warn' }, t('routeDisabled')),
                            h('span', { className: 'dsh-ns-count' }, `${enabledCount} / ${provider.models.length}`),
                          ),
                          provider.routeDisabled &&
                            h(
                              'div',
                              { className: 'dsh-ns-route-banner' },
                              h('span', null, t('routeDisabledHint')),
                              Button
                                ? h(
                                    Button,
                                    {
                                      variant: 'outline',
                                      size: 'sm',
                                      disabled: !writable || routePending,
                                      onClick: () => void enableRoute(provider.id),
                                    },
                                    t('enableRoute'),
                                  )
                                : h(
                                    'button',
                                    {
                                      type: 'button',
                                      disabled: !writable || routePending,
                                      onClick: () => void enableRoute(provider.id),
                                    },
                                    t('enableRoute'),
                                  ),
                            ),
                          h(
                            'ul',
                            { className: 'dsh-ns-models' },
                            ...provider.models.map(model => {
                              const modelPending = pending.has(`${provider.id}\0${model.id}`);
                              const label = t('toggleLabel', { model: model.name });
                              return h(
                                'li',
                                {
                                  key: model.id,
                                  className: 'dsh-ns-model-row',
                                  'data-model-id': model.id,
                                },
                                h(
                                  'div',
                                  { className: 'dsh-ns-model-info' },
                                  h('span', { className: 'dsh-ns-model-name' }, model.name),
                                  model.name !== model.id &&
                                    h('span', { className: 'dsh-ns-model-id' }, model.id),
                                ),
                                h(Switch, {
                                  checked: model.enabled,
                                  disabled: !writable || provider.routeDisabled || modelPending,
                                  label,
                                  onChange: next => void toggleModel(provider.id, model.id, next),
                                }),
                              );
                            }),
                          ),
                        );
                      }),
                    ),
              ),
      unsupportedNames.length > 0 &&
        h(
          'p',
          { className: 'dsh-ns-footnote' },
          t('unsupportedNote', { providers: unsupportedNames.join(t('listSeparator')) }),
        ),
    );
  }

  ctx.effect(() =>
    ctx.remoteAccess.whenAccess('dshplusNativeSearch/listModels', () => {
      const disposeIcon = ctx.slots.inject('settings.section.icon', () =>
        ctx.slots.register({ name: 'settings.section.icon', id: 'dshplus' }, DshPlusNavIcon),
      );
      const disposeSection = ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'dshplus',
            order: 25,
            label: () => translate('nav'),
          },
          DshPlusSettingsSection,
        ),
      );
      return () => {
        disposeSection?.();
        disposeIcon?.();
      };
    }),
  );
}

import enRaw from '../../locale/en.json';
import zhRaw from '../../locale/zh.json';
import styles from './styles.css';

const stripMeta = ({ meta: _meta, ...rest }) => rest;
const dictionaries = { en: stripMeta(enRaw), zh: stripMeta(zhRaw) };
const namespace = 'dsh.sessionDelete';

function explain(error, t) {
  const code = String(error?.code || '').split('/').at(-1);
  const key = 'error.' + code;
  if (Object.hasOwn(dictionaries.en, key)) {
    const detail = code === 'cleanup-failed' && error?.details?.reason ? `: ${error.details.reason}` : '';
    return t(key) + detail;
  }
  return String(error?.message || error || t('error.generic'));
}

export function mountSessionDelete(ctx, React, ui) {
  const h = React.createElement;
  const {
    Button,
    Modal,
    IconTrashOutlineRegular: TrashIcon,
  } = ui;

  ctx.effect(() => ctx.locale.register(namespace, dictionaries));
  const t = ctx.locale.bind(namespace);

  let state = { confirmation: null };
  let disposed = false;
  const listeners = new Set();
  const store = {
    getSnapshot: () => state,
    subscribe: fn => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  function setState(next) {
    if (disposed) return;
    state = { ...state, ...next };
    for (const fn of listeners) fn();
  }

  ctx.effect(() => () => {
    disposed = true;
    listeners.clear();
    state = { confirmation: null };
  });

  async function refreshSessions(sessionId) {
    try {
      await ctx.sessions.refresh();
      if (sessionId && ctx.sessions.list?.getSnapshot?.().ids?.includes(sessionId)) {
        await ctx.sessions.refresh();
      }
    } catch (error) {
      console.warn('[dshplus-session-delete] List refresh failed:', error);
    }
  }

  ctx.effect(() => ctx.remote.$on('api-session/removed', (sessionId, source) => {
    if (source === 'dshplus-session-delete') return refreshSessions(sessionId);
  }));

  function showConfirmation(sessionId, title) {
    setState({
      confirmation: {
        sessionId,
        title: title || t('untitled'),
        busy: false,
        error: null,
      },
    });
  }

  function useTranslation() {
    React.useSyncExternalStore(
      fn => ctx.locale.subscribe(fn),
      () => ctx.locale.getSnapshot(),
    );
    return t;
  }

  function TrashMenuIcon() {
    return h(TrashIcon, { size: 14 });
  }

  function Overlay() {
    const translate = useTranslation();
    const { confirmation: current } = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
    if (!current) return null;

    const dismiss = () => {
      if (!current.busy) setState({ confirmation: null });
    };

    const perform = async () => {
      if (state.confirmation !== current || current.busy) return;
      setState({ confirmation: { ...current, busy: true, error: null } });
      try {
        const response = await ctx.remote.sessionDelete.deleteArchived(current.sessionId);
        if (!response.ok) throw response.error;
        setState({ confirmation: null });
        for (const warning of response.value?.warnings || []) {
          console.warn('[dshplus-session-delete]', warning);
        }
      } catch (error) {
        setState({
          confirmation: {
            ...current,
            busy: false,
            error: explain(error, translate),
          },
        });
      } finally {
        void refreshSessions(current.sessionId);
      }
    };

    return h(
      React.Fragment,
      null,
      h('style', { 'data-session-delete-styles': true }, styles),
      h(
        Modal,
        {
          open: true,
          onClose: dismiss,
          title: translate('heading'),
          closeLabel: translate('close'),
          description: translate('description'),
          footer: h(
            React.Fragment,
            null,
            h(
              Button,
              {
                variant: 'outline',
                disabled: current.busy,
                'data-modal-autofocus': true,
                onClick: dismiss,
              },
              translate('cancel'),
            ),
            h(
              Button,
              {
                variant: 'outline',
                className: 'dsh-sd-danger',
                disabled: current.busy,
                onClick: perform,
              },
              translate(current.busy ? 'deleting' : 'confirm'),
            ),
          ),
        },
        h(
          'div',
          { className: 'dsh-sd-body' },
          h('p', { className: 'dsh-sd-session' }, current.title),
          h('code', { className: 'dsh-sd-id' }, current.sessionId),
          current.error && h('p', { role: 'alert', className: 'dsh-sd-error' }, current.error),
        ),
      ),
    );
  }

  ctx.slots.inject('contextMenu.icon', () =>
    ctx.slots.register(
      { name: 'contextMenu.icon', key: 'dshplus.trash' },
      TrashMenuIcon,
    ),
  );
  ctx.effect(() => ctx.remoteAccess.whenAccess('sessionDelete/deleteArchived', () =>
    ctx.contextMenus.register({
      id: 'dshplus-session-delete.delete',
      target: 'session',
      order: 700,
      observe: () => [ctx.workspaces.list, ctx.locale],
      resolve(target) {
        if (!ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(target.sessionId)) return [];
        return [{
          id: 'delete-permanently',
          label: t('delete'),
          icon: { key: 'dshplus.trash' },
          danger: true,
          afterContent: true,
          run: () => showConfirmation(target.sessionId, target.displayTitle),
        }];
      },
    }),
  ));
  ctx.slots.inject('shell.overlay', () =>
    ctx.slots.register(
      {
        name: 'shell.overlay',
        id: 'dshplus-session-delete.dialog',
        order: 100,
      },
      Overlay,
    ),
  );
}

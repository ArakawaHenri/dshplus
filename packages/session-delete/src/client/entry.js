// Bundled into dist/client.js. React and UI primitives are provided by DSH's loader.
import { remoteContribution } from '../remote.js';
import { mountSessionDelete } from './mount.js';

window.__ModuleLoader__.load({
  id: '@dshplus/session-delete',
  factory(require) {
    const React = require('react');
    const ui = require('@deepseek-ai/dsh-client-ui-primitives');
    return {
      inject: ['remote'],
      async apply(ctx) {
        await ctx.remote.$mount(remoteContribution());
        ctx.inject(
          ['slots', 'locale', 'remote', 'remote.sessionDelete', 'sessions', 'workspaces', 'contextMenus', 'remoteAccess'],
          uiCtx => mountSessionDelete(uiCtx, React, ui),
        );
      },
    };
  },
});

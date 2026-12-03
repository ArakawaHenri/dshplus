// Bundled into dist/client.js. React and UI primitives are provided by DSH's loader.
import { remoteContribution } from '../remote.js';
import { mountSessionEdit } from './mount.js';

window.__ModuleLoader__.load({
  id: '@dshplus/session-edit',
  factory(require) {
    const React = require('react');
    const { createPortal } = require('react-dom');
    const ui = require('@deepseek-ai/dsh-client-ui-primitives');
    return {
      inject: ['remote'],
      async apply(ctx) {
        await ctx.remote.$mount(remoteContribution());
        ctx.inject(
          ['slots', 'locale', 'remote', 'remote.sessionEdit', 'sessions', 'uiWorkspace'],
          uiCtx => mountSessionEdit(uiCtx, React, ui, createPortal),
        );
      },
    };
  },
});

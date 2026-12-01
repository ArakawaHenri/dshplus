// Bundled into dist/client.js. React and UI primitives are provided by DSH's loader.
import { remoteContribution } from '../remote.js';
import { mountNativeSearchSettings } from './mount.js';

window.__ModuleLoader__.load({
  id: '@dshplus/native-search',
  factory(require) {
    const React = require('react');
    const ui = require('@deepseek-ai/dsh-client-ui-primitives');
    return {
      inject: ['remote'],
      async apply(ctx) {
        await ctx.remote.$mount(remoteContribution());
        ctx.inject(
          ['slots', 'locale', 'remote', 'remote.dshplusNativeSearch', 'configForms', 'remoteAccess'],
          uiCtx => mountNativeSearchSettings(uiCtx, React, ui),
        );
      },
    };
  },
});

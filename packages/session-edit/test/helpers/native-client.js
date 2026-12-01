import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);

const browserReact = {
  name: 'fixture-react',
  setup(builder) {
    builder.onResolve({ filter: /^react(?:-dom|\/jsx-runtime)?$/ }, args => ({
      path: args.path,
      namespace: 'fixture-react',
    }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture-react' }, args => ({
      contents:
        args.path === 'react/jsx-runtime'
          ? 'exports.Fragment = window.React.Fragment; exports.jsx = exports.jsxs = (type, props, key) => window.React.createElement(type, {...props, key});'
          : 'module.exports = window.' + (args.path === 'react' ? 'React' : 'ReactDOM') + ';',
    }));
  },
};

const composerStubs = {
  name: 'fixture-composer-stubs',
  setup(builder) {
    const stubs = new Map([
      ['@deepseek-ai/dsh-client-ui-primitives', 'module.exports = window.NativeUI;'],
      [
        '../input/editor/DraftEditor.tsx',
        `
          import * as React from 'react';
          export function DraftEditor({ editable, ariaLabel }) {
            const ref = React.useRef(null);
            const draft = window.fixture.useInput(input => input.draft);
            React.useLayoutEffect(() => {
              if (ref.current.textContent !== draft) ref.current.textContent = draft;
            }, [draft]);
            return React.createElement('div', {
              ref, role: 'textbox', 'aria-label': ariaLabel, contentEditable: editable,
              suppressContentEditableWarning: true, 'data-testid': 'native-draft',
              onInput: event => window.fixture.setInput({ draft: event.currentTarget.textContent }),
            });
          }
        `,
      ],
      [
        '../input/editor/view-binding.ts',
        `
          export const focusDraftEditor = () => {};
          export const installDraftFilePicker = () => () => {};
          export const installDraftKeyboardDismissal = () => () => {};
          export const installDraftKeymap = () => () => {};
          export const installDraftWheel = () => () => {};
          export const keepDraftFocus = event => event.preventDefault();
          export const revealDraftSelection = () => {};
        `,
      ],
      ['../service.ts', 'export const isImageMediaType = type => typeof type === "string" && type.startsWith("image/");'],
      ['./ContextMeter.tsx', 'export const ContextMeter = () => null;'],
      ['./control-row-layout.ts', 'export const observeControlRow = () => () => {};'],
    ]);
    builder.onResolve({ filter: /.*/ }, args => {
      if (stubs.has(args.path)) return { path: args.path, namespace: 'fixture-composer-stubs' };
      return null;
    });
    builder.onLoad({ filter: /.*/, namespace: 'fixture-composer-stubs' }, args => ({
      contents: stubs.get(args.path),
      loader: 'js',
    }));
  },
};

async function bundle(contents, resolveDir, extraPlugins = []) {
  const result = await build({
    stdin: { contents, resolveDir, loader: 'tsx' },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    write: false,
    outfile: 'fixture.js',
    loader: { '.css': 'local-css' },
    plugins: [browserReact, ...extraPlugins],
  });
  return {
    js: result.outputFiles.find(file => file.path.endsWith('.js')).text,
    css: result.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '',
  };
}

// Bundle the published DSH components directly from their shipped TypeScript sources
// so browser tests exercise the real unmodified Button, InlineEditor, Menu, Modal,
// Toast, Tooltip, and InputBar without pulling in unrelated Markdown or Lexical code.
export async function nativeClientFixture() {
  const primitivesSrc = join(dirname(require.resolve('@deepseek-ai/dsh-client-ui-primitives/package.json')), 'src');
  const primitives = await bundle(`
    import { Button } from './Button.tsx';
    import { InlineEditor } from './InlineEditor.tsx';
    import { Menu, MenuItemButton } from './Menu.tsx';
    import { Modal } from './Modal.tsx';
    import { Toast } from './Toast.tsx';
    import { Tooltip } from './Tooltip.tsx';
    import { writeClipboard } from './clipboard.ts';
    import { focusWithoutRing, isMobileDevice } from './focus.ts';
    import {
      IconEditOutlineRegular, IconRefreshOutlineRegular, IconCopyOutlineRegular,
      IconCheckOutlineRegular, IconBranchOutlineRegular, IconTriangleRightFillRegular,
      IconEllipsisOutlineRegular, IconWarningOutlineRegular, IconPlusOutlineMedium,
    } from './icons/index.tsx';

    window.NativeUI = {
      Button, InlineEditor, Menu, MenuItemButton, Modal, Toast, Tooltip,
      writeClipboard, focusWithoutRing, isMobileDevice,
      IconEditOutlineRegular, IconRefreshOutlineRegular, IconCopyOutlineRegular,
      IconCheckOutlineRegular, IconBranchOutlineRegular, IconTriangleRightFillRegular,
      IconEllipsisOutlineRegular, IconWarningOutlineRegular, IconPlusOutlineMedium,
    };
  `, primitivesSrc);

  const conversationSrc = join(
    dirname(require.resolve('@deepseek-ai/dsh-client-ui-conversation/package.json')),
    'src/client',
  );
  const composer = await bundle(`
    import { en } from './locales.ts';
    import { InputBar } from './skeleton/InputBar.tsx';

    window.NativeInputBar = InputBar;
    window.NativeConversationLocale = en;
  `, conversationSrc, [composerStubs]);

  return {
    js: primitives.js + '\n' + composer.js,
    css: primitives.css + '\n' + composer.css,
  };
}

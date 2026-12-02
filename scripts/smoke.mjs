import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { fixtureModel, fixtureProvider, startFixtureModel, verifyBrowser } from './smoke-browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'dshplus-smoke-'));
const defaultAppCli = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const cli = process.env.DSH_CLI || (process.platform === 'darwin' && existsSync(defaultAppCli) ? defaultAppCli : 'dsh');
const scriptCli = /\.[cm]?js$/.test(cli);
const executable = scriptCli ? process.env.DSH_NODE || process.execPath : cli;
const prefix = scriptCli ? [cli] : [];
const reportPath = join(temp, 'report.json');
const env = { ...process.env, DSH_HOME: join(temp, 'home'), DSH_PLUS_SMOKE_REPORT: reportPath };
delete env.DSH_WEB_SEARCH_PROVIDER;
let model;
let host;
let hostExited;
let hostOutput = '';

function startupUrl() {
  return hostOutput.match(/^dsh web: (http:\/\/127\.0\.0\.1:\d+\S+)\s*$/m)?.[1];
}

function hostDiagnostics() {
  return hostOutput.replace(/^dsh web: https?:\/\/.*$/gm, 'dsh web: [launch URL]');
}

async function run(command, args) {
  let output = '';
  const child = spawn(command, args, { cwd: root, env, timeout: 180000 });
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`${command} failed (${code})\n${output}`)));
  });
  return output;
}
const dsh = args => run(executable, [...prefix, ...args]);

try {
  console.log('Creating an isolated Web profile.');
  await dsh(['--profile', 'smoke', '--from-default-profile', 'web', '--dump-config']);
  const profilePkgPath = join(env.DSH_HOME, 'profiles/smoke/package.json');

  let spec = process.env.DSH_BUNDLE_SPEC;
  if (!spec) {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const packed = JSON.parse(await run(npm, ['pack', '--workspaces', '--ignore-scripts', '--pack-destination', temp, '--json']));
    const tarballs = new Map(packed.map(item => [item.name, `file:${join(temp, item.filename)}`]));
    // Redirect @dshplus/* transitive dependencies to the locally packed tarballs via
    // pnpm-workspace.yaml (pnpm v10+) so `dsh plugin add` tests the exact published layout offline.
    const workspaceYamlPath = join(env.DSH_HOME, 'profiles/smoke/pnpm-workspace.yaml');
    const existingWorkspaceYaml = existsSync(workspaceYamlPath) ? (await readFile(workspaceYamlPath, 'utf8')).trimEnd() : '';
    await writeFile(
      workspaceYamlPath,
      [
        ...(existingWorkspaceYaml ? [existingWorkspaceYaml, ''] : []),
        'overrides:',
        `  "@dshplus/native-search": ${JSON.stringify(tarballs.get('@dshplus/native-search'))}`,
        `  "@dshplus/session-edit": ${JSON.stringify(tarballs.get('@dshplus/session-edit'))}`,
        `  "@dshplus/session-delete": ${JSON.stringify(tarballs.get('@dshplus/session-delete'))}`,
        `  "@dshplus/no-telemetry": ${JSON.stringify(tarballs.get('@dshplus/no-telemetry'))}`,
        '',
      ].join('\n'),
    );
    spec = tarballs.get('@dshplus/bundle');
  }

  console.log('Installing @dshplus/bundle.');
  await dsh(['plugin', '--profile', 'smoke', 'add', spec]);
  const profile = JSON.parse(await readFile(profilePkgPath, 'utf8'));
  assert.deepEqual(Object.keys(profile.dependencies), ['@dshplus/bundle']);
  assert.deepEqual(profile.dsh.profile.bundles, [
    '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@dshplus/bundle',
  ]);

  model = await startFixtureModel();
  const patch = join(temp, 'probe.patch.yml');
  const probe = fileURLToPath(new URL('./smoke-probe.mjs', import.meta.url));
  env.DSH_PLUS_SMOKE_KEY = 'local-smoke-model';
  const providerConfig = { providers: {
    [fixtureProvider]: {
      api: 'anthropic-messages', baseURL: model.url, apiKeyEnv: 'DSH_PLUS_SMOKE_KEY',
      models: [{ id: fixtureModel }],
    },
  } };
  const smokeDocumentsDir = join(temp, 'documents');
  await mkdir(smokeDocumentsDir, { recursive: true });
  const coldStartPatch = await readFile(new URL('../packages/no-telemetry/cold-start.patch.yml', import.meta.url), 'utf8');
  await writeFile(patch, [
    coldStartPatch.trimEnd(),
    '- id: llm-pi-ai',
    `  config: ${JSON.stringify(providerConfig)}`,
    '- id: agent-default-model',
    `  config: ${JSON.stringify({ provider: fixtureProvider, model: fixtureModel })}`,
    '- id: workspace-controller',
    `  config: ${JSON.stringify({ documentsDirectory: smokeDocumentsDir })}`,
    '- id: session-title-llm',
    '  disabled: true',
    '- insert:',
    '    - id: dshplus-install-probe',
    `      name: ${JSON.stringify(probe)}`,
    '',
  ].join('\n'));
  console.log('Booting DSH with the local model fixture.');
  host = spawn(executable, [
    ...prefix, '--profile', 'smoke', '--patch', patch,
    '--host', '127.0.0.1', '--port', '0', '--no-open',
  ], { cwd: temp, env });
  host.stdout.on('data', data => { hostOutput += data; });
  host.stderr.on('data', data => { hostOutput += data; });
  hostExited = new Promise(resolve => host.on('close', resolve));
  let startupError;
  host.on('error', error => { startupError = error; });
  let report;
  for (let attempt = 0; attempt < 240; attempt++) {
    if (startupError) throw startupError;
    if (!report) {
      try { report = JSON.parse(await readFile(reportPath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (report?.error || (report && startupUrl())) break;
    if (host.exitCode !== null) throw new Error(`DSH exited before the probe completed.\n${hostDiagnostics()}`);
    await delay(250);
  }
  assert.ok(report, `DSH startup timed out.\n${hostDiagnostics()}`);
  assert.equal(report.error, undefined, report.error);
  assert.ok(startupUrl(), `Browser launch URL missing.\n${hostDiagnostics()}`);
  console.log(JSON.stringify(report, null, 2));
  console.log('Checking the installed plugins in Chromium.');
  await verifyBrowser(startupUrl());
  console.log('Passed: installed bundle, active host rows, and live browser interactions.');
} finally {
  if (host && host.exitCode === null) {
    host.kill('SIGTERM');
    const force = setTimeout(() => host.kill('SIGKILL'), 5000);
    await hostExited;
    clearTimeout(force);
  }
  await model?.close();
  await rm(temp, { recursive: true, force: true });
}

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { buildClientSource, CLIENT_PACKAGES, ROOT_MANIFEST, WORKSPACE_PACKAGES } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function jsFilesIn(directory) {
  if (!existsSync(directory)) return [];
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await jsFilesIn(file)));
    else if (/\.(?:js|cjs|mjs)$/.test(entry.name)) files.push(file);
  }
  return files;
}

const files = [
  ...(await jsFilesIn(resolve(root, 'scripts'))),
  ...(await Promise.all(
    WORKSPACE_PACKAGES.flatMap(({ directory }) => [
      jsFilesIn(resolve(root, directory, 'src')),
      jsFilesIn(resolve(root, directory, 'test')),
      jsFilesIn(resolve(root, directory, 'dist')),
    ]),
  )).flat(),
];

for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${file}\n${result.stderr || result.error || 'Syntax check failed'}`);
  }
}

for (const target of CLIENT_PACKAGES) {
  assert.equal(
    await readFile(resolve(root, target.output), 'utf8'),
    await buildClientSource(target.name),
    `Generated ${target.output} is stale; run npm run build`,
  );
}

assert.equal(ROOT_MANIFEST.private, true, 'Workspace root package.json must be private');

const baseline = ROOT_MANIFEST.devDependencies['@deepseek-ai/dsh-session'];
assert.equal(semver.valid(baseline), baseline, 'The DSH test baseline must be an exact version');
for (const [name, version] of Object.entries(ROOT_MANIFEST.devDependencies)) {
  if (name.startsWith('@deepseek-ai/dsh-')) {
    assert.equal(version, baseline, `${name} must match the DSH test baseline ${baseline}`);
  }
}

const manifests = new Map();
for (const { directory, manifest } of WORKSPACE_PACKAGES) {
  const pkgDir = resolve(root, directory);
  manifests.set(manifest.name, manifest);

  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml', `${manifest.name} must declare dsh.bundle.patch`);
  for (const [subpath, target] of Object.entries(manifest.exports ?? {})) {
    if (typeof target !== 'string') continue;
    if (target.includes('*')) {
      const dir = dirname(resolve(pkgDir, target));
      assert.ok(existsSync(dir), `${manifest.name}: export wildcard directory missing for ${subpath}: ${target}`);
    } else {
      assert.ok(existsSync(resolve(pkgDir, target)), `${manifest.name}: export target missing for ${subpath}: ${target}`);
    }
  }

  const ranges = [
    ['engines.dsh', manifest.engines?.dsh],
    ...Object.entries(manifest.peerDependencies ?? {}).filter(([name]) => name.startsWith('@deepseek-ai/dsh-')),
  ];
  for (const [label, range] of ranges) {
    assert.ok(range, `${manifest.name}: missing ${label}`);
    assert.ok(
      semver.satisfies(baseline, range, { includePrerelease: true }),
      `${manifest.name}: ${label} (${range}) excludes test baseline ${baseline}`,
    );
  }

  for (const lang of ['en', 'zh']) {
    const locale = JSON.parse(await readFile(join(pkgDir, `locale/${lang}.json`), 'utf8'));
    if (locale.meta?.detail) {
      assert.ok(
        existsSync(resolve(pkgDir, locale.meta.detail)),
        `${manifest.name}: locale/${lang}.json meta.detail missing: ${locale.meta.detail}`,
      );
      assert.ok(
        manifest.files?.includes(locale.meta.detail),
        `${manifest.name}: package.json files must include ${locale.meta.detail}`,
      );
    }
  }
}

const bundle = manifests.get('@dshplus/bundle');
for (const [name, manifest] of manifests) {
  assert.equal(manifest.version, bundle.version, `${name} version must match @dshplus/bundle (${bundle.version})`);
  if (manifest === bundle) continue;
  const range = bundle.dependencies?.[name];
  assert.ok(range && semver.satisfies(manifest.version, range), `@dshplus/bundle dependency ${name} (${range}) must include ${manifest.version}`);
}

const publishWorkflow = await readFile(resolve(root, '.github/workflows/publish.yml'), 'utf8');
assert.ok(
  publishWorkflow.includes('node scripts/publish.mjs --publish'),
  'The release workflow must use the workspace publish script',
);
assert.ok(
  publishWorkflow.includes('id-token: write'),
  'The release workflow must grant id-token: write for npm Trusted Publishing',
);
assert.ok(
  !publishWorkflow.includes('NODE_AUTH_TOKEN'),
  'The release workflow must use OIDC Trusted Publishing instead of NODE_AUTH_TOKEN',
);

console.log(`Checked ${files.length} JavaScript files, ${CLIENT_PACKAGES.length} client bundles, ${WORKSPACE_PACKAGES.length} workspace manifests, exports, and locales.`);

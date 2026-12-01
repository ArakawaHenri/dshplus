import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import { buildClientSource, CLIENT_PACKAGES, WORKSPACE_PACKAGES } from './build.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = WORKSPACE_PACKAGES;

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
    PACKAGES.flatMap(name => [
      jsFilesIn(resolve(root, 'packages', name, 'src')),
      jsFilesIn(resolve(root, 'packages', name, 'test')),
      jsFilesIn(resolve(root, 'packages', name, 'dist')),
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

const rootManifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
assert.equal(rootManifest.private, true, 'Workspace root package.json must be private');

const baseline = rootManifest.devDependencies['@deepseek-ai/dsh-session'];
assert.equal(semver.valid(baseline), baseline, 'The DSH test baseline must be an exact version');
for (const [name, version] of Object.entries(rootManifest.devDependencies)) {
  if (name.startsWith('@deepseek-ai/dsh-')) {
    assert.equal(version, baseline, `${name} must match the DSH test baseline ${baseline}`);
  }
}

// Match DSH app-boot's prerelease compatibility policy.
const admittedVersions = [baseline, ...['patch', 'minor', 'major'].flatMap(type => {
  const version = semver.inc(baseline.split('-')[0], type);
  return [version, `${version}-rc.1`];
})];

const manifests = new Map();
for (const dirName of PACKAGES) {
  const pkgDir = resolve(root, 'packages', dirName);
  const manifest = JSON.parse(await readFile(join(pkgDir, 'package.json'), 'utf8'));
  manifests.set(dirName, manifest);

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
    for (const version of admittedVersions) {
      assert.ok(
        semver.satisfies(version, range, { includePrerelease: true }),
        `${manifest.name}: ${label} (${range}) excludes ${version}`,
      );
    }
  }

  for (const lang of ['en', 'zh']) {
    const locale = JSON.parse(await readFile(join(pkgDir, `locale/${lang}.json`), 'utf8'));
    if (locale.meta?.detail) {
      assert.ok(
        existsSync(resolve(pkgDir, locale.meta.detail)),
        `${manifest.name}: locale/${lang}.json meta.detail missing: ${locale.meta.detail}`,
      );
    }
  }
}

const bundleVersion = manifests.get('bundle').version;
for (const [dirName, manifest] of manifests) {
  assert.equal(manifest.version, bundleVersion, `packages/${dirName} version must match @dshplus/bundle (${bundleVersion})`);
}
const leafNames = [...manifests.entries()]
  .filter(([dirName]) => dirName !== 'bundle')
  .map(([, manifest]) => manifest.name);
for (const dep of leafNames) {
  const range = manifests.get('bundle').dependencies?.[dep];
  assert.ok(range && semver.satisfies(bundleVersion, range), `@dshplus/bundle dependency ${dep} (${range}) must satisfy ${bundleVersion}`);
}

const publishWorkflow = await readFile(resolve(root, '.github/workflows/publish.yml'), 'utf8');
assert.ok(
  publishWorkflow.includes('node scripts/publish.mjs --publish'),
  'The release workflow must use the workspace publish script',
);

console.log(`Checked ${files.length} JavaScript files, ${CLIENT_PACKAGES.length} client bundles, ${PACKAGES.length} workspace manifests, exports, and locales.`);

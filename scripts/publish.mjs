import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const registry = 'https://registry.npmjs.org/';
const bundleName = '@dshplus/bundle';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

async function publishedIntegrity({ name, version }) {
  const url = new URL(`${encodeURIComponent(name)}/${version}`, registry);
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`npm registry returned HTTP ${response.status} for ${name}@${version}`);
  const metadata = await response.json();
  if (!metadata.dist?.integrity) throw new Error(`npm registry did not return integrity for ${name}@${version}`);
  return metadata.dist.integrity;
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--publish')) {
  throw new Error('Usage: node scripts/publish.mjs [--publish]');
}
const publish = args[0] === '--publish';
const directory = await mkdtemp(join(tmpdir(), 'dshplus-publish-'));

try {
  const packed = JSON.parse(execFileSync(npm, [
    'pack', '--workspaces', '--ignore-scripts', '--json', '--pack-destination', directory,
  ], { cwd: root, encoding: 'utf8' }));
  const bundle = packed.find(pkg => pkg.name === bundleName);
  if (!bundle) throw new Error(`npm pack did not produce ${bundleName}`);

  for (const pkg of [...packed.filter(pkg => pkg !== bundle), bundle]) {
    const spec = `${pkg.name}@${pkg.version}`;
    if (!publish) {
      console.log(`Packed ${spec}`);
      continue;
    }
    const integrity = await publishedIntegrity(pkg);
    if (integrity !== null) {
      if (integrity !== pkg.integrity) {
        throw new Error(`${spec} already exists on npm with different contents`);
      }
      console.log(`Already published ${spec}`);
      continue;
    }
    execFileSync(npm, [
      'publish', join(directory, pkg.filename), '--registry', registry,
      '--ignore-scripts', '--provenance', '--access', 'public',
    ], { cwd: root, stdio: 'inherit' });
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}

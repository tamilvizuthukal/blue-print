import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = await mkdtemp(join(tmpdir(), 'bp-matrix-tests-'));
const testFiles = [
  'tests/subUnitBalancer.test.ts',
  'tests/matrixAdvisor.test.ts',
  'tests/matrixCombinationDataset.test.ts',
];
try {
  await build({
    entryPoints: testFiles.map(file => join(root, file)),
    outdir: outDir,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    external: ['node:*'],
    logLevel: 'warning',
  });
  const child = spawn(
    process.execPath,
    ['--test', ...testFiles.map(file => join(outDir, file.replace(/^tests[\\/]/, '').replace(/\.ts$/, '.js')))],
    { stdio: 'inherit' }
  );
  const code = await new Promise(resolveExit => child.on('exit', code => resolveExit(code ?? 1)));
  process.exitCode = code;
} finally {
  await rm(outDir, { recursive: true, force: true });
}

import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const strictMode = process.argv.includes('--strict');

function parseNodeTestCounts(output) {
  const testsMatch = output.match(/ℹ tests (\d+)/);
  const passMatch = output.match(/ℹ pass (\d+)/);
  const failMatch = output.match(/ℹ fail (\d+)/);
  const skipMatch = output.match(/ℹ skipped (\d+)/);
  return {
    total: testsMatch ? Number(testsMatch[1]) : 0,
    passed: passMatch ? Number(passMatch[1]) : 0,
    failed: failMatch ? Number(failMatch[1]) : 0,
    skipped: skipMatch ? Number(skipMatch[1]) : 0,
  };
}

function parseCargoCounts(output) {
  let total = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  const regex = /test result: \w+\.\s+(\d+) passed;\s+(\d+) failed;\s+(\d+) ignored/g;
  let match;
  while ((match = regex.exec(output)) !== null) {
    const p = Number(match[1]);
    const f = Number(match[2]);
    const i = Number(match[3]);
    passed += p;
    failed += f;
    skipped += i;
    total += p + f + i;
  }
  return { total, passed, failed, skipped };
}

function parsePythonCounts(output) {
  const ranMatch = output.match(/Ran (\d+) tests?/);
  const total = ranMatch ? Number(ranMatch[1]) : 0;
  const failMatch = output.match(/failures=(\d+)/);
  const errMatch = output.match(/errors=(\d+)/);
  const skipMatch = output.match(/skipped=(\d+)/);
  const failed = (failMatch ? Number(failMatch[1]) : 0) + (errMatch ? Number(errMatch[1]) : 0);
  const skipped = skipMatch ? Number(skipMatch[1]) : 0;
  const passed = Math.max(0, total - failed - skipped);
  return { total, passed, failed, skipped };
}

async function runNodeSuite(name, entryPoints, { preExisting = false } = {}) {
  const outDir = await mkdtemp(join(tmpdir(), 'bp-all-tests-'));
  try {
    await build({
      entryPoints: entryPoints.map((f) => join(rootDir, f)),
      outdir: outDir,
      bundle: true,
      platform: 'node',
      target: 'node20',
      format: 'esm',
      external: ['node:*'],
      logLevel: 'warning',
    });

    const jsFiles = entryPoints.map((f) => join(outDir, `${basename(f, '.ts')}.js`));
    const res = spawnSync(process.execPath, ['--test', '--test-force-exit', ...jsFiles], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    const combinedOutput = `${res.stdout || ''}\n${res.stderr || ''}`;
    process.stdout.write(combinedOutput);
    const counts = parseNodeTestCounts(combinedOutput);
    return {
      name,
      runner: 'node --test',
      preExisting,
      exitCode: res.status ?? 1,
      status: (res.status ?? 1) === 0 ? 'passed' : preExisting ? 'known-failing' : 'failed',
      ...counts,
    };
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

function runCommandSuite(name, command, args, parser, { optionalIfMissing = false } = {}) {
  const res = spawnSync(command, args, {
    cwd: rootDir,
    encoding: 'utf8',
  });
  const combinedOutput = `${res.stdout || ''}\n${res.stderr || ''}`;
  process.stdout.write(combinedOutput);
  const counts = parser ? parser(combinedOutput) : { total: 1, passed: (res.status ?? 1) === 0 ? 1 : 0, failed: (res.status ?? 1) === 0 ? 0 : 1, skipped: 0 };
  return {
    name,
    runner: `${command} ${args.join(' ')}`,
    preExisting: false,
    exitCode: res.status ?? 1,
    status: (res.status ?? 1) === 0 ? 'passed' : optionalIfMissing ? 'skipped' : 'failed',
    ...counts,
  };
}

async function main() {
  const startedAt = new Date().toISOString();
  const suites = [];

  console.log('\n=== 1. Node Core Unit & Integration Suites ===');
  suites.push(
    await runNodeSuite('Node Core Unit Suites', [
      'tests/exactWeightageAllocator.test.ts',
      'tests/matrixAdvisor.test.ts',
      'tests/matrixCombinationDataset.test.ts',
      'tests/subUnitBalancer.test.ts',
      'tests/blueprintGeneration.test.ts',
      'tests/weightageValidation.test.ts',
      'tests/datasetPrep.test.ts',
    ])
  );
  suites.push(
    await runNodeSuite('Morphology Schema Suite', ['tests/unit/morphologySchema.test.ts'])
  );
  suites.push(
    await runNodeSuite('Subject-Verb Agreement Suite', ['tests/unit/subjectVerbAgreement.test.ts'])
  );
  suites.push(
    await runNodeSuite('API Integration Suite', ['tests/integration/api.test.ts'])
  );
  suites.push(
    await runNodeSuite('NLP Bridge Integration Suite', ['tests/integration/nlpBridge.test.ts'])
  );
  suites.push(
    await runNodeSuite('Semantic Guard Suite', ['tests/semantic/semanticGuard.test.ts'])
  );
  suites.push(
    await runNodeSuite('Proofread API Integration Suite', ['tests/integration/proofreadApi.test.ts'])
  );
  suites.push(
    await runNodeSuite('Phase 9 Monitoring Integration Suite', ['tests/integration/monitoring.test.ts'])
  );
  suites.push(
    await runNodeSuite('Phase 10 No-Op & Rule Audit Suite', ['tests/unit/phase10Rules.test.ts'])
  );
  suites.push(
    await runNodeSuite('Phase 14 Contextual Grammar Suite', ['tests/unit/contextualGrammar.test.ts'])
  );
  suites.push(
    await runNodeSuite('Phase 15 Hybrid Engine Suite', ['tests/unit/phase15Hybrid.test.ts'])
  );
  suites.push(
    await runNodeSuite('Clause & Recall Regression Suite', ['tests/unit/clauseAndRecall.test.ts'])
  );
  suites.push(
    await runNodeSuite('Part C Dataset Schema Suite', ['tests/unit/datasetSchemaPartC.test.ts'])
  );
  suites.push(
    await runNodeSuite('Tamil Grammar Rules Suite', ['tests/tamilGrammar.test.ts'])
  );

  console.log('\n=== 2. Node Pre-Existing Baseline Suites (Known Failures Tracked) ===');
  suites.push(
    await runNodeSuite(
      'Question Paper Layout & Renderer (Pre-Existing Baseline)',
      [
        'questionPaper/__tests__/layoutAndDocument.test.ts',
        'questionPaper/__tests__/pagination.test.ts',
        'questionPaper/__tests__/questionSequence.test.ts',
        'questionPaper/__tests__/typographyAndRenderer.test.ts',
      ],
      { preExisting: true }
    )
  );

  console.log('\n=== 3. Rust Engine Tests (cargo test) ===');
  suites.push(
    runCommandSuite(
      'Rust Tamil Engine',
      'cargo',
      ['test', '--manifest-path', 'rust-tamil-engine/Cargo.toml'],
      parseCargoCounts
    )
  );

  console.log('\n=== 4. Python Proofreader Tests (unittest) ===');
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  suites.push(
    runCommandSuite(
      'Python Tamil Proofreader',
      pythonCmd,
      ['-m', 'unittest', 'discover', '-s', 'tests/python', '-v'],
      parsePythonCounts
    )
  );

  console.log('\n=== 5. Fixture Validation ===');
  const fixtureValidator = join(rootDir, 'scripts', 'validate-fixtures.mjs');
  if (existsSync(fixtureValidator)) {
    suites.push(
      runCommandSuite('JSONL Fixture Validation', process.execPath, ['scripts/validate-fixtures.mjs'], null)
    );
  } else {
    suites.push({
      name: 'JSONL Fixture Validation',
      runner: 'node scripts/validate-fixtures.mjs',
      preExisting: false,
      exitCode: 0,
      status: 'skipped',
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
    });
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    startedAt,
    strictMode,
    totals: {
      total: suites.reduce((acc, s) => acc + s.total, 0),
      passed: suites.reduce((acc, s) => acc + s.passed, 0),
      failed: suites.reduce((acc, s) => acc + s.failed, 0),
      skipped: suites.reduce((acc, s) => acc + s.skipped, 0),
    },
    corePass: suites.filter((s) => !s.preExisting).every((s) => s.exitCode === 0),
    suites,
  };

  await mkdir(join(rootDir, 'reports'), { recursive: true });
  await writeFile(join(rootDir, 'reports', 'test-summary.json'), JSON.stringify(summary, null, 2), 'utf8');

  const lines = [
    '# Unified Test Run Report',
    '',
    `**Generated:** ${summary.generatedAt}  `,
    `**Core Suites Status:** ${summary.corePass ? 'PASS' : 'FAIL'}`,
    '',
    '| Suite | Runner | Status | Total | Passed | Failed | Skipped |',
    '| :--- | :--- | :--- | ---: | ---: | ---: | ---: |',
    ...suites.map(
      (s) =>
        `| ${s.name} | \`${s.runner}\` | ${s.status} | ${s.total} | ${s.passed} | ${s.failed} | ${s.skipped} |`
    ),
    '',
    `**Aggregate Totals:** ${summary.totals.total} total, ${summary.totals.passed} passed, ${summary.totals.failed} failed, ${summary.totals.skipped} skipped.`,
    '',
  ];
  await writeFile(join(rootDir, 'reports', 'test-report.md'), lines.join('\n'), 'utf8');

  const hasBlockingFailure = strictMode
    ? suites.some((s) => s.exitCode !== 0)
    : suites.some((s) => !s.preExisting && s.exitCode !== 0);

  if (hasBlockingFailure) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

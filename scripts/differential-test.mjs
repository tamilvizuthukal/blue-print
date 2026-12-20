import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);

async function loadJsChecker() {
  const outDir = await mkdtemp(join(tmpdir(), 'bp-diff-eval-'));
  await build({
    entryPoints: [join(rootDir, 'utils/tamilChecker.ts')],
    outdir: outDir,
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    logLevel: 'warning',
  });
  const mod = await import(pathToFileURL(join(outDir, 'tamilChecker.js')).href);
  return { mod, outDir };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function normalizeRuleId(id) {
  const map = {
    vetrumai_2_migum: 'case_2_migum',
    vetrumai_4_migum: 'case_4_migum',
    ezhuvai_payanilai_agreement: 'verb_agreement',
    adhika_exception_migathu: 'makaram_ketta_migaathu',
  };
  return map[id] || id || '';
}

function runJs(runTamilGrammarCheck, text) {
  const t0 = performance.now();
  const res = runTamilGrammarCheck(text);
  const latencyMs = performance.now() - t0;
  const issues = res
    .filter((r) => r.status !== 'correct')
    .map((r) => ({
      word: r.original,
      suggestion: r.suggestion || '',
      ruleId: r.ruleId || '',
      canonicalRuleId: normalizeRuleId(r.ruleId || ''),
      status: r.status,
    }));
  return { flagged: issues.length > 0, issues, latencyMs };
}

function runRust(wasmBridge, text) {
  const t0 = performance.now();
  const res = wasmBridge.checkSentenceGrammar(text, []);
  const latencyMs = performance.now() - t0;
  const issues = Array.isArray(res?.issues)
    ? res.issues.map((i) => {
        const rId = i.ruleId || i.rule_id || '';
        return {
          word: i.word || '',
          suggestion: i.suggestion || '',
          ruleId: rId,
          canonicalRuleId: normalizeRuleId(rId),
          status: i.decision || '',
        };
      })
    : [];
  return { flagged: issues.length > 0, issues, latencyMs };
}

function computeStats(cases, fn) {
  let tp = 0, fp = 0, fnCount = 0, tn = 0;
  const latencies = [];
  for (const c of cases) {
    const out = fn(c.input);
    latencies.push(out.latencyMs);
    const shouldFlag = Boolean(c.should_flag);
    if (shouldFlag && out.flagged) tp++;
    else if (!shouldFlag && out.flagged) fp++;
    else if (shouldFlag && !out.flagged) fnCount++;
    else tn++;
  }
  latencies.sort((a, b) => a - b);
  const total = cases.length;
  const p = tp + fp > 0 ? (tp / (tp + fp)) * 100 : 100;
  const r = tp + fnCount > 0 ? (tp / (tp + fnCount)) * 100 : 100;
  const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;
  const noop = fp + tn > 0 ? (tn / (fp + tn)) * 100 : 100;
  const acc = total > 0 ? ((tp + tn) / total) * 100 : 100;
  return {
    total, tp, fp, fn: fnCount, tn,
    precision: Number(p.toFixed(2)),
    recall: Number(r.toFixed(2)),
    f1: Number(f1.toFixed(2)),
    noopAcc: Number(noop.toFixed(2)),
    accuracy: Number(acc.toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
  };
}

async function main() {
  const { mod, outDir } = await loadJsChecker();
  const wasmBridge = require(join(rootDir, 'server/wasmBridge.js'));
  if (!wasmBridge.isAvailable()) {
    throw new Error('WASM engine is not available');
  }

  try {
    const lingRaw = await readFile(join(rootDir, 'tests/linguistic/linguistic-cases.jsonl'), 'utf8');
    const lingCases = lingRaw.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

    const smokeRaw = await readFile(join(rootDir, 'tests/fixtures/tamil-smoke.jsonl'), 'utf8');
    const smokeCases = smokeRaw.trim().split(/\r?\n/).filter(Boolean).map((l) => {
      const row = JSON.parse(l);
      return {
        test_id: row.id,
        rule_id: Array.isArray(row.error_types) ? row.error_types.join(',') : '',
        category: Array.isArray(row.error_types) && row.error_types.length > 0 ? row.error_types[0] : 'no_op',
        input: row.source_text,
        expected: row.target_text,
        should_flag: row.source_text.normalize('NFC') !== row.target_text.normalize('NFC'),
      };
    });

    const jsLing = computeStats(lingCases, (t) => runJs(mod.runTamilGrammarCheck, t));
    const rustLing = computeStats(lingCases, (t) => runRust(wasmBridge, t));
    const jsSmoke = computeStats(smokeCases, (t) => runJs(mod.runTamilGrammarCheck, t));
    const rustSmoke = computeStats(smokeCases, (t) => runRust(wasmBridge, t));

    // Differential comparison on all 107 combined cases + Unicode NFC/NFD check
    const allCases = [
      ...lingCases.map((c) => ({ ...c, dataset: 'linguistic-cases' })),
      ...smokeCases.map((c) => ({ ...c, dataset: 'tamil-smoke' })),
    ];

    const diffs = [];
    let unicodeMismatchesJs = 0;
    let unicodeMismatchesRust = 0;
    let decisionMatches = 0;
    let ruleIdMatches = 0;
    let suggestionMatches = 0;

    for (const c of allCases) {
      const nfc = c.input.normalize('NFC');
      const nfd = c.input.normalize('NFD');
      const jsNfc = runJs(mod.runTamilGrammarCheck, nfc);
      const jsNfd = runJs(mod.runTamilGrammarCheck, nfd);
      const rustNfc = runRust(wasmBridge, nfc);
      const rustNfd = runRust(wasmBridge, nfd);

      if (jsNfc.flagged !== jsNfd.flagged || jsNfc.issues.length !== jsNfd.issues.length) {
        unicodeMismatchesJs++;
      }
      if (rustNfc.flagged !== rustNfd.flagged || rustNfc.issues.length !== rustNfd.issues.length) {
        unicodeMismatchesRust++;
      }

      if (jsNfc.flagged === rustNfc.flagged) {
        decisionMatches++;
      }
      const jsRules = jsNfc.issues.map((i) => i.canonicalRuleId).join(',');
      const rustRules = rustNfc.issues.map((i) => i.canonicalRuleId).join(',');
      if (jsRules === rustRules) ruleIdMatches++;

      const jsSuggs = jsNfc.issues.map((i) => i.suggestion).join(',');
      const rustSuggs = rustNfc.issues.map((i) => i.suggestion).join(',');
      if (jsSuggs === rustSuggs) suggestionMatches++;

      if (jsNfc.flagged !== rustNfc.flagged || jsRules !== rustRules || jsSuggs !== rustSuggs) {
        diffs.push({
          id: c.test_id,
          dataset: c.dataset,
          shouldFlag: c.should_flag,
          input: c.input,
          js: jsNfc.issues.map((i) => `${i.word}->${i.suggestion}(${i.ruleId})`).join(' | ') || 'NO_OP',
          rust: rustNfc.issues.map((i) => `${i.word}->${i.suggestion}(${i.ruleId})`).join(' | ') || 'NO_OP',
        });
      }
    }

    const lines = [
      '# JS vs. Rust/WASM Differential Test Report (Phase 11)',
      '',
      `**Generated:** ${new Date().toISOString()}`,
      `**Reference Engine:** JS Rule Engine (\`utils/tamilChecker.ts\`) — selected due to higher accuracy and 100% pass rate on \`linguistic-cases.jsonl\`.`,
      `**Total Cases Evaluated:** ${allCases.length} (${lingCases.length} linguistic + ${smokeCases.length} smoke)`,
      '',
      '## 1. Accuracy & Latency Comparison',
      '',
      '| Engine | Dataset | Total | Precision | Recall | F1 | No-Op Acc | Overall Acc | p50 (ms) | p95 (ms) | p99 (ms) |',
      '| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      `| JS (\`tamilChecker.ts\`) | linguistic-cases | ${jsLing.total} | ${jsLing.precision}% | ${jsLing.recall}% | ${jsLing.f1}% | ${jsLing.noopAcc}% | ${jsLing.accuracy}% | ${jsLing.p50Ms} | ${jsLing.p95Ms} | ${jsLing.p99Ms} |`,
      `| Rust/WASM (\`wasmBridge.js\`) | linguistic-cases | ${rustLing.total} | ${rustLing.precision}% | ${rustLing.recall}% | ${rustLing.f1}% | ${rustLing.noopAcc}% | ${rustLing.accuracy}% | ${rustLing.p50Ms} | ${rustLing.p95Ms} | ${rustLing.p99Ms} |`,
      `| JS (\`tamilChecker.ts\`) | tamil-smoke | ${jsSmoke.total} | ${jsSmoke.precision}% | ${jsSmoke.recall}% | ${jsSmoke.f1}% | ${jsSmoke.noopAcc}% | ${jsSmoke.accuracy}% | ${jsSmoke.p50Ms} | ${jsSmoke.p95Ms} | ${jsSmoke.p99Ms} |`,
      `| Rust/WASM (\`wasmBridge.js\`) | tamil-smoke | ${rustSmoke.total} | ${rustSmoke.precision}% | ${rustSmoke.recall}% | ${rustSmoke.f1}% | ${rustSmoke.noopAcc}% | ${rustSmoke.accuracy}% | ${rustSmoke.p50Ms} | ${rustSmoke.p95Ms} | ${rustSmoke.p99Ms} |`,
      '',
      '## 2. Unicode Normalization & Agreement Summary',
      '',
      `- **JS NFC vs NFD mismatches:** ${unicodeMismatchesJs} / ${allCases.length}`,
      `- **Rust/WASM NFC vs NFD mismatches:** ${unicodeMismatchesRust} / ${allCases.length}`,
      `- **Flagging Decision Agreement:** ${decisionMatches} / ${allCases.length} (${((decisionMatches / allCases.length) * 100).toFixed(2)}%)`,
      `- **Canonical Rule ID Agreement:** ${ruleIdMatches} / ${allCases.length} (${((ruleIdMatches / allCases.length) * 100).toFixed(2)}%)`,
      `- **Suggestion Agreement:** ${suggestionMatches} / ${allCases.length} (${((suggestionMatches / allCases.length) * 100).toFixed(2)}%)`,
      '',
      `## 3. Divergent Cases (${diffs.length})`,
      '',
      '| ID | Dataset | Should Flag | Input | JS Output | Rust/WASM Output |',
      '| :--- | :--- | :---: | :--- | :--- | :--- |',
      ...diffs.map((d) => `| ${d.id} | ${d.dataset} | ${d.shouldFlag} | ${d.input} | ${d.js} | ${d.rust} |`),
      '',
    ];

    await mkdir(join(rootDir, 'reports'), { recursive: true });
    await writeFile(join(rootDir, 'reports/differential-test-report.md'), lines.join('\n'), 'utf8');
    console.log(`Differential test complete: ${diffs.length} divergences across ${allCases.length} cases.`);
    console.log(`JS linguistic=${jsLing.accuracy}% (No-Op ${jsLing.noopAcc}%) | Rust linguistic=${rustLing.accuracy}% (No-Op ${rustLing.noopAcc}%)`);
    console.log(`Unicode mismatches: JS=${unicodeMismatchesJs}, Rust=${unicodeMismatchesRust}`);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const require = createRequire(import.meta.url);

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function computeGleu(predTokens, refTokens) {
  if (predTokens.length === 0 && refTokens.length === 0) return 1;
  if (predTokens.length === 0 || refTokens.length === 0) return 0;
  let totalPrec = 0;
  let totalRec = 0;
  const maxN = Math.min(4, Math.max(predTokens.length, refTokens.length));
  for (let n = 1; n <= maxN; n++) {
    const pGrams = new Map();
    const rGrams = new Map();
    for (let i = 0; i <= predTokens.length - n; i++) {
      const g = predTokens.slice(i, i + n).join(' ');
      pGrams.set(g, (pGrams.get(g) || 0) + 1);
    }
    for (let i = 0; i <= refTokens.length - n; i++) {
      const g = refTokens.slice(i, i + n).join(' ');
      rGrams.set(g, (rGrams.get(g) || 0) + 1);
    }
    let overlap = 0;
    for (const [g, c] of pGrams.entries()) {
      overlap += Math.min(c, rGrams.get(g) || 0);
    }
    const pDenom = Math.max(1, predTokens.length - n + 1);
    const rDenom = Math.max(1, refTokens.length - n + 1);
    totalPrec += overlap / pDenom;
    totalRec += overlap / rDenom;
  }
  return Math.min(totalPrec / maxN, totalRec / maxN);
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function applyJsCorrections(text, results) {
  const tokens = text.trim().split(/\s+/);
  for (let i = 0; i < results.length && i < tokens.length; i++) {
    const r = results[i];
    if (r.status !== 'correct' && r.suggestion && r.suggestion !== r.original) {
      tokens[i] = r.suggestion;
    }
  }
  return tokens.join(' ').normalize('NFC');
}

function evaluatePredictions(cases, predictions, semanticGuard) {
  let tp = 0, fp = 0, fn = 0, tn = 0, exact = 0, semPreserved = 0;
  let cerSum = 0, werSum = 0, gleuSum = 0;
  const latencies = [];

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const p = predictions[i];
    const inp = c.input.normalize('NFC');
    const exp = c.expected.normalize('NFC');
    const pred = (p.predicted || inp).normalize('NFC');
    const shouldFlag = Boolean(c.should_flag);
    const flagged = Boolean(p.flagged);

    if (shouldFlag && flagged) tp++;
    else if (!shouldFlag && flagged) fp++;
    else if (shouldFlag && !flagged) fn++;
    else tn++;

    if (pred === exp) exact++;
    const pres = semanticGuard.checkSemanticPreservation(inp, pred, []);
    if (pres.preserved) semPreserved++;

    const charDist = levenshtein([...pred], [...exp]);
    cerSum += charDist / Math.max(1, [...exp].length);

    const predWords = pred.split(/\s+/).filter(Boolean);
    const expWords = exp.split(/\s+/).filter(Boolean);
    werSum += levenshtein(predWords, expWords) / Math.max(1, expWords.length);
    gleuSum += computeGleu(predWords, expWords);

    if (typeof p.latencyMs === 'number') latencies.push(p.latencyMs);
  }

  latencies.sort((a, b) => a - b);
  const n = cases.length;
  const precision = tp + fp > 0 ? (tp / (tp + fp)) * 100 : 100;
  const recall = tp + fn > 0 ? (tp / (tp + fn)) * 100 : 100;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? (fp / (fp + tn)) * 100 : 0;
  const fnr = tp + fn > 0 ? (fn / (tp + fn)) * 100 : 0;
  const noopAcc = fp + tn > 0 ? (tn / (fp + tn)) * 100 : 100;
  const acc = n > 0 ? ((tp + tn) / n) * 100 : 100;

  return {
    precision: precision.toFixed(2) + '%',
    recall: recall.toFixed(2) + '%',
    f1: f1.toFixed(2) + '%',
    accuracy: acc.toFixed(2) + '%',
    fpr: fpr.toFixed(2) + '%',
    fnr: fnr.toFixed(2) + '%',
    noopAcc: noopAcc.toFixed(2) + '%',
    exactMatch: ((exact / n) * 100).toFixed(2) + '%',
    cer: (cerSum / n).toFixed(4),
    wer: (werSum / n).toFixed(4),
    gleu: (gleuSum / n).toFixed(4),
    semanticPres: ((semPreserved / n) * 100).toFixed(2) + '%',
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
  };
}

async function main() {
  const outDir = await mkdtemp(join(tmpdir(), 'bp-qa-'));
  try {
    await build({
      entryPoints: [join(rootDir, 'utils/tamilChecker.ts')],
      outdir: outDir,
      bundle: true,
      platform: 'node',
      target: 'node20',
      format: 'esm',
      logLevel: 'warning',
    });
    const jsMod = await import(pathToFileURL(join(outDir, 'tamilChecker.js')).href);
    const wasmBridge = require(join(rootDir, 'server/wasmBridge.js'));
    const hybrid = require(join(rootDir, 'server/hybridProofreader.js'));
    const semanticGuard = require(join(rootDir, 'server/semanticGuard.js'));

    const lingRaw = await readFile(join(rootDir, 'tests/linguistic/linguistic-cases.jsonl'), 'utf8');
    const cases = lingRaw.trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

    // 1. JS predictions
    const jsPreds = cases.map((c) => {
      const t0 = performance.now();
      const res = jsMod.runTamilGrammarCheck(c.input);
      const latencyMs = performance.now() - t0;
      const flagged = res.some((r) => r.status !== 'correct');
      const predicted = applyJsCorrections(c.input, res);
      return { flagged, predicted, latencyMs };
    });

    // 2. Rust/WASM predictions
    const rustPreds = cases.map((c) => {
      const t0 = performance.now();
      const res = wasmBridge.checkSentenceGrammar(c.input, []);
      const latencyMs = performance.now() - t0;
      const issues = Array.isArray(res?.issues) ? res.issues : [];
      return {
        flagged: issues.length > 0,
        predicted: res?.corrected_sentence || c.input,
        latencyMs,
      };
    });

    // 3. Hybrid predictions (AI off for deterministic benchmark)
    const hybridPreds = [];
    for (const c of cases) {
      const t0 = performance.now();
      const res = await hybrid.proofreadText(c.input, { useAi: false });
      const latencyMs = performance.now() - t0;
      hybridPreds.push({
        flagged: Array.isArray(res.changes) && res.changes.length > 0,
        predicted: res.corrected_text || c.input,
        latencyMs,
      });
    }

    // 4. AI Baseline predictions (from nlp/evaluation/baseline_results.json)
    const aiPath = join(rootDir, 'nlp/evaluation/baseline_results.json');
    let aiMetrics = null;
    if (existsSync(aiPath)) {
      const aiData = JSON.parse(await readFile(aiPath, 'utf8'));
      if (aiData.status === 'completed' && Array.isArray(aiData.samples)) {
        const aiPreds = aiData.samples.map((s) => ({
          flagged: Boolean(s.flagged),
          predicted: s.predicted || s.input,
          latencyMs: s.latency_ms || 0,
        }));
        aiMetrics = evaluatePredictions(cases, aiPreds, semanticGuard);
      }
    }

    const jsMetrics = evaluatePredictions(cases, jsPreds, semanticGuard);
    const rustMetrics = evaluatePredictions(cases, rustPreds, semanticGuard);
    const hybridMetrics = evaluatePredictions(cases, hybridPreds, semanticGuard);

    const rows = [
      ['JS Rule Engine (`tamilChecker.ts`)', jsMetrics],
      ['Rust/WASM Engine (`wasmBridge.js`)', rustMetrics],
      ['Hybrid 10-Layer (`hybridProofreader.js`, AI off)', hybridMetrics],
      ...(aiMetrics ? [['AI Baseline (`GEC-mT5-Small-Tamil`, zero-shot)', aiMetrics]] : []),
    ];

    const tableHeader =
      '| Engine | Precision | Recall | F1 | Acc | FPR | FNR | No-Op Acc | Exact Match | CER | WER | GLEU | Semantic Pres | p50 (ms) | p95 (ms) | p99 (ms) |\n' +
      '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |';
    const tableRows = rows.map(
      ([name, m]) =>
        `| ${name} | ${m.precision} | ${m.recall} | ${m.f1} | ${m.accuracy} | ${m.fpr} | ${m.fnr} | ${m.noopAcc} | ${m.exactMatch} | ${m.cer} | ${m.wer} | ${m.gleu} | ${m.semanticPres} | ${m.p50} | ${m.p95} | ${m.p99} |`
    );

    const summary = {
      generatedAt: new Date().toISOString(),
      dataset: 'tests/linguistic/linguistic-cases.jsonl',
      totalCases: cases.length,
      engines: Object.fromEntries(rows),
      tableMarkdown: [tableHeader, ...tableRows].join('\n'),
    };

    await writeFile(join(rootDir, 'reports/benchmark-matrix.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log(summary.tableMarkdown);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

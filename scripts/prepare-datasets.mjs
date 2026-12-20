import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)));

async function loadDatasetPrepHelpers() {
  const outDir = await mkdtemp(join(tmpdir(), 'bp-dataset-prep-'));
  try {
    await build({
      entryPoints: [join(rootDir, 'utils/datasetPrep.ts')],
      outdir: outDir,
      bundle: true,
      platform: 'node',
      target: 'node20',
      format: 'esm',
      logLevel: 'warning',
    });
    const mod = await import(pathToFileURL(join(outDir, 'datasetPrep.js')).href);
    return mod;
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

function loadCsvGecRecords(csvText, { prefix, split, source, license, parseCsvRows }) {
  const rows = parseCsvRows(csvText);
  if (rows.length <= 1) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const inIdx = header.indexOf('input sentence');
  const outIdx = header.indexOf('output sentence');
  const srcCol = inIdx >= 0 ? inIdx : 0;
  const tgtCol = outIdx >= 0 ? outIdx : 1;

  const records = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 2) continue;
    const num = String(i).padStart(6, '0');
    records.push({
      id: `${prefix}-${split}-${num}`,
      source_text: row[srcCol] ?? '',
      target_text: row[tgtCol] ?? '',
      language_variety: 'modern_written',
      domain: 'general',
      source,
      license,
      annotator_status: 'verified',
      review_count: 1,
      split,
    });
  }
  return records;
}

async function main() {
  const { parseCsvRows, cleanAndDeduplicateRecords } = await loadDatasetPrepHelpers();

  const manifestPath = join(rootDir, 'data/manifests/dataset_manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));

  const rawInputs = [];
  const sourceCounts = [];

  const indicTrainPath = join(rootDir, 'data/raw/indicgec/train.csv');
  if (existsSync(indicTrainPath)) {
    const csv = await readFile(indicTrainPath, 'utf8');
    const recs = loadCsvGecRecords(csv, {
      prefix: 'indicgec',
      split: 'train',
      source: 'indicgec2025',
      license: 'MIT',
      parseCsvRows,
    });
    rawInputs.push(...recs);
    sourceCounts.push({ name: 'IndicGEC2025 (train.csv)', split: 'train', count: recs.length, license: 'MIT' });
  }

  const indicDevPath = join(rootDir, 'data/raw/indicgec/dev.csv');
  if (existsSync(indicDevPath)) {
    const csv = await readFile(indicDevPath, 'utf8');
    const recs = loadCsvGecRecords(csv, {
      prefix: 'indicgec',
      split: 'dev',
      source: 'indicgec2025',
      license: 'MIT',
      parseCsvRows,
    });
    rawInputs.push(...recs);
    sourceCounts.push({ name: 'IndicGEC2025 (dev.csv)', split: 'dev', count: recs.length, license: 'MIT' });
  }

  const smokePath = join(rootDir, 'tests/fixtures/tamil-smoke.jsonl');
  if (existsSync(smokePath)) {
    const lines = (await readFile(smokePath, 'utf8')).split(/\r?\n/).filter((l) => l.trim().length > 0);
    const recs = lines.map((line) => {
      const r = JSON.parse(line);
      return {
        ...r,
        error_category:
          Array.isArray(r.error_types) && r.error_types.length > 0 ? r.error_types[0] : 'no_op',
        acceptable_corrections: Array.isArray(r.acceptable_corrections)
          ? r.acceptable_corrections
          : [r.target_text],
      };
    });
    rawInputs.push(...recs);
    sourceCounts.push({
      name: 'tests/fixtures/tamil-smoke.jsonl',
      split: 'train/dev/test',
      count: recs.length,
      license: 'project_owned',
    });
  }

  const lingPath = join(rootDir, 'tests/linguistic/linguistic-cases.jsonl');
  if (existsSync(lingPath)) {
    const lines = (await readFile(lingPath, 'utf8')).split(/\r?\n/).filter((l) => l.trim().length > 0);
    const recs = lines.map((line) => {
      const r = JSON.parse(line);
      const isNoOp = !r.should_flag;
      return {
        id: r.test_id,
        source_text: r.input,
        target_text: r.expected,
        acceptable_corrections: [r.expected],
        error_category: isNoOp ? 'no_op' : r.category || 'grammar',
        error_types: isNoOp ? [] : [r.category || 'grammar'],
        language_variety: 'modern_written',
        domain: 'linguistic_suite',
        source: 'curated_linguistic_suite',
        license: 'project_owned',
        annotator_status: 'human_verified',
        review_count: 2,
        split: 'test',
      };
    });
    rawInputs.push(...recs);
    sourceCounts.push({
      name: 'tests/linguistic/linguistic-cases.jsonl',
      split: 'test',
      count: recs.length,
      license: 'project_owned',
    });
  }

  const { records, stats } = cleanAndDeduplicateRecords(rawInputs);

  const processedDir = join(rootDir, 'data/processed');
  await mkdir(processedDir, { recursive: true });

  const toJsonl = (arr) => arr.map((r) => JSON.stringify(r)).join('\n') + (arr.length ? '\n' : '');

  const indicTrainClean = records.filter((r) => r.source === 'indicgec2025' && r.split === 'train');
  const indicDevClean = records.filter((r) => r.source === 'indicgec2025' && r.split === 'dev');
  const lockedBenchmark = records.filter((r) => r.split === 'test');
  const noopCollection = records.filter((r) => r.source_text === r.target_text);

  await writeFile(join(processedDir, 'indicgec-train.jsonl'), toJsonl(indicTrainClean), 'utf8');
  await writeFile(join(processedDir, 'indicgec-dev.jsonl'), toJsonl(indicDevClean), 'utf8');
  await writeFile(join(processedDir, 'all-gec.jsonl'), toJsonl(records), 'utf8');
  await writeFile(join(processedDir, 'locked-benchmark.jsonl'), toJsonl(lockedBenchmark), 'utf8');
  await writeFile(join(processedDir, 'noop-collection.jsonl'), toJsonl(noopCollection), 'utf8');

  // Category-stratified outputs
  const byCategoryDir = join(processedDir, 'by-category');
  await mkdir(byCategoryDir, { recursive: true });
  const categoryMap = new Map();
  for (const r of records) {
    const cat =
      r.error_category ||
      (r.source_text === r.target_text ? 'no_op' : 'general_gec');
    if (!categoryMap.has(cat)) categoryMap.set(cat, []);
    categoryMap.get(cat).push({
      ...r,
      error_category: cat,
      acceptable_corrections: Array.isArray(r.acceptable_corrections)
        ? r.acceptable_corrections
        : [r.target_text],
    });
  }
  for (const [cat, arr] of categoryMap.entries()) {
    const safeCat = cat.replace(/[^a-zA-Z0-9_-]/g, '_');
    await writeFile(join(byCategoryDir, `${safeCat}.jsonl`), toJsonl(arr), 'utf8');
  }

  await mkdir(join(rootDir, 'reports'), { recursive: true });

  const manifestRows = (manifest.datasets || []).map(
    (d) =>
      `| ${d.name} | ${d.status} | ${d.license} | ${d.commercial_allowed === null ? 'unverified' : d.commercial_allowed ? 'yes' : 'no'} |`
  );

  const reportLines = [
    '# Dataset Quality & Provenance Report (Phase 12)',
    '',
    `**Generated:** ${new Date().toISOString()}  `,
    `**Manifest:** \`data/manifests/dataset_manifest.json\` (${(manifest.datasets || []).length} entries)`,
    '',
    '## 1. Raw GEC Sources Ingested',
    '',
    '| Source | Original Split | Raw Records | License |',
    '| :--- | :--- | ---: | :--- |',
    ...sourceCounts.map((s) => `| ${s.name} | ${s.split} | ${s.count} | ${s.license} |`),
    '',
    '## 2. Cleaning, Deduplication & Leakage Metrics',
    '',
    `- **Total raw records read:** ${stats.totalInput}`,
    `- **Empty text rejected:** ${stats.emptyRejected}`,
    `- **Invalid Unicode (U+FFFD / lone surrogates) rejected:** ${stats.invalidUnicodeRejected}`,
    `- **Exact duplicates removed (same split):** ${stats.exactDuplicatesRemoved}`,
    `- **Normalized duplicates removed (same split):** ${stats.normalizedDuplicatesRemoved}`,
    `- **Cross-split leakage detected:** ${stats.crossSplitLeakageDetected}`,
    `- **Cross-split leakage removed (kept highest-priority split test > dev > train):** ${stats.crossSplitLeakageRemoved}`,
    `- **Total clean processed records:** ${stats.totalOutput}`,
    '',
    '## 3. Processed Output Distribution (`data/processed/`)',
    '',
    `- \`data/processed/indicgec-train.jsonl\`: ${indicTrainClean.length} records`,
    `- \`data/processed/indicgec-dev.jsonl\`: ${indicDevClean.length} records`,
    `- \`data/processed/locked-benchmark.jsonl\`: ${lockedBenchmark.length} records`,
    `- \`data/processed/noop-collection.jsonl\`: ${noopCollection.length} records`,
    `- \`data/processed/all-gec.jsonl\`: ${records.length} records`,
    `- **Split distribution:** train=${stats.bySplit.train}, dev=${stats.bySplit.dev}, test=${stats.bySplit.test}`,
    `- **Category distribution:** ${Array.from(categoryMap.entries()).map(([k, v]) => `${k}=${v.length}`).join(', ')}`,
    '',
    '## 4. Phase 12 Target Gap Analysis (Human-Verified Gold Policy)',
    '',
    '> **Policy:** Auto-generated corrections are NEVER added to the Gold Dataset without human verification.',
    '',
    '| Target | Current Clean Count | Phase 12 Target | Status |',
    '| :--- | ---: | ---: | :---: |',
    `| Human-Verified Training Records | ${stats.bySplit.train} | 30,000 | GAP_REQUIRES_ANNOTATION |`,
    `| Locked Benchmark Records | ${lockedBenchmark.length} | 5,000 | GAP_REQUIRES_ANNOTATION |`,
    `| Valid No-Op Test Collection | ${noopCollection.length} | 2,000 | GAP_REQUIRES_ANNOTATION |`,
    '',
    '## 5. License & Commercial-Use Status (from Manifest)',
    '',
    '| Dataset | Status | License | Commercial Allowed |',
    '| :--- | :--- | :--- | :--- |',
    ...manifestRows,
    '',
  ];

  await writeFile(join(rootDir, 'reports/dataset-quality-report.md'), reportLines.join('\n'), 'utf8');
  console.log(
    `Dataset preparation complete: ${stats.totalInput} raw -> ${stats.totalOutput} clean (train=${stats.bySplit.train}, dev=${stats.bySplit.dev}, test=${stats.bySplit.test}).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

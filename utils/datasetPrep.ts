export type SplitName = 'train' | 'dev' | 'test';

export interface RawGecInput {
  id: string;
  source_text: string;
  target_text: string;
  error_types?: string[];
  language_variety?: string;
  domain?: string;
  source: string;
  license: string;
  annotator_status?: string;
  review_count?: number;
  split: SplitName;
  acceptable_targets?: string[];
}

export interface CleanGecRecord {
  id: string;
  source_text: string;
  target_text: string;
  acceptable_targets?: string[];
  error_types: string[];
  language_variety: string;
  domain: string;
  source: string;
  license: string;
  annotator_status: string;
  review_count: number;
  split: SplitName;
}

export interface DatasetPrepStats {
  totalInput: number;
  emptyRejected: number;
  invalidUnicodeRejected: number;
  exactDuplicatesRemoved: number;
  normalizedDuplicatesRemoved: number;
  crossSplitLeakageDetected: number;
  crossSplitLeakageRemoved: number;
  totalOutput: number;
  bySplit: Record<SplitName, number>;
}

const LONE_SURROGATE_RE = /[\uD800-\uDFFF]/;

export function hasInvalidUnicode(text: string): boolean {
  if (typeof text !== 'string') return true;
  if (text.includes('\uFFFD')) return true;
  return LONE_SURROGATE_RE.test(text);
}

export function normalizeTamilNfc(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function normalizeForDedup(text: string): string {
  return normalizeTamilNfc(text)
    .toLowerCase()
    .replace(/[.,;:!?'"“”‘’()[\]{}\-–—]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * RFC-4180 CSV parser supporting quoted fields, embedded commas, newlines, and doubled quotes ("").
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const SPLIT_PRIORITY: Record<SplitName, number> = {
  test: 3,
  dev: 2,
  train: 1,
};

export function cleanAndDeduplicateRecords(inputs: RawGecInput[]): {
  records: CleanGecRecord[];
  stats: DatasetPrepStats;
} {
  const stats: DatasetPrepStats = {
    totalInput: inputs.length,
    emptyRejected: 0,
    invalidUnicodeRejected: 0,
    exactDuplicatesRemoved: 0,
    normalizedDuplicatesRemoved: 0,
    crossSplitLeakageDetected: 0,
    crossSplitLeakageRemoved: 0,
    totalOutput: 0,
    bySplit: { train: 0, dev: 0, test: 0 },
  };

  // Sort by split priority (test > dev > train) so leakage keeps the higher-priority evaluation split
  const prioritized = [...inputs].sort(
    (a, b) => SPLIT_PRIORITY[b.split] - SPLIT_PRIORITY[a.split]
  );

  const exactSeen = new Map<string, SplitName>();
  const normSourceSeen = new Map<string, SplitName>();
  const records: CleanGecRecord[] = [];

  for (const item of prioritized) {
    if (hasInvalidUnicode(item.source_text) || hasInvalidUnicode(item.target_text)) {
      stats.invalidUnicodeRejected++;
      continue;
    }

    const sourceText = normalizeTamilNfc(item.source_text);
    const targetText = normalizeTamilNfc(item.target_text);

    if (!sourceText || !targetText) {
      stats.emptyRejected++;
      continue;
    }

    const exactKey = `${sourceText}\0${targetText}`;
    const existingExactSplit = exactSeen.get(exactKey);
    if (existingExactSplit) {
      if (existingExactSplit !== item.split) {
        stats.crossSplitLeakageDetected++;
        stats.crossSplitLeakageRemoved++;
      } else {
        stats.exactDuplicatesRemoved++;
      }
      continue;
    }

    const normKey = normalizeForDedup(sourceText);
    const existingNormSplit = normSourceSeen.get(normKey);
    if (existingNormSplit) {
      if (existingNormSplit !== item.split) {
        stats.crossSplitLeakageDetected++;
        stats.crossSplitLeakageRemoved++;
      } else {
        stats.normalizedDuplicatesRemoved++;
      }
      continue;
    }

    exactSeen.set(exactKey, item.split);
    normSourceSeen.set(normKey, item.split);

    const isNoOp = sourceText === targetText;
    const errorTypes =
      Array.isArray(item.error_types)
        ? item.error_types
        : isNoOp
        ? []
        : ['grammar'];

    const clean: CleanGecRecord = {
      id: item.id,
      source_text: sourceText,
      target_text: targetText,
      ...(item.acceptable_targets && item.acceptable_targets.length > 0
        ? { acceptable_targets: item.acceptable_targets.map(normalizeTamilNfc) }
        : {}),
      error_types: errorTypes,
      language_variety: item.language_variety || 'modern_written',
      domain: item.domain || 'general',
      source: item.source,
      license: item.license,
      annotator_status: item.annotator_status || 'verified',
      review_count: typeof item.review_count === 'number' ? item.review_count : 1,
      split: item.split,
    };

    records.push(clean);
    stats.bySplit[clean.split]++;
  }

  stats.totalOutput = records.length;
  return { records, stats };
}

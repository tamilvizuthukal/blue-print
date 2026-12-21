import initWasm, {
  evaluate_sandhi_pair_wasm,
  evaluate_sandhi_with_context_wasm,
  check_sentence_grammar_wasm,
  get_tamil_letter_count,
  analyze_tamil_morphology_wasm,
  TamilDictionaryIndex,
} from '../src/wasm-tamil/rust_tamil_engine';
import { CustomSandhiRule } from '../types';

export interface WasmSandhiResult {
  decision: 'migum' | 'migathu' | 'marabu' | 'agreement' | 'none';
  ruleId: string;
  ruleTitle: string;
  explanation: string;
  reason?: string;
  sourceReference?: string;
  example: string;
  suggestion: string;
  prevGrammarTag?: string;
  nextGrammarTag?: string;
}

let wasmReady = false;
let initPromise: Promise<boolean> | null = null;

export function ensureWasmTamilReady(): Promise<boolean> {
  if (wasmReady) return Promise.resolve(true);
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const wasmUrl = new URL('../src/wasm-tamil/rust_tamil_engine_bg.wasm', import.meta.url);
      await initWasm({ module_or_path: wasmUrl });
      wasmReady = true;
      return true;
    } catch (err) {
      console.warn('Browser Rust WASM engine failed to initialize (using TS fallback):', err);
      return false;
    }
  })();

  return initPromise;
}

export function isWasmTamilReady(): boolean {
  return wasmReady;
}

export function evaluateSandhiPairWasm(
  prevWord: string,
  nextWord: string,
  customRules?: CustomSandhiRule[]
): WasmSandhiResult | null {
  if (!wasmReady) return null;
  try {
    const raw = evaluate_sandhi_pair_wasm(
      prevWord,
      nextWord,
      customRules && customRules.length > 0 ? JSON.stringify(customRules) : '[]'
    );
    if (!raw || raw === 'null') return null;
    return JSON.parse(raw) as WasmSandhiResult;
  } catch {
    return null;
  }
}

export function evaluateSandhiWithContextWasm(
  prevWord: string,
  nextWord: string,
  customRules?: CustomSandhiRule[]
): WasmSandhiResult | null {
  if (!wasmReady) return null;
  try {
    const raw = evaluate_sandhi_with_context_wasm(
      prevWord,
      nextWord,
      customRules && customRules.length > 0 ? JSON.stringify(customRules) : '[]'
    );
    if (!raw || raw === 'null') return null;
    return JSON.parse(raw) as WasmSandhiResult;
  } catch {
    return null;
  }
}

export interface WasmWordGrammarProfile {
  word: string;
  root: string;
  pos: string;
  grammarTag: string;
  sourceReference: string;
  sandhiExpectation: string;
  ruleId: string;
  ruleTitle: string;
  reason: string;
  example: string;
  subjectAgreement: string | null;
  verbAgreement: string | null;
}

export interface WasmSentenceGrammarIssue {
  index: number;
  word: string;
  nextWord: string;
  decision: string;
  ruleId: string;
  ruleTitle: string;
  reason: string;
  sourceReference: string;
  example: string;
  suggestion: string;
}

export interface WasmSentenceGrammarResult {
  sentence: string;
  tokens: string[];
  issues: WasmSentenceGrammarIssue[];
  morphologies: WasmMorphAnalysisResponse[];
  grammarProfiles: WasmWordGrammarProfile[];
  correctedSentence: string;
}

export function checkSentenceGrammarWasm(
  sentence: string,
  customRules?: CustomSandhiRule[]
): WasmSentenceGrammarResult | null {
  if (!wasmReady || !sentence) return null;
  try {
    const raw = check_sentence_grammar_wasm(
      sentence,
      customRules && customRules.length > 0 ? JSON.stringify(customRules) : '[]'
    );
    if (!raw) return null;
    return JSON.parse(raw) as WasmSentenceGrammarResult;
  } catch {
    return null;
  }
}

export function getTamilLetterCountWasm(word: string): number | null {
  if (!wasmReady) return null;
  try {
    return get_tamil_letter_count(word);
  } catch {
    return null;
  }
}

export function createWasmDictionaryIndex(): TamilDictionaryIndex | null {
  if (!wasmReady) return null;
  try {
    return new TamilDictionaryIndex();
  } catch {
    return null;
  }
}

export interface WasmMorphemeSegment {
  form: string;
  role: string;
  label: string;
}

export interface WasmMorphCandidate {
  root: string;
  pos: string;
  posTamil: string;
  morphemes: WasmMorphemeSegment[];
  inDictionary: boolean;
  score: number;
}

export interface WasmMorphAnalysisResponse {
  word: string;
  best: WasmMorphCandidate | null;
  candidates: WasmMorphCandidate[];
}

export function analyzeMorphologyWasm(word: string): WasmMorphAnalysisResponse | null {
  if (!wasmReady || !word) return null;
  try {
    const raw = analyze_tamil_morphology_wasm(word);
    return JSON.parse(raw) as WasmMorphAnalysisResponse;
  } catch {
    return null;
  }
}

/* tslint:disable */
/* eslint-disable */

export class TamilDictionaryIndex {
    free(): void;
    [Symbol.dispose](): void;
    add_words(words_json: string): number;
    analyze_morphology(word: string): string;
    batch_analyze_morphology(words_json: string): string;
    check_sentence_grammar(sentence: string, custom_rules_json: string): string;
    check_words(words_json: string): string;
    evaluate_sandhi_with_context(prev_word: string, next_word: string, custom_rules_json: string): string;
    init_words(words_json: string): number;
    constructor();
    remove_words(words_json: string): number;
    search(query: string, page: number, limit: number, match_case: boolean, match_whole_word: boolean): string;
    size(): number;
    suggest(word: string, limit: number): string;
}

export function analyze_tamil_morphology_wasm(word: string): string;

export function check_sentence_grammar_wasm(sentence: string, custom_rules_json: string): string;

export function evaluate_sandhi_pair_wasm(prev_word: string, next_word: string, custom_rules_json: string): string;

export function evaluate_sandhi_with_context_wasm(prev_word: string, next_word: string, custom_rules_json: string): string;

export function get_tamil_letter_count(word: string): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_tamildictionaryindex_free: (a: number, b: number) => void;
    readonly analyze_tamil_morphology_wasm: (a: number, b: number) => [number, number];
    readonly check_sentence_grammar_wasm: (a: number, b: number, c: number, d: number) => [number, number];
    readonly evaluate_sandhi_pair_wasm: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly evaluate_sandhi_with_context_wasm: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly get_tamil_letter_count: (a: number, b: number) => number;
    readonly tamildictionaryindex_add_words: (a: number, b: number, c: number) => number;
    readonly tamildictionaryindex_analyze_morphology: (a: number, b: number, c: number) => [number, number];
    readonly tamildictionaryindex_batch_analyze_morphology: (a: number, b: number, c: number) => [number, number];
    readonly tamildictionaryindex_check_sentence_grammar: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly tamildictionaryindex_check_words: (a: number, b: number, c: number) => [number, number];
    readonly tamildictionaryindex_evaluate_sandhi_with_context: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly tamildictionaryindex_init_words: (a: number, b: number, c: number) => number;
    readonly tamildictionaryindex_new: () => number;
    readonly tamildictionaryindex_remove_words: (a: number, b: number, c: number) => number;
    readonly tamildictionaryindex_search: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number];
    readonly tamildictionaryindex_size: (a: number) => number;
    readonly tamildictionaryindex_suggest: (a: number, b: number, c: number, d: number) => [number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

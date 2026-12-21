const path = require('path');

let wasmModule = null;
let dictIndex = null;
let ready = false;

try {
  wasmModule = require(path.join(__dirname, 'wasm-tamil', 'rust_tamil_engine.js'));
  dictIndex = new wasmModule.TamilDictionaryIndex();
} catch (err) {
  console.warn('Rust WASM engine not available in Node (falling back to Python/JS):', err.message);
}

function isAvailable() {
  return Boolean(wasmModule && dictIndex);
}

function isReady() {
  return Boolean(ready && dictIndex);
}

function initWords(words) {
  if (!isAvailable()) return null;
  try {
    const count = dictIndex.init_words(JSON.stringify(words || []));
    ready = true;
    return { count };
  } catch (err) {
    console.warn('WASM initWords failed:', err.message);
    return null;
  }
}

function addWords(words) {
  if (!isReady() || !Array.isArray(words) || words.length === 0) return null;
  try {
    const added = dictIndex.add_words(JSON.stringify(words));
    return { added };
  } catch {
    return null;
  }
}

function removeWords(words) {
  if (!isReady() || !Array.isArray(words) || words.length === 0) return null;
  try {
    const removed = dictIndex.remove_words(JSON.stringify(words));
    return { removed };
  } catch {
    return null;
  }
}

function checkWords(words) {
  if (!isReady() || !Array.isArray(words) || words.length === 0) return null;
  try {
    return JSON.parse(dictIndex.check_words(JSON.stringify(words)));
  } catch {
    return null;
  }
}

function suggest(word, limit = 5) {
  if (!isReady() || !word) return null;
  try {
    return JSON.parse(dictIndex.suggest(String(word), limit));
  } catch {
    return null;
  }
}

function search({ query = '', page = 1, limit = 100, matchCase = false, matchWholeWord = false }) {
  if (!isReady()) return null;
  try {
    return JSON.parse(
      dictIndex.search(String(query || ''), Number(page) || 1, Number(limit) || 100, Boolean(matchCase), Boolean(matchWholeWord))
    );
  } catch {
    return null;
  }
}

function evaluateSandhiPair(prevWord, nextWord, customRules = []) {
  if (!isAvailable()) return null;
  try {
    const raw = wasmModule.evaluate_sandhi_pair_wasm(
      String(prevWord || ''),
      String(nextWord || ''),
      JSON.stringify(customRules || [])
    );
    return raw === 'null' ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function evaluateSandhiWithContext(prevWord, nextWord, customRules = []) {
  if (!isAvailable()) return null;
  try {
    const rulesJson = JSON.stringify(customRules || []);
    const raw = isReady()
      ? dictIndex.evaluate_sandhi_with_context(String(prevWord || ''), String(nextWord || ''), rulesJson)
      : wasmModule.evaluate_sandhi_with_context_wasm(String(prevWord || ''), String(nextWord || ''), rulesJson);
    return raw === 'null' ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function checkSentenceGrammar(sentence, customRules = []) {
  if (!isAvailable() || !sentence) return null;
  try {
    const rulesJson = JSON.stringify(customRules || []);
    const raw = isReady()
      ? dictIndex.check_sentence_grammar(String(sentence), rulesJson)
      : wasmModule.check_sentence_grammar_wasm(String(sentence), rulesJson);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function analyzeMorphology(word) {
  if (!isAvailable() || !word) return null;
  try {
    if (isReady()) {
      return JSON.parse(dictIndex.analyze_morphology(String(word)));
    }
    return JSON.parse(wasmModule.analyze_tamil_morphology_wasm(String(word)));
  } catch {
    return null;
  }
}

function batchAnalyzeMorphology(words) {
  if (!isReady() || !Array.isArray(words) || words.length === 0) return null;
  try {
    return JSON.parse(dictIndex.batch_analyze_morphology(JSON.stringify(words)));
  } catch {
    return null;
  }
}

module.exports = {
  isAvailable,
  isReady,
  initWords,
  addWords,
  removeWords,
  checkWords,
  suggest,
  search,
  evaluateSandhiPair,
  evaluateSandhiWithContext,
  checkSentenceGrammar,
  analyzeMorphology,
  batchAnalyzeMorphology,
};

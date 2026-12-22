'use strict';

/**
 * Tamil Morphological Analyzer, Phonotactic Validator & Weighted Suggestion Ranker
 *
 * Synthesizes techniques from:
 * 1. Dhanabalan et al. (2003): Morphological root/suffix decomposition (nouns, verbs,
 *    case markers, PNG markers, postpositions), character positioning rules, Tamil '99
 *    adjacent-key error weights, and similar-sounding letter confusion groups.
 * 2. Selvaraj et al. (2022): N-gram character similarity ratio (>= 0.25) and
 *    Minimum Edit Distance (MED) for non-word error correction.
 * 3. Yazhmozhi VM (2025/2026 - TamilSpell & TamilMayangoliSpell): UyirMei decomposition,
 *    Mayangoli & Kuril-Nedil confusion groups, and TamilSpell error code classification
 *    (NWE_INS, NWE_DEL, NWE_SUB, NWE_TPN, RWE_M, RWE_KN).
 */

const MAYANGOLI_GROUPS = [
  ['ல', 'ள', 'ழ'],
  ['ர', 'ற'],
  ['ந', 'ன', 'ண'],
];

const MAYANGOLI_MEI_GROUPS = [
  ['ல்', 'ள்', 'ழ்'],
  ['ர்', 'ற்'],
  ['ந்', 'ன்', 'ண்'],
];

const KURIL_NEDIL_PAIRS = [
  ['அ', 'ஆ'], ['இ', 'ஈ'], ['உ', 'ஊ'], ['எ', 'ஏ'], ['ஒ', 'ஓ'],
  ['\u0BBE', ''], // ா vs inherent அ
  ['\u0BBF', '\u0BC0'], // ி vs ீ
  ['\u0BC1', '\u0BC2'], // ு vs ூ
  ['\u0BC6', '\u0BC7'], // ெ vs ே
  ['\u0BCA', '\u0BCB'], // ொ vs ோ
];

// Tamil '99 adjacent consonant/vowel clusters (Dhanabalan et al., 2003 + TamilSpell, 2025)
const TAMIL99_ADJACENT_MAP = new Map([
  ['க', new Set(['ப', 'ம', 'த', 'ள', 'ற'])],
  ['ப', new Set(['க', 'ம', 'த', 'ன'])],
  ['ம', new Set(['ப', 'த', 'ந', 'ல'])],
  ['த', new Set(['ம', 'ந', 'ய', 'க'])],
  ['ந', new Set(['த', 'ய', 'ண'])],
  ['ல', new Set(['ள', 'ழ', 'ற', 'ர'])],
  ['ள', new Set(['ல', 'ழ', 'ண'])],
  ['ழ', new Set(['ல', 'ள', 'ர'])],
  ['ர', new Set(['ற', 'ல', 'ழ'])],
  ['ற', new Set(['ர', 'க', 'ல'])],
  ['ன', new Set(['ண', 'ந', 'ப'])],
  ['ண', new Set(['ன', 'ந', 'ள'])],
  ['ச', new Set(['ஞ', 'வ', 'ட'])],
  ['ட', new Set(['ச', 'வ', 'ண'])],
  ['வ', new Set(['ட', 'ச', 'ங'])],
  ['ய', new Set(['ந', 'த'])],
]);

// Character positioning rules (Tholkappiyam / Dhanabalan et al., 2003)
// Valid native word-initial consonants (உயிர்மெய் முதல் எழுத்துக்கள்)
const VALID_NATIVE_START_CONSONANTS = new Set(['க', 'ச', 'த', 'ந', 'ப', 'ம', 'வ', 'ய', 'ஞ', 'ங']);
const VALID_END_MEI = new Set(['ஞ்', 'ண்', 'ந்', 'ம்', 'ன்', 'ய்', 'ர்', 'ல்', 'வ்', 'ழ்', 'ள்']);

// Noun case suffixes & postpositions (Dhanabalan et al., 2003 Table 1 + Sec 3.3)
const NOUN_CASE_SUFFIXES = [
  'இடமிருந்து', 'ிலிருந்து', 'உடைய', 'க்காக', 'ுக்கு', 'க்கு', 'ோடு', 'ுடன்',
  'இடம்', 'இல்', 'ஆல்', 'இன்', 'அது', 'கண்', 'ஐ',
];

const PLURAL_SUFFIXES = ['மார்கள்', 'ங்கள்', 'க்கள்', 'கள்'];

const POSTPOSITIONS = new Set([
  'பற்றி', 'குறித்து', 'தவிர', 'கொண்டு', 'போல', 'விட', 'நோக்கி', 'சுற்றி', 'விட்டு',
  'முன்னிட்டு', 'வேண்டி', 'ஒட்டி', 'பொருத்து', 'பொறுத்தவரை', 'மீது', 'மேல்',
  'வழியாக', 'மூலமாக', 'வாயிலாக', 'கீழ்', 'இருந்து', 'உள்ள', 'ஆக', 'என்று',
  'முன்', 'பின்', 'உரிய', 'இடையே', 'மத்தியில்', 'எதிரில்', 'அருகில்', 'பதில்',
  'தகுந்த', 'மாறாக', 'நேராக',
]);

// Verb tense & PNG markers (Dhanabalan et al., 2003 Sec 3.2)
const VERB_PNG_SUFFIXES = [
  'கிறார்கள்', 'கின்றார்கள்', 'கிறீர்கள்', 'கின்றீர்கள்', 'கிறோம்', 'கின்றோம்',
  'கிறேன்', 'கின்றேன்', 'கிறாய்', 'கின்றாய்', 'கிறான்', 'கின்றான்',
  'கிறாள்', 'கின்றாள்', 'கிறார்', 'கின்றார்', 'கிறது', 'கின்றது', 'கின்றன',
  'தார்கள்', 'த்தார்கள்', 'ந்தார்கள்', 'ட்டார்கள்', 'னார்கள்',
  'தீர்கள்', 'த்தீர்கள்', 'ந்தீர்கள்', 'தோம்', 'த்தோம்', 'ந்தோம்',
  'தேன்', 'த்தேன்', 'ந்தேன்', 'தாய்', 'த்தாய்', 'ந்தாய்',
  'தான்', 'த்தான்', 'ந்தான்', 'தாள்', 'த்தாள்', 'ந்தாள்',
  'தார்', 'த்தார்', 'ந்தார்', 'தது', 'த்தது', 'ந்தது', 'தன',
  'வார்கள்', 'பார்கள்', 'வீர்கள்', 'பீர்கள்', 'வோம்', 'போம்',
  'வேன்', 'பேன்', 'வாய்', 'பாய்', 'வான்', 'பான்', 'வாள்', 'பாள்',
  'வார்', 'பார்', 'வும்', 'கும்', 'க்கும்', 'ட்டும்', 'றும்',
  'வில்லை', 'மாட்டான்', 'மாட்டாள்', 'மாட்டார்', 'மாட்டார்கள்', 'மாட்டோம்', 'மாட்டேன்',
];

const INVALID_TAMIL_CLUSTER_RE = /([\u0BBE-\u0BCD])\1|\u0BCD\u0BCD|^[\u0BBE-\u0BCD]/;

function splitGraphemes(word) {
  const str = String(word || '').normalize('NFC');
  return str.match(/[\u0B80-\u0BFF][\u0BBE-\u0BCD\u0BD7]?/g) || [...str];
}

/**
 * Validates Tamil phonotactics & character positioning rules (Dhanabalan et al., 2003 Sec 3.6).
 */
function validateTamilPhonotactics(word) {
  const clean = String(word || '').normalize('NFC').trim();
  if (!clean) {
    return { valid: false, reason: 'empty', isNativeStart: false, isValidEnd: false };
  }
  if (INVALID_TAMIL_CLUSTER_RE.test(clean)) {
    return { valid: false, reason: 'invalid_cluster', isNativeStart: false, isValidEnd: false };
  }
  const graphemes = splitGraphemes(clean);
  if (graphemes.length === 0) {
    return { valid: false, reason: 'no_graphemes', isNativeStart: false, isValidEnd: false };
  }
  const first = graphemes[0];
  const last = graphemes[graphemes.length - 1];
  const firstBase = first[0];
  const isUyirStart = firstBase >= '\u0B85' && firstBase <= '\u0B94';
  const isNativeStart = isUyirStart || VALID_NATIVE_START_CONSONANTS.has(firstBase);
  const endsWithPulli = last.endsWith('\u0BCD');
  const isValidEnd = !endsWithPulli || VALID_END_MEI.has(last);

  return {
    valid: isValidEnd,
    isNativeStart,
    isValidEnd,
    graphemeCount: graphemes.length,
    reason: !isValidEnd ? 'invalid_ending_mei' : !isNativeStart ? 'non_native_start_loanword' : 'ok',
  };
}

/**
 * Decomposes a Tamil word into root + morphological tags (POS, case, plural, tense/PNG).
 */
function analyzeMorphology(word) {
  const clean = String(word || '').normalize('NFC').replace(/[.,;:!?'"“”‘’()[\]{}]/g, '').trim();
  if (!clean) {
    return { word: '', root: '', pos: 'unknown', suffixes: [], features: {} };
  }

  if (POSTPOSITIONS.has(clean)) {
    return { word: clean, root: clean, pos: 'postposition', suffixes: [], features: {} };
  }

  // Check Verb Tense + PNG endings
  for (const vsuf of VERB_PNG_SUFFIXES) {
    if (clean.length > vsuf.length + 1 && clean.endsWith(vsuf)) {
      const root = clean.slice(0, clean.length - vsuf.length);
      const isNeg = vsuf === 'வில்லை' || vsuf.startsWith('மாட்ட');
      const isPlural = vsuf.endsWith('கள்') || vsuf.endsWith('ோம்') || vsuf.endsWith('ன');
      return {
        word: clean,
        root,
        pos: 'verb',
        suffixes: [vsuf],
        features: { negative: isNeg, plural: isPlural },
      };
    }
  }

  // Check Noun Case + Plural endings
  let working = clean;
  const suffixes = [];
  let caseMarker = null;
  let plural = false;

  for (const cs of NOUN_CASE_SUFFIXES) {
    if (working.length > cs.length + 1 && working.endsWith(cs)) {
      suffixes.unshift(cs);
      caseMarker = cs;
      working = working.slice(0, working.length - cs.length);
      break;
    }
  }
  for (const ps of PLURAL_SUFFIXES) {
    if (working.length > ps.length + 1 && working.endsWith(ps)) {
      suffixes.unshift(ps);
      plural = true;
      working = working.slice(0, working.length - ps.length);
      break;
    }
  }

  if (suffixes.length > 0) {
    return {
      word: clean,
      root: working,
      pos: 'noun',
      suffixes,
      features: { caseMarker, plural },
    };
  }

  return { word: clean, root: clean, pos: 'stem_or_uninflected', suffixes: [], features: {} };
}

function areMayangoliConfusable(g1, g2) {
  if (!g1 || !g2 || g1 === g2) return false;
  const b1 = g1[0];
  const b2 = g2[0];
  for (const grp of MAYANGOLI_GROUPS) {
    if (grp.includes(b1) && grp.includes(b2)) return true;
  }
  for (const grp of MAYANGOLI_MEI_GROUPS) {
    if (grp.includes(g1) && grp.includes(g2)) return true;
  }
  return false;
}

function areKurilNedilPair(g1, g2) {
  if (!g1 || !g2 || g1 === g2) return false;
  for (const [a, b] of KURIL_NEDIL_PAIRS) {
    if ((g1 === a && g2 === b) || (g1 === b && g2 === a)) return true;
  }
  // Same consonant base, Kuril vs Nedil vowel sign
  if (g1[0] === g2[0]) {
    const v1 = g1.slice(1);
    const v2 = g2.slice(1);
    for (const [a, b] of KURIL_NEDIL_PAIRS) {
      if ((v1 === a && v2 === b) || (v1 === b && v2 === a)) return true;
    }
  }
  return false;
}

function areAdjacentKeys(g1, g2) {
  if (!g1 || !g2) return false;
  const set = TAMIL99_ADJACENT_MAP.get(g1[0]);
  return Boolean(set && set.has(g2[0]));
}

/**
 * Weighted Damerau-Levenshtein distance over Tamil graphemes.
 * Lower cost for Mayangoli (0.35), Kuril-Nedil (0.4), and Tamil '99 adjacent keys (0.6).
 */
function weightedTamilEditDistance(sourceWord, targetWord) {
  const s = splitGraphemes(sourceWord);
  const t = splitGraphemes(targetWord);
  const m = s.length;
  const n = t.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const sg = s[i - 1];
      const tg = t[j - 1];
      let subCost = 1.0;
      if (sg === tg) {
        subCost = 0;
      } else if (areMayangoliConfusable(sg, tg)) {
        subCost = 0.35;
      } else if (areKurilNedilPair(sg, tg)) {
        subCost = 0.4;
      } else if (areAdjacentKeys(sg, tg)) {
        subCost = 0.6;
      }

      let best = Math.min(
        dp[i - 1][j] + 1.0,     // deletion
        dp[i][j - 1] + 1.0,     // insertion
        dp[i - 1][j - 1] + subCost
      );
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 0.75); // transposition
      }
      dp[i][j] = best;
    }
  }
  return Number(dp[m][n].toFixed(3));
}

/**
 * Character bigram similarity ratio (Selvaraj et al., 2022; Sakuntharaj & Mahesan, 2016).
 */
function ngramSimilarityRatio(w1, w2, n = 2) {
  const g1 = splitGraphemes(w1);
  const g2 = splitGraphemes(w2);
  if (g1.length === 0 || g2.length === 0) return 0;
  if (g1.length < n || g2.length < n) {
    const common = g1.filter((ch) => g2.includes(ch)).length;
    return (2 * common) / (g1.length + g2.length);
  }
  const makeGrams = (arr) => {
    const out = [];
    for (let i = 0; i <= arr.length - n; i += 1) {
      out.push(arr.slice(i, i + n).join(''));
    }
    return out;
  };
  const b1 = makeGrams(g1);
  const b2 = new Set(makeGrams(g2));
  let common = 0;
  for (const bg of b1) {
    if (b2.has(bg)) common += 1;
  }
  return Number(((2 * common) / (b1.length + b2.size)).toFixed(3));
}

/**
 * Classifies an error pair using TamilSpell taxonomy (Yazhmozhi, 2025):
 * RWE_M, RWE_KN, NWE_INS, NWE_DEL, NWE_SUB, NWE_TPN, SE_VA, SE_VD.
 */
function classifyTamilSpellErrorCode(original, suggestion, category = 'spelling') {
  const orig = String(original || '').normalize('NFC').trim();
  const sugg = String(suggestion || '').normalize('NFC').trim();
  if (!orig || !sugg || orig === sugg) return null;

  if (category === 'sandhi') {
    return sugg.length > orig.length ? 'SE_VA' : 'SE_VD';
  }

  const g1 = splitGraphemes(orig);
  const g2 = splitGraphemes(sugg);

  if (g1.length === g2.length) {
    let diffs = [];
    for (let i = 0; i < g1.length; i += 1) {
      if (g1[i] !== g2[i]) diffs.push([g1[i], g2[i]]);
    }
    if (diffs.length === 1) {
      const [a, b] = diffs[0];
      if (areMayangoliConfusable(a, b)) return 'RWE_M';
      if (areKurilNedilPair(a, b)) return 'RWE_KN';
      return 'NWE_SUB';
    }
    if (diffs.length === 2) {
      for (let i = 0; i < g1.length - 1; i += 1) {
        if (g1[i] === g2[i + 1] && g1[i + 1] === g2[i]) return 'NWE_TPN';
      }
    }
    return 'NWE_SUB';
  }

  return g2.length > g1.length ? 'NWE_DEL' : 'NWE_INS';
}

/**
 * Ranks candidate dictionary suggestions using weighted MED + N-gram similarity.
 */
function rankSpellingSuggestions(misspelledWord, candidates = [], limit = 5) {
  const scored = [];
  for (const cand of candidates) {
    if (!cand || cand === misspelledWord) continue;
    const dist = weightedTamilEditDistance(misspelledWord, cand);
    const sim = ngramSimilarityRatio(misspelledWord, cand, 2);
    if (dist <= 2.5 || sim >= 0.25) {
      const score = Number((sim * 0.5 + (1 / (1 + dist)) * 0.5).toFixed(4));
      scored.push({ word: cand, distance: dist, similarity: sim, score });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.distance - b.distance);
  return scored.slice(0, limit);
}

module.exports = {
  splitGraphemes,
  validateTamilPhonotactics,
  analyzeMorphology,
  areMayangoliConfusable,
  areKurilNedilPair,
  areAdjacentKeys,
  weightedTamilEditDistance,
  ngramSimilarityRatio,
  classifyTamilSpellErrorCode,
  rankSpellingSuggestions,
};

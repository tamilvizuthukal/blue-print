// Tamil Morphological, Phonological & Contextual POS Analyzer
// Provides Tamil character/phonology helpers, Kurriyalugaram classification,
// suffix/root morphological tagging, and sentence-level contextual disambiguation.

// ============================================================================
// 1. Tamil Phonology & Character Constants
// ============================================================================

export const TAMIL_UYIR_KURIL = ['அ', 'இ', 'உ', 'எ', 'ஒ'] as const;
export const TAMIL_UYIR_NEDIL = ['ஆ', 'ஈ', 'ஊ', 'ஏ', 'ஐ', 'ஓ', 'ஔ'] as const;
export const TAMIL_UYIR = [
  ...TAMIL_UYIR_KURIL,
  ...TAMIL_UYIR_NEDIL,
] as const;

export const TAMIL_VALLINAM = ['க', 'ச', 'ட', 'த', 'ப', 'ற'] as const;
export const TAMIL_VALLINAM_SANDHI = ['க', 'ச', 'த', 'ப'] as const;
export const TAMIL_MELLINAM = ['ங', 'ஞ', 'ண', 'ந', 'ம', 'ன'] as const;
export const TAMIL_IDAIYINAM = ['ய', 'ர', 'ல', 'வ', 'ழ', 'ள'] as const;
export const TAMIL_MEY = [
  ...TAMIL_VALLINAM,
  ...TAMIL_MELLINAM,
  ...TAMIL_IDAIYINAM,
] as const;
export const TAMIL_GRANTHA = ['ஜ', 'ஷ', 'ஸ', 'ஹ', 'ஶ'] as const;

export const PULLI = '\u0BCD'; // ்
export const AYTHAM = 'ஃ';

const VOWEL_SIGN_TO_VOWEL: Record<string, string> = {
  '\u0BBE': 'ஆ', // ா
  '\u0BBF': 'இ', // ி
  '\u0BC0': 'ஈ', // ீ
  '\u0BC1': 'உ', // ு
  '\u0BC2': 'ஊ', // ூ
  '\u0BC6': 'எ', // ெ
  '\u0BC7': 'ஏ', // ே
  '\u0BC8': 'ஐ', // ை
  '\u0BCA': 'ஒ', // ொ
  '\u0BCB': 'ஓ', // ோ
  '\u0BCC': 'ஔ', // ௌ
};

const KURIL_VOWELS = new Set<string>(TAMIL_UYIR_KURIL);
const NEDIL_VOWELS = new Set<string>(TAMIL_UYIR_NEDIL);
const UYIR_SET = new Set<string>(TAMIL_UYIR);
const VALLINAM_SET = new Set<string>(TAMIL_VALLINAM);
const VALLINAM_SANDHI_SET = new Set<string>(TAMIL_VALLINAM_SANDHI);
const MELLINAM_SET = new Set<string>(TAMIL_MELLINAM);
const IDAIYINAM_SET = new Set<string>(TAMIL_IDAIYINAM);
const MEY_SET = new Set<string>(TAMIL_MEY);
const GRANTHA_SET = new Set<string>(TAMIL_GRANTHA);

export type ConsonantClass = 'vallinam' | 'mellinam' | 'idaiyinam' | 'grantha';

export interface DecomposedLetter {
  raw: string;
  type: 'uyir' | 'mey' | 'uyirmey' | 'aytham' | 'other';
  consonant: string | null;
  consonantClass: ConsonantClass | null;
  vowel: string | null;
  vowelSign: string | null;
  isKuril: boolean;
  isNedil: boolean;
}

export type UgaramType =
  | 'van_thodar'
  | 'men_thodar'
  | 'idai_thodar'
  | 'uyir_thodar'
  | 'nedil_thodar'
  | 'aytha_thodar'
  | 'mutriyalugaram'
  | 'none';

export interface UgaramClassification {
  type: UgaramType;
  isKurriyalugaram: boolean;
  isMutriyalugaram: boolean;
  tamilLabel: string;
}

// ============================================================================
// 2. Phonology & Decomposition Helpers
// ============================================================================

/** Strip non-Tamil characters (punctuation, digits, Latin) while keeping Tamil Unicode block. */
export function getCleanTamilWord(word: string): string {
  if (!word) return '';
  let clean = '';
  for (let i = 0; i < word.length; i++) {
    const code = word.charCodeAt(i);
    if (code >= 0x0b80 && code <= 0x0bff) {
      clean += word[i];
    }
  }
  return clean;
}

/** Check whether a string contains at least one Tamil letter and is primarily Tamil. */
export function isTamilWord(word: string): boolean {
  const clean = getCleanTamilWord(word);
  return clean.length > 0;
}

function isCombiningTamilMark(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (code >= 0x0bbe && code <= 0x0bcd) || code === 0x0bd7;
}

/** Segment a Tamil word into orthographic Tamil letters (uyir, mey, uyirmey, aytham). */
export function segmentTamilLetters(word: string): string[] {
  const clean = getCleanTamilWord(word);
  const letters: string[] = [];
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (isCombiningTamilMark(ch) && letters.length > 0) {
      letters[letters.length - 1] += ch;
    } else {
      letters.push(ch);
    }
  }
  return letters;
}

function getConsonantClass(cons: string): ConsonantClass | null {
  if (VALLINAM_SET.has(cons)) return 'vallinam';
  if (MELLINAM_SET.has(cons)) return 'mellinam';
  if (IDAIYINAM_SET.has(cons)) return 'idaiyinam';
  if (GRANTHA_SET.has(cons)) return 'grantha';
  return null;
}

/** Decompose a single Tamil orthographic letter into consonant, vowel, and length info. */
export function decomposeTamilLetter(letter: string): DecomposedLetter {
  if (!letter) {
    return {
      raw: '',
      type: 'other',
      consonant: null,
      consonantClass: null,
      vowel: null,
      vowelSign: null,
      isKuril: false,
      isNedil: false,
    };
  }

  const base = letter[0];
  const sign = letter.slice(1);

  if (base === AYTHAM) {
    return {
      raw: letter,
      type: 'aytham',
      consonant: null,
      consonantClass: null,
      vowel: null,
      vowelSign: null,
      isKuril: false,
      isNedil: false,
    };
  }

  if (UYIR_SET.has(base) && !sign) {
    return {
      raw: letter,
      type: 'uyir',
      consonant: null,
      consonantClass: null,
      vowel: base,
      vowelSign: null,
      isKuril: KURIL_VOWELS.has(base),
      isNedil: NEDIL_VOWELS.has(base),
    };
  }

  if (MEY_SET.has(base) || GRANTHA_SET.has(base)) {
    const cClass = getConsonantClass(base);
    if (sign === PULLI) {
      return {
        raw: letter,
        type: 'mey',
        consonant: base,
        consonantClass: cClass,
        vowel: null,
        vowelSign: PULLI,
        isKuril: false,
        isNedil: false,
      };
    }

    const vowel = sign === '' ? 'அ' : VOWEL_SIGN_TO_VOWEL[sign] ?? null;
    return {
      raw: letter,
      type: 'uyirmey',
      consonant: base,
      consonantClass: cClass,
      vowel,
      vowelSign: sign || null,
      isKuril: vowel ? KURIL_VOWELS.has(vowel) : false,
      isNedil: vowel ? NEDIL_VOWELS.has(vowel) : false,
    };
  }

  return {
    raw: letter,
    type: 'other',
    consonant: null,
    consonantClass: null,
    vowel: null,
    vowelSign: null,
    isKuril: false,
    isNedil: false,
  };
}

/** Get the decomposed first Tamil letter of a word. */
export function getFirstTamilLetter(word: string): DecomposedLetter | null {
  const letters = segmentTamilLetters(word);
  return letters.length > 0 ? decomposeTamilLetter(letters[0]) : null;
}

/** Get the decomposed last Tamil letter of a word. */
export function getLastTamilLetter(word: string): DecomposedLetter | null {
  const letters = segmentTamilLetters(word);
  return letters.length > 0 ? decomposeTamilLetter(letters[letters.length - 1]) : null;
}

/** Check if a word starts with a vallinam consonant (by default க, ச, த, ப which double in sandhi). */
export function startsWithVallinam(word: string, sandhiOnly = true): boolean {
  const first = getFirstTamilLetter(word);
  if (!first || !first.consonant) return false;
  return sandhiOnly
    ? VALLINAM_SANDHI_SET.has(first.consonant)
    : VALLINAM_SET.has(first.consonant);
}

/** Return the initial sandhi consonant ('க' | 'ச' | 'த' | 'ப') if the word starts with one, else null. */
export function getInitialSandhiConsonant(word: string): string | null {
  const first = getFirstTamilLetter(word);
  if (!first || !first.consonant) return null;
  return VALLINAM_SANDHI_SET.has(first.consonant) ? first.consonant : null;
}

/** Check if a word ends in a vowel (uyir) or long vowel (nedil uyirmey). */
export function endsWithUyirOrNedil(word: string): boolean {
  const last = getLastTamilLetter(word);
  if (!last) return false;
  return last.type === 'uyir' || last.isNedil;
}

/**
 * Classify a word's final உகரம் (உ-ending) into the 6 Kurriyalugaram types
 * or Mutriyalugaram according to standard Tamil phonology (நன்னூல்).
 */
export function classifyUgaramEnding(word: string): UgaramClassification {
  const letters = segmentTamilLetters(word);
  if (letters.length === 0) {
    return { type: 'none', isKurriyalugaram: false, isMutriyalugaram: false, tamilLabel: '' };
  }

  const last = decomposeTamilLetter(letters[letters.length - 1]);
  if (last.vowel !== 'உ') {
    return { type: 'none', isKurriyalugaram: false, isMutriyalugaram: false, tamilLabel: '' };
  }

  // Non-vallinam + உ (e.g., தெரு, அணு, கதவு, திரு, நடு, பொது, முழு, பசு) => முற்றியலுகரம்
  if (last.consonantClass !== 'vallinam') {
    return {
      type: 'mutriyalugaram',
      isKurriyalugaram: false,
      isMutriyalugaram: true,
      tamilLabel: 'முற்றியலுகரம்',
    };
  }

  // Single-letter word ending in vallinam+உ (e.g. து, கு) => முற்றியலுகரம்
  if (letters.length === 1) {
    return {
      type: 'mutriyalugaram',
      isKurriyalugaram: false,
      isMutriyalugaram: true,
      tamilLabel: 'முற்றியலுகரம்',
    };
  }

  const prev = decomposeTamilLetter(letters[letters.length - 2]);

  // Two-letter word: நெடில் + வல்லின உகரம் => நெடில்தொடர்க் குற்றியலுகரம்
  // குறில் + வல்லின உகரம் (e.g., அது, இது, எது, படு, விடு, தொடு) => முற்றியலுகரம்
  if (letters.length === 2) {
    if (prev.isNedil) {
      return {
        type: 'nedil_thodar',
        isKurriyalugaram: true,
        isMutriyalugaram: false,
        tamilLabel: 'நெடில்தொடர்க் குற்றியலுகரம்',
      };
    }
    return {
      type: 'mutriyalugaram',
      isKurriyalugaram: false,
      isMutriyalugaram: true,
      tamilLabel: 'முற்றியலுகரம்',
    };
  }

  // 3+ letters: inspect penultimate Tamil letter
  if (prev.type === 'aytham') {
    return {
      type: 'aytha_thodar',
      isKurriyalugaram: true,
      isMutriyalugaram: false,
      tamilLabel: 'ஆய்தத்தொடர்க் குற்றியலுகரம்',
    };
  }
  if (prev.type === 'mey') {
    if (prev.consonantClass === 'vallinam') {
      return {
        type: 'van_thodar',
        isKurriyalugaram: true,
        isMutriyalugaram: false,
        tamilLabel: 'வன்தொடர்க் குற்றியலுகரம்',
      };
    }
    if (prev.consonantClass === 'mellinam') {
      return {
        type: 'men_thodar',
        isKurriyalugaram: true,
        isMutriyalugaram: false,
        tamilLabel: 'மென்தொடர்க் குற்றியலுகரம்',
      };
    }
    if (prev.consonantClass === 'idaiyinam') {
      return {
        type: 'idai_thodar',
        isKurriyalugaram: true,
        isMutriyalugaram: false,
        tamilLabel: 'இடைத்தொடர்க் குற்றியலுகரம்',
      };
    }
  }

  // Penultimate is uyir or uyirmey in a 3+ letter word => உயிர்த்தொடர்க் குற்றியலுகரம்
  return {
    type: 'uyir_thodar',
    isKurriyalugaram: true,
    isMutriyalugaram: false,
    tamilLabel: 'உயிர்த்தொடர்க் குற்றியலுகரம்',
  };
}

const OREZHUTHU_ORU_MOZHI_SET = new Set([
  'ஆ', 'ஈ', 'ஊ', 'ஏ', 'ஐ', 'ஓ',
  'கா', 'கூ', 'கை', 'கோ',
  'சா', 'சீ', 'சே', 'சோ',
  'தா', 'தீ', 'தூ', 'தே', 'தை',
  'நா', 'நீ', 'நூ', 'நே', 'நை', 'நோ',
  'பா', 'பூ', 'பே', 'பை', 'போ',
  'மா', 'மீ', 'மூ', 'மே', 'மை', 'மோ',
  'யா',
  'வா', 'வீ', 'வே', 'வை', 'வௌ',
  'நொ', 'து',
]);

/** Check if a word is a standard single-letter Tamil word (ஓரெழுத்து ஒருமொழி). */
export function isOrezhuthuOruMozhi(word: string): boolean {
  return OREZHUTHU_ORU_MOZHI_SET.has(getCleanTamilWord(word));
}

/**
 * Nominative nouns ending in 'ரை' that are NOT 2nd-case (ஐ) forms.
 * Without this guard, adding 'ரை' to the case-2 suffix list would misclassify
 * words such as சித்திரை, சாரை and குதிரை as objects.
 */
const CASE2_RAI_NOMINATIVE_EXCEPTIONS = new Set([
  'அரை', 'உரை', 'கரை', 'குதிரை', 'சாரை', 'சித்திரை',
  'தரை', 'திரை', 'நிரை', 'வரை',
]);

/** Suffix -> nominal ending used to recover the stem before an explicit 'ஐ'. */
const CASE2_AI_SUFFIX_STEMS: Array<[string, string]> = [
  ['ங்களை', 'ங்கள்'],
  ['த்தை', 'ம்'],
  ['ட்டை', 'டு'],
  ['களை', 'கள்'],
  ['ழை', 'ழ்'],
  ['றை', 'று'],
  ['ரை', 'ர்'],
  ['ளை', 'ள்'],
  ['ல்லை', 'ல்'],
  ['னை', 'ன்'],
  ['வை', 'வு'],
  ['தை', 'து'],
  ['யை', ''],
];

/** Recover the morphological stem of a 2nd-case word, e.g. மண்ணுயிரை -> மண்ணுயிர். */
export function getCase2AiStem(word: string): string {
  for (const [suffix, stemEnding] of CASE2_AI_SUFFIX_STEMS) {
    if (word.endsWith(suffix)) {
      return word.slice(0, -suffix.length) + stemEnding;
    }
  }
  return word;
}

// ============================================================================
// 3. POS Tagging & Morphological Types
// ============================================================================

export type TamilPosTag =
  | 'noun'
  | 'pronoun'
  | 'verb_finite'
  | 'verb_peyarecham'
  | 'verb_vinaiyecham'
  | 'verb_negative_peyarecham'
  | 'verb_viyangol'
  | 'verbal_noun'
  | 'participial_noun'
  | 'case_inflected'
  | 'demonstrative'
  | 'interrogative'
  | 'number'
  | 'adjective_kurippu'
  | 'particle'
  | 'adverb_uri'
  | 'onomatopoeia'
  | 'compound_hint'
  | 'punctuation'
  | 'number_digit'
  | 'foreign'
  | 'unknown';

export interface MorphAnalysis {
  index: number;
  original: string;
  cleaned: string;
  baseWord: string;
  hasAttachedSandhi: boolean;
  attachedSandhiChar?: string;
  pos: TamilPosTag;
  posLabelTamil: string;
  subType?: string;
  subTypeTamil?: string;
  caseNumber?: 2 | 3 | 4 | 5 | 6 | 7;
  caseMarker?: string;
  /** Morphological stem before an explicitly written case suffix (e.g. மண்ணுயிர் + ஐ). */
  caseStem?: string;
  ugaram?: UgaramClassification;
  isSubjectCandidate?: boolean;
  isVocativeCandidate?: boolean;
  isVerbLike: boolean;
  isNounLike: boolean;
  confidence: number;
  morphReason: string;
}

export const POS_LABELS_TAMIL: Record<TamilPosTag, string> = {
  noun: 'பெயர்ச்சொல்',
  pronoun: 'மூவிட / சுட்டுப் பெயர்',
  verb_finite: 'வினைமுற்று',
  verb_peyarecham: 'பெயரெச்சம்',
  verb_vinaiyecham: 'வினையெச்சம்',
  verb_negative_peyarecham: 'எதிர்மறைப் பெயரெச்சம்',
  verb_viyangol: 'வியங்கோள் வினைமுற்று',
  verbal_noun: 'தொழிற்பெயர்',
  participial_noun: 'வினையாலணையும் பெயர்',
  case_inflected: 'வேற்றுமைச் சொல்',
  demonstrative: 'சுட்டுச்சொல்',
  interrogative: 'வினாச்சொல்',
  number: 'எண்ணுப்பெயர்',
  adjective_kurippu: 'குறிப்புப் பெயரெச்சம்',
  particle: 'இடைச்சொல்',
  adverb_uri: 'உரிச்சொல்',
  onomatopoeia: 'இரட்டைக்கிளவி',
  compound_hint: 'தொகைச்சொல்',
  punctuation: 'நிறுத்தற்குறி',
  number_digit: 'எண்',
  foreign: 'பிறமொழிச் சொல்',
  unknown: 'பெயர் / பிற சொல்',
};

// ============================================================================
// 4. Lexical & Morphological Dictionaries
// ============================================================================

const DEMONSTRATIVE_RULES: Record<string, { subType: string; subTypeTamil: string; reason: string }> = {
  'அ': { subType: 'suttu_ezhuthu', subTypeTamil: 'சுட்டெழுத்து', reason: 'அகரச் சுட்டெழுத்து' },
  'இ': { subType: 'suttu_ezhuthu', subTypeTamil: 'சுட்டெழுத்து', reason: 'இகரச் சுட்டெழுத்து' },
  'உ': { subType: 'suttu_ezhuthu', subTypeTamil: 'சுட்டெழுத்து', reason: 'உகரச் சுட்டெழுத்து' },
  'அந்த': { subType: 'suttu_peyarecham', subTypeTamil: 'சுட்டுப் பெயரெச்சம்', reason: 'சுட்டுச்சொல் (அந்த)' },
  'இந்த': { subType: 'suttu_peyarecham', subTypeTamil: 'சுட்டுப் பெயரெச்சம்', reason: 'சுட்டுச்சொல் (இந்த)' },
  'உந்த': { subType: 'suttu_peyarecham', subTypeTamil: 'சுட்டுப் பெயரெச்சம்', reason: 'சுட்டுச்சொல் (உந்த)' },
  'அப்படி': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு வினையெச்சம்', reason: 'சுட்டு வினையெச்சம் (அப்படி)' },
  'இப்படி': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு வினையெச்சம்', reason: 'சுட்டு வினையெச்சம் (இப்படி)' },
  'அங்கு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (அங்கு)' },
  'இங்கு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (இங்கு)' },
  'ஆங்கு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (ஆங்கு)' },
  'ஈங்கு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (ஈங்கு)' },
  'ஆண்டு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (ஆண்டு)' },
  'ஈண்டு': { subType: 'suttu_vinaiyecham', subTypeTamil: 'சுட்டு இடப்பெயர்', reason: 'சுட்டு இடப்பெயர் (ஈண்டு)' },
  'அங்கே': { subType: 'suttu_idam_miga', subTypeTamil: 'ஏகார ஈற்றுச் சுட்டு', reason: 'ஏகார ஈற்றுச் சுட்டு (அங்கே)' },
  'இங்கே': { subType: 'suttu_idam_miga', subTypeTamil: 'ஏகார ஈற்றுச் சுட்டு', reason: 'ஏகார ஈற்றுச் சுட்டு (இங்கே)' },
  'அப்போது': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டுக் காலப்பெயர்', reason: 'சுட்டுக் காலப்பெயர் (அப்போது)' },
  'இப்போது': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டுக் காலப்பெயர்', reason: 'சுட்டுக் காலப்பெயர் (இப்போது)' },
  'அத்தனை': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு அளவுப்பெயர்', reason: 'சுட்டு அளவுப்பெயர் (அத்தனை)' },
  'இத்தனை': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு அளவுப்பெயர்', reason: 'சுட்டு அளவுப்பெயர் (இத்தனை)' },
  'அவ்வளவு': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு அளவுப்பெயர்', reason: 'சுட்டு அளவுப்பெயர் (அவ்வளவு)' },
  'இவ்வளவு': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு அளவுப்பெயர்', reason: 'சுட்டு அளவுப்பெயர் (இவ்வளவு)' },
  'அத்தகைய': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டுப் பெயரெச்சம் (மிகா)', reason: 'சுட்டுப் பண்பு (அத்தகைய)' },
  'இத்தகைய': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டுப் பெயரெச்சம் (மிகா)', reason: 'சுட்டுப் பண்பு (இத்தகைய)' },
  'அவ்வாறு': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு வினையெச்சம் (மிகா)', reason: 'சுட்டு வினையெச்சம் (அவ்வாறு)' },
  'இவ்வாறு': { subType: 'suttu_alavu', subTypeTamil: 'சுட்டு வினையெச்சம் (மிகா)', reason: 'சுட்டு வினையெச்சம் (இவ்வாறு)' },
  'அத்துணை': { subType: 'suttu_thunai', subTypeTamil: 'சுட்டு அளவு (மிகும்)', reason: 'சுட்டு அளவு (அத்துணை)' },
  'இத்துணை': { subType: 'suttu_thunai', subTypeTamil: 'சுட்டு அளவு (மிகும்)', reason: 'சுட்டு அளவு (இத்துணை)' },
};

const INTERROGATIVE_RULES: Record<string, { subType: string; subTypeTamil: string; reason: string }> = {
  'எ': { subType: 'vina_ezhuthu', subTypeTamil: 'வினா எழுத்து', reason: 'எகர வினா எழுத்து' },
  'யா': { subType: 'vina_ezhuthu_ya', subTypeTamil: 'வினா எழுத்து', reason: 'யகர வினா எழுத்து' },
  'எந்த': { subType: 'vina_peyarecham', subTypeTamil: 'வினாப் பெயரெச்சம்', reason: 'வினாச்சொல் (எந்த)' },
  'எப்படி': { subType: 'vina_kurippu', subTypeTamil: 'வினா வினையெச்சம்', reason: 'வினா வினையெச்சம் (எப்படி)' },
  'எங்கு': { subType: 'vina_kurippu', subTypeTamil: 'வினா இடப்பெயர்', reason: 'வினா இடப்பெயர் (எங்கு)' },
  'யாங்கு': { subType: 'vina_kurippu', subTypeTamil: 'வினா இடப்பெயர்', reason: 'வினா இடப்பெயர் (யாங்கு)' },
  'யாண்டு': { subType: 'vina_kurippu', subTypeTamil: 'வினா இடப்பெயர்', reason: 'வினா இடப்பெயர் (யாண்டு)' },
  'எங்கே': { subType: 'vina_idam_miga', subTypeTamil: 'ஏகார ஈற்று வினா', reason: 'ஏகார ஈற்று வினா (எங்கே)' },
  'எப்போது': { subType: 'vina_alavu', subTypeTamil: 'வினா காலப்பெயர்', reason: 'வினா காலப்பெயர் (எப்போது)' },
  'எத்தனை': { subType: 'vina_alavu', subTypeTamil: 'வினா அளவுப்பெயர்', reason: 'வினா அளவுப்பெயர் (எத்தனை)' },
  'எவ்வளவு': { subType: 'vina_alavu', subTypeTamil: 'வினா அளவுப்பெயர்', reason: 'வினா அளவுப்பெயர் (எவ்வளவு)' },
  'எத்தகைய': { subType: 'vina_alavu', subTypeTamil: 'வினாப் பண்பு (மிகா)', reason: 'வினாப் பண்பு (எத்தகைய)' },
  'எவ்வாறு': { subType: 'vina_alavu', subTypeTamil: 'வினா வினையெச்சம் (மிகா)', reason: 'வினா வினையெச்சம் (எவ்வாறு)' },
  'எத்துணை': { subType: 'vina_thunai', subTypeTamil: 'வினா அளவு (மிகும்)', reason: 'வினா அளவு (எத்துணை)' },
  'என்ன': { subType: 'vina_alavu', subTypeTamil: 'வினாச்சொல்', reason: 'வினாச்சொல் (என்ன)' },
  'ஏன்': { subType: 'vina_alavu', subTypeTamil: 'வினாச்சொல்', reason: 'வினாச்சொல் (ஏன்)' },
  'யார்': { subType: 'vina_alavu', subTypeTamil: 'வினாப் பெயர்', reason: 'உயர்திணை வினாப் பெயர் (யார்)' },
  'யாது': { subType: 'vina_alavu', subTypeTamil: 'வினாப் பெயர்', reason: 'அஃறிணை வினாப் பெயர் (யாது)' },
  'யாவை': { subType: 'vina_alavu', subTypeTamil: 'வினாப் பெயர்', reason: 'பன்மை வினாப் பெயர் (யாவை)' },
};

const PRONOUN_MAP: Record<string, { subType: string; subTypeTamil: string; isSubject: boolean }> = {
  'அது': { subType: 'suttu_peyar', subTypeTamil: 'சுட்டுப்பெயர் (ஒன்றன்பால்)', isSubject: true },
  'இது': { subType: 'suttu_peyar', subTypeTamil: 'சுட்டுப்பெயர் (ஒன்றன்பால்)', isSubject: true },
  'எது': { subType: 'suttu_peyar', subTypeTamil: 'வினாச்சுட்டுப் பெயர்', isSubject: true },
  'உது': { subType: 'suttu_peyar', subTypeTamil: 'சுட்டுப்பெயர்', isSubject: true },
  'அஃது': { subType: 'suttu_peyar', subTypeTamil: 'சுட்டுப்பெயர்', isSubject: true },
  'இஃது': { subType: 'suttu_peyar', subTypeTamil: 'சுட்டுப்பெயர்', isSubject: true },
  'அவை': { subType: 'suttu_peyar_plural', subTypeTamil: 'சுட்டுப்பெயர் (பலவின்பால்)', isSubject: true },
  'இவை': { subType: 'suttu_peyar_plural', subTypeTamil: 'சுட்டுப்பெயர் (பலவின்பால்)', isSubject: true },
  'எவை': { subType: 'suttu_peyar_plural', subTypeTamil: 'வினாச்சுட்டுப் பெயர் (பன்மை)', isSubject: true },
  'நான்': { subType: 'moovida_peyar', subTypeTamil: 'தன்மை ஒருமைப் பெயர்', isSubject: true },
  'நாம்': { subType: 'moovida_peyar', subTypeTamil: 'தன்மைப் பன்மைப் பெயர்', isSubject: true },
  'நாங்கள்': { subType: 'moovida_peyar', subTypeTamil: 'தன்மைப் பன்மைப் பெயர்', isSubject: true },
  'நீ': { subType: 'moovida_peyar', subTypeTamil: 'முன்னிலை ஒருமைப் பெயர்', isSubject: true },
  'நீர்': { subType: 'moovida_peyar', subTypeTamil: 'முன்னிலைப் பெயர்', isSubject: true },
  'நீங்கள்': { subType: 'moovida_peyar', subTypeTamil: 'முன்னிலைப் பன்மைப் பெயர்', isSubject: true },
  'அவன்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை ஆண்பால் பெயர்', isSubject: true },
  'அவள்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பெண்பால் பெயர்', isSubject: true },
  'அவர்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பலர்பால் பெயர்', isSubject: true },
  'அவர்கள்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பலர்பால் பெயர்', isSubject: true },
  'இவன்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை ஆண்பால் பெயர்', isSubject: true },
  'இவள்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பெண்பால் பெயர்', isSubject: true },
  'இவர்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பலர்பால் பெயர்', isSubject: true },
  'இவர்கள்': { subType: 'moovida_peyar', subTypeTamil: 'படர்க்கை பலர்பால் பெயர்', isSubject: true },
  'தான்': { subType: 'moovida_peyar', subTypeTamil: 'தற்சுட்டுப் பெயர்', isSubject: true },
  'தாம்': { subType: 'moovida_peyar', subTypeTamil: 'தற்சுட்டுப் பெயர்', isSubject: true },
  'தாங்கள்': { subType: 'moovida_peyar', subTypeTamil: 'தற்சுட்டுப் பெயர்', isSubject: true },
};

const NUMBER_WORDS: Record<string, { subType: string; subTypeTamil: string }> = {
  'ஒன்று': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஒன்று)' },
  'ஒரு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஒரு)' },
  'ஓர்': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஓர்)' },
  'ஒரே': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஒரே)' },
  'இரண்டு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (இரண்டு)' },
  'இரு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (இரு)' },
  'ஈர்': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஈர்)' },
  'மூன்று': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (மூன்று)' },
  'மு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (மு)' },
  'நான்கு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (நான்கு)' },
  'நா': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (நா)' },
  'நால்': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (நால்)' },
  'ஐந்து': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஐந்து)' },
  'ஐ': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஐ)' },
  'ஆறு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஆறு)' },
  'அறு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (அறு)' },
  'ஏழு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஏழு)' },
  'எழு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (எழு)' },
  'எட்டு': { subType: 'number_migum', subTypeTamil: 'எண்ணுப்பெயர் (எட்டு - வன்தொடர்)' },
  'எண்': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (எண்)' },
  'ஒன்பது': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஒன்பது)' },
  'பத்து': { subType: 'number_migum', subTypeTamil: 'எண்ணுப்பெயர் (பத்து - வன்தொடர்)' },
  'நூறு': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (நூறு)' },
  'ஆயிரம்': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (ஆயிரம்)' },
  'கோடி': { subType: 'number_migaathu', subTypeTamil: 'எண்ணுப்பெயர் (கோடி)' },
  'பல': { subType: 'number_migaathu', subTypeTamil: 'பன்மை எண்ணுப்பெயர் (பல)' },
  'சில': { subType: 'number_migaathu', subTypeTamil: 'பன்மை எண்ணுப்பெயர் (சில)' },
  'அரை': { subType: 'number_migum', subTypeTamil: 'பின்ன எண்ணுப்பெயர் (அரை)' },
  'பாதி': { subType: 'number_migum', subTypeTamil: 'பின்ன எண்ணுப்பெயர் (பாதி)' },
  'எல்லா': { subType: 'number_migum_magaram', subTypeTamil: 'மகரம் கெட்ட எண்ணுப்பெயர் (எல்லா)' },
};

const ADJECTIVE_KURIPPU_WORDS: Record<string, { subType: string; subTypeTamil: string }> = {
  // வல்லினம் மிகா குறிப்புப் பெயரெச்சங்கள்
  'நல்ல': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'கெட்ட': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'பெரிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'சிறிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'புதிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'பழைய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'அரிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'கரிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'இனிய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'இளைய': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'மூத்த': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'சிறந்த': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'உயர்ந்த': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'வெறும்': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'பிற': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம்' },
  'மற்ற': { subType: 'kurippu_peyarecham', subTypeTamil: 'குறிப்புப் பெயரெச்சம் (மற்ற)' },
  // வல்லினம் மிகும் முற்றியலுகர / பண்புச் சொற்கள்
  'புது': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'பொது': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'நடு': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'முழு': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'திரு': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'பசு': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'விழு': { subType: 'mutriyalugaram_special', subTypeTamil: 'முற்றியலுகரப் பண்புச்சொல்' },
  'தனி': { subType: 'panbu_migum', subTypeTamil: 'பண்புச் சொல் (தனி)' },
  'இனி': { subType: 'panbu_migum', subTypeTamil: 'இடை/பண்புச் சொல் (இனி)' },
  'மற்றை': { subType: 'panbu_migum', subTypeTamil: 'பண்புச் சொல் (மற்றை)' },
  'பழ': { subType: 'panbu_migum', subTypeTamil: 'பண்புச் சொல் (பழ)' },
  'கடைசி': { subType: 'panbu_migum', subTypeTamil: 'பண்புச் சொல் (கடைசி)' },
  'சின்ன': { subType: 'panbu_migum', subTypeTamil: 'பண்புச் சொல் (சின்ன)' },
};

const ADVERB_URI_WORDS: Record<string, { subType: string; subTypeTamil: string }> = {
  'சால': { subType: 'uri_migum', subTypeTamil: 'உரிச்சொல் (சால)' },
  'தவ': { subType: 'uri_migum', subTypeTamil: 'உரிச்சொல் (தவ)' },
  'நனி': { subType: 'uri_migaathu', subTypeTamil: 'உரிச்சொல் (நனி — மிகா)' },
  'கூர்': { subType: 'uri_migaathu', subTypeTamil: 'உரிச்சொல் (கூர்)' },
  'கழி': { subType: 'uri_migum', subTypeTamil: 'உரிச்சொல் (கழி)' },
  'மா': { subType: 'uri_migaathu', subTypeTamil: 'உரிச்சொல் (மா — மிகா)' },
  'கடி': { subType: 'uri_migaathu', subTypeTamil: 'உரிச்சொல் (கடி — மிகா)' },
  'மிக': { subType: 'uri_migum', subTypeTamil: 'உரிச்சொல் (மிக)' },
  'வெகு': { subType: 'uri_migaathu', subTypeTamil: 'உரிச்சொல் (வெகு)' },
  'நன்கு': { subType: 'uri_migaathu', subTypeTamil: 'குறிப்பு வினையெச்சம் (நன்கு)' },
};

const PARTICLE_WORDS: Record<string, { subType: string; subTypeTamil: string }> = {
  'உம்': { subType: 'idaichol_migaathu', subTypeTamil: 'எண்ணும்மை / உம் இடைச்சொல்' },
  'என': { subType: 'idaichol_migum', subTypeTamil: 'என இடைச்சொல்' },
  'என்று': { subType: 'idaichol_migaathu', subTypeTamil: 'என்று இடைச்சொல்' },
  'ஆக': { subType: 'idaichol_migum', subTypeTamil: 'ஆக இடைச்சொல்' },
  'போல': { subType: 'idaichol_migum', subTypeTamil: 'உவம உருபு (போல)' },
  'போன்ற': { subType: 'uvamai_migaathu', subTypeTamil: 'உவம உருபு (போன்ற)' },
  'போன்று': { subType: 'uvamai_migaathu', subTypeTamil: 'உவம உருபு (போன்று)' },
  'விட': { subType: 'idaichol_migaathu', subTypeTamil: 'ஒப்புமை இடைச்சொல் (விட)' },
  'காட்டிலும்': { subType: 'idaichol_migaathu', subTypeTamil: 'ஒப்புமை இடைச்சொல் (காட்டிலும்)' },
  'மட்டும்': { subType: 'idaichol_migaathu', subTypeTamil: 'வரையறை இடைச்சொல் (மட்டும்)' },
  'கூட': { subType: 'idaichol_migaathu', subTypeTamil: 'இடைச்சொல் (கூட)' },
  'தான்': { subType: 'idaichol_migaathu', subTypeTamil: 'தேற்ற இடைச்சொல் (தான்)' },
  'தானே': { subType: 'idaichol_migaathu', subTypeTamil: 'தேற்ற இடைச்சொல் (தானே)' },
  'பற்றி': { subType: 'idaichol_migum', subTypeTamil: 'சொல்லுருபு (பற்றி)' },
  'குறித்து': { subType: 'idaichol_migum', subTypeTamil: 'சொல்லுருபு (குறித்து)' },
  'தவிர': { subType: 'idaichol_migaathu', subTypeTamil: 'சொல்லுருபு (தவிர)' },
  'இன்றி': { subType: 'idaichol_migum', subTypeTamil: 'எதிர்மறை இடைச்சொல் (இன்றி)' },
  'அன்றி': { subType: 'idaichol_migum', subTypeTamil: 'எதிர்மறை இடைச்சொல் (அன்றி)' },
  'பொருட்டு': { subType: 'idaichol_migum', subTypeTamil: 'நான்காம் வேற்றுமைச் சொல்லுருபு (பொருட்டு)' },
  'முன்னர்': { subType: 'idaichol_migum', subTypeTamil: 'இட/கால இடைச்சொல் (முன்னர்)' },
  'பின்னர்': { subType: 'idaichol_migum', subTypeTamil: 'இட/கால இடைச்சொல் (பின்னர்)' },
  'வரை': { subType: 'idaichol_migaathu', subTypeTamil: 'எல்லை இடைச்சொல் (வரை)' },
  'நேற்று': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (நேற்று)' },
  'இன்று': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (இன்று)' },
  'அன்று': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (அன்று)' },
  'இப்போது': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (இப்போது)' },
  'அப்போது': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (அப்போது)' },
  'எப்போது': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (எப்போது)' },
  'முன்பு': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (முன்பு)' },
  'பின்பு': { subType: 'idaichol_migaathu', subTypeTamil: 'கால இடைச்சொல் (பின்பு)' },
  'முதல்': { subType: 'idaichol_migaathu', subTypeTamil: 'எல்லை இடைச்சொல் (முதல்)' },
};

const EIRUKETTA_NEGATIVE_PEYARECHAM = new Set([
  'ஓடா', 'பாடா', 'செய்யா', 'செல்லா', 'காணா', 'தகா', 'அறியா', 'வேண்டா',
  'பொய்யா', 'அழியா', 'குறையா', 'மாறா', 'தீரா', 'வாரா', 'தோன்றா', 'உண்ணா',
  'உறங்கா', 'நில்லா', 'பொறுக்கா', 'முடியா', 'நடவா', 'படியா', 'எழுதா', 'பேசா',
  'சொல்லா', 'கேளா', 'பரா', 'இல்லா', 'வரா', 'போகா', 'அஞ்சா', 'தளரா',
  'வாடா', 'தேயா', 'கெடா', 'படா', 'விடா', 'சுடா', 'தொடரா', 'நிறையா',
  'புகழா', 'மறவா', 'அடங்கா', 'ஒழியா', 'குன்றா', 'கல்லா', 'ஈயா', 'ஓயா', 'ஆறா',
]);

const VIYANGOL_WORDS = new Set([
  'வாழ்க', 'வெல்க', 'ஒழிக', 'வருக', 'செல்க', 'வாழிய', 'வாழியர்',
  'பல்லாண்டு', 'போற்ற', 'காக்க', 'வளர்க', 'சிறக்க', 'திகழ்க', 'ஓங்குக',
]);

// Known homographs that can be either Noun or Verb Imperative/Root depending on context
const HOMOGRAPH_NOUN_OR_VERB: Record<
  string,
  { nounMeaning: string; verbMeaning: string; defaultPos: 'noun' | 'verb_finite' }
> = {
  'படி': { nounMeaning: 'படிக்கட்டு / அளவு', verbMeaning: 'படி (ஏவல் வினை)', defaultPos: 'noun' },
  'அடி': { nounMeaning: 'பாதம் / நீள அளவு', verbMeaning: 'அடி (ஏவல் வினை)', defaultPos: 'noun' },
  'பார்': { nounMeaning: 'உலகம்', verbMeaning: 'பார் (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'சொல்': { nounMeaning: 'வார்த்தை', verbMeaning: 'சொல் (ஏவல் வினை)', defaultPos: 'noun' },
  'கொடு': { nounMeaning: 'கொடுமை (பண்பு)', verbMeaning: 'கொடு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'ஓடு': { nounMeaning: 'கூரை ஓடு / ஆமை ஓடு', verbMeaning: 'ஓடு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'நட': { nounMeaning: 'நடனம்', verbMeaning: 'நட (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'காட்டு': { nounMeaning: 'காடு (வேற்றுமை வடிவம்)', verbMeaning: 'காட்டு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'கல்': { nounMeaning: 'பாறைக் கல்', verbMeaning: 'கல் (ஏவல் வினை - கற்றுக்கொள்)', defaultPos: 'noun' },
  'குடி': { nounMeaning: 'மக்கள் / குடிமகன்', verbMeaning: 'குடி (ஏவல் வினை)', defaultPos: 'noun' },
  'எண்': { nounMeaning: 'இலக்கம் / எட்டு', verbMeaning: 'எண் (ஏவல் வினை - நினை)', defaultPos: 'noun' },
  'நிலை': { nounMeaning: 'சூழல் / தன்மை', verbMeaning: 'நிலை (ஏவல் வினை)', defaultPos: 'noun' },
  'விடு': { nounMeaning: 'விடுமுறை', verbMeaning: 'விடு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'பெறு': { nounMeaning: 'பேறு', verbMeaning: 'பெறு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'தொடு': { nounMeaning: 'தொடுகை', verbMeaning: 'தொடு (ஏவல் வினை)', defaultPos: 'verb_finite' },
  'படு': { nounMeaning: 'படுக்கை', verbMeaning: 'படு (ஏவல் வினை)', defaultPos: 'verb_finite' },
};

// Known வினைத்தொகை first stems when followed by a noun
const VINAI_THOGAI_STEMS = new Set([
  'சுடு', 'ஊறு', 'குடி', 'வளர்', 'தேய்', 'உரை', 'தொடு', 'கொல்',
  'காய்', 'அலை', 'பாய்', 'ஆடு', 'பாடு', 'எழு', 'வீசு', 'ஓடு', 'அடு',
  'சுற்று', 'விரி', 'பொங்கு', 'தளர்', 'மலர்', 'விடு', 'படு',
]);

// Known உம்மைத்தொகை pairs (word1 -> set of word2)
const UMMAI_THOGAI_PAIRS: Record<string, Set<string>> = {
  'இரவு': new Set(['பகல்']),
  'பகல்': new Set(['இரவு']),
  'தாய்': new Set(['தந்தை']),
  'தந்தை': new Set(['தாய்']),
  'காய்': new Set(['கனி']),
  'அண்ணன்': new Set(['தம்பி']),
  'அக்கா': new Set(['தங்கை']),
  'மேடு': new Set(['பள்ளம்']),
  'இன்ப': new Set(['துன்பம்']),
  'நன்மை': new Set(['தீமை']),
  'உயர்வு': new Set(['தாழ்வு']),
  'செடி': new Set(['கொடி']),
  'ஆடு': new Set(['மாடு']),
  'காடு': new Set(['மலை']),
  'கல்வி': new Set(['கேள்வி']),
  'பசி': new Set(['பட்டினி']),
  'உற்றார்': new Set(['உறவினர்']),
  'வெற்றி': new Set(['தோல்வி']),
  'சொல்': new Set(['பொருள்']),
  'அகம்': new Set(['புறம்']),
};

// Known Direction Nouns (திசைப்பெயர்கள்) - take vallinam when followed by another noun
const DIRECTION_NOUNS = new Set(['கிழக்கு', 'மேற்கு', 'வடக்கு', 'தெற்கு']);

// Known Irattai Kilavi (இரட்டைக்கிளவி)
const IRATTAI_KILAVI_SET = new Set([
  'சலசல', 'படபட', 'மளமள', 'கடகட', 'கலகல', 'பளபள', 'தகதக', 'குடுகுடு',
  'கிடுகிடு', 'சொடசொட', 'தளதள', 'நறநற', 'சடசட', 'தடதட', 'மடமட', 'விறுவிறு',
  'கிறுகிறு', 'படபடவென', 'சலசலவென', 'கலகலவென',
]);

// ============================================================================
// 5. Single-Word Morphological Classifier
// ============================================================================

function isOnomatopoeia(word: string): boolean {
  if (IRATTAI_KILAVI_SET.has(word)) return true;
  const letters = segmentTamilLetters(word);
  if (letters.length === 4) {
    return letters[0] === letters[2] && letters[1] === letters[3];
  }
  return false;
}

function makeBaseResult(
  index: number,
  original: string,
  cleaned: string,
  baseWord: string,
  hasAttachedSandhi: boolean,
  attachedSandhiChar: string | undefined,
  pos: TamilPosTag,
  morphReason: string,
  extras: Partial<MorphAnalysis> = {}
): MorphAnalysis {
  const isVerbLike =
    pos === 'verb_finite' ||
    pos === 'verb_peyarecham' ||
    pos === 'verb_vinaiyecham' ||
    pos === 'verb_negative_peyarecham' ||
    pos === 'verb_viyangol';

  const isNounLike =
    pos === 'noun' ||
    pos === 'pronoun' ||
    pos === 'verbal_noun' ||
    pos === 'participial_noun' ||
    pos === 'case_inflected' ||
    pos === 'number';

  return {
    index,
    original,
    cleaned,
    baseWord,
    hasAttachedSandhi,
    attachedSandhiChar,
    pos,
    posLabelTamil: POS_LABELS_TAMIL[pos],
    isVerbLike,
    isNounLike,
    confidence: 0.85,
    morphReason,
    ...extras,
  };
}

/**
 * Classify a single Tamil word morphologically (without neighbor context).
 * Strips any attached trailing sandhi consonant if `nextWord` is provided and matches.
 */
export function analyzeWordMorphology(
  original: string,
  index = 0,
  nextCleanWord?: string
): MorphAnalysis {
  const trimmed = original.trim();
  const cleaned = getCleanTamilWord(trimmed);

  // Non-Tamil tokens
  if (!cleaned) {
    if (/^[0-9.,]+$/.test(trimmed)) {
      return makeBaseResult(index, original, '', '', false, undefined, 'number_digit', 'எண் குறியீடு', {
        confidence: 1,
      });
    }
    if (/^[.,?!;:""''“’‘()\[\]{}=+\-*%#@$&~\/]+$/.test(trimmed)) {
      return makeBaseResult(index, original, '', '', false, undefined, 'punctuation', 'நிறுத்தற்குறி', {
        confidence: 1,
      });
    }
    return makeBaseResult(index, original, '', '', false, undefined, 'foreign', 'பிறமொழி / குறியீடு', {
      confidence: 0.9,
    });
  }

  // Detect attached trailing sandhi consonant (க், ச், த், ப்) matching nextWord's initial consonant
  let baseWord = cleaned;
  let hasAttachedSandhi = false;
  let attachedSandhiChar: string | undefined;

  if (cleaned.length > 2 && cleaned.endsWith(PULLI)) {
    const penult = cleaned[cleaned.length - 2];
    if (VALLINAM_SANDHI_SET.has(penult)) {
      const nextInit = nextCleanWord ? getInitialSandhiConsonant(nextCleanWord) : null;
      if (nextInit === penult || (nextCleanWord && cleaned.length > 3)) {
        baseWord = cleaned.slice(0, -2);
        hasAttachedSandhi = true;
        attachedSandhiChar = penult + PULLI;
      }
    }
  }

  const ugaram = classifyUgaramEnding(baseWord);

  // 1. Exact lexical lookups (Demonstrative, Interrogative, Pronoun, Number, Adjective, Adverb, Particle)
  if (DEMONSTRATIVE_RULES[baseWord]) {
    const info = DEMONSTRATIVE_RULES[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'demonstrative', info.reason, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.98,
    });
  }

  if (INTERROGATIVE_RULES[baseWord]) {
    const info = INTERROGATIVE_RULES[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'interrogative', info.reason, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.98,
    });
  }

  if (PRONOUN_MAP[baseWord]) {
    const info = PRONOUN_MAP[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'pronoun', `${info.subTypeTamil} (${baseWord})`, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      isSubjectCandidate: info.isSubject,
      ugaram,
      confidence: 0.98,
    });
  }

  if (NUMBER_WORDS[baseWord]) {
    const info = NUMBER_WORDS[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'number', info.subTypeTamil, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.95,
    });
  }

  if (ADJECTIVE_KURIPPU_WORDS[baseWord]) {
    const info = ADJECTIVE_KURIPPU_WORDS[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'adjective_kurippu', `${info.subTypeTamil} (${baseWord})`, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.96,
    });
  }

  if (ADVERB_URI_WORDS[baseWord]) {
    const info = ADVERB_URI_WORDS[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'adverb_uri', info.subTypeTamil, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.96,
    });
  }

  if (PARTICLE_WORDS[baseWord]) {
    const info = PARTICLE_WORDS[baseWord];
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'particle', info.subTypeTamil, {
      subType: info.subType,
      subTypeTamil: info.subTypeTamil,
      ugaram,
      confidence: 0.96,
    });
  }

  if (VIYANGOL_WORDS.has(baseWord) || (baseWord.length > 3 && /(?:க|இய|இயர்)$/.test(baseWord) && /^(?:வாழ்|வெல்|ஒழி|வரு|செல்|வளர்|சிற|திகழ்|ஓங்கு)/.test(baseWord))) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_viyangol', `வியங்கோள் வினைமுற்று (${baseWord})`, {
      subType: 'viyangol',
      subTypeTamil: 'வியங்கோள் வினைமுற்று',
      ugaram,
      confidence: 0.95,
    });
  }

  if (isOnomatopoeia(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'onomatopoeia', `இரட்டைக்கிளவி (${baseWord})`, {
      subType: 'irattai_kilavi',
      subTypeTamil: 'இரட்டைக்கிளவி',
      ugaram,
      confidence: 0.95,
    });
  }

  // 2. ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் (explicit set + safe pattern)
  if (EIRUKETTA_NEGATIVE_PEYARECHAM.has(baseWord)) {
    return makeBaseResult(
      index,
      original,
      cleaned,
      baseWord,
      hasAttachedSandhi,
      attachedSandhiChar,
      'verb_negative_peyarecham',
      `ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் (${baseWord})`,
      {
        subType: 'eeruketta_ethirmarai',
        subTypeTamil: 'ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம்',
        ugaram,
        confidence: 0.95,
      }
    );
  }

  // Full எதிர்மறைப் பெயரெச்சம் (-ஆத, -அற்ற)
  if (
    baseWord.length > 3 &&
    (/(?:ஆத|ாத|ல்லாத|ற்ற|தகாத)$/.test(baseWord))
  ) {
    return makeBaseResult(
      index,
      original,
      cleaned,
      baseWord,
      hasAttachedSandhi,
      attachedSandhiChar,
      'verb_negative_peyarecham',
      `எதிர்மறைப் பெயரெச்சம் (${baseWord})`,
      {
        subType: 'full',
        subTypeTamil: 'எதிர்மறைப் பெயரெச்சம்',
        ugaram,
        confidence: 0.9,
      }
    );
  }

  // 3. Case-inflected nouns & pronouns (வேற்றுமை உருபுகள்: 2, 3, 4, 5, 6, 7)
  // Check 4th case: க்கு / ற்கு / உக்கு / க்காக / க்குரிய
  if (
    baseWord.length > 3 &&
    (/(?:க்காக)$/.test(baseWord))
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'நான்காம் வேற்றுமை (க்காக)', {
      subType: 'case_4_kaaga',
      subTypeTamil: 'நான்காம் வேற்றுமை (க்காக)',
      caseNumber: 4,
      caseMarker: 'க்காக',
      ugaram,
      confidence: 0.92,
    });
  }

  if (
    baseWord.length > 3 &&
    !DIRECTION_NOUNS.has(baseWord) &&
    !/^(?:பாக்கு|நாக்கு|மூக்கு|வாக்கு|போக்கு|நோக்கு|தூக்கு|கணக்கு|விளக்கு|வழக்கு|பழக்கு|ஒழுக்கு|அழுக்கு|சுருக்கு|பெருக்கு|முருக்கு|பதக்கு)$/.test(
      baseWord
    ) &&
    (/(?:க்கு|ற்கு|அற்கு|இதற்கு|எதற்கு|எனக்கு|உனக்கு|நமக்கு|எமக்கு|தனக்கு|தமக்கு|உங்களுக்கு|எங்களுக்கு|அவர்களுக்கு|அவற்றிற்கு|இவற்றிற்கு)$/.test(baseWord) ||
      /(?:[க-ன]ுக்கு|[க-ன]ிற்கு)$/.test(baseWord))
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'நான்காம் வேற்றுமை உருபு (கு)', {
      subType: 'case_4_ku',
      subTypeTamil: 'நான்காம் வேற்றுமை உருபு (கு)',
      caseNumber: 4,
      caseMarker: 'கு',
      ugaram,
      confidence: 0.92,
    });
  }

  // Check 5th case: இலிருந்து / இடமிருந்து / இனின்று
  if (baseWord.length > 5 && /(?:லிருந்து|டமிருந்து|னின்று)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'ஐந்தாம் வேற்றுமை உருபு (இலிருந்து)', {
      subType: 'case_5_irunthu',
      subTypeTamil: 'ஐந்தாம் வேற்றுமை உருபு',
      caseNumber: 5,
      caseMarker: 'இலிருந்து',
      ugaram,
      confidence: 0.93,
    });
  }

  // Check 6th case: உடைய / அது (pronoun) / இன்
  if (baseWord.length > 4 && /(?:உடைய|ுடைய)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'ஆறாம் வேற்றுமை உருபு (உடைய)', {
      subType: 'case_6_udaiya',
      subTypeTamil: 'ஆறாம் வேற்றுமை உருபு',
      caseNumber: 6,
      caseMarker: 'உடைய',
      ugaram,
      confidence: 0.94,
    });
  }
  if (/^(?:எனது|நமது|எமது|உனது|நினது|உமது|உங்களது|எங்களது|தனது|தமது|அவரது|இவரது|அவனது|அவளது)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'ஆறாம் வேற்றுமை உருபு (அது)', {
      subType: 'case_6_athu',
      subTypeTamil: 'ஆறாம் வேற்றுமை உருபு',
      caseNumber: 6,
      caseMarker: 'அது',
      ugaram,
      confidence: 0.95,
    });
  }

  // Check 3rd case: ஓடு / உடன் / ஆல்
  if (baseWord.length > 4 && /(?:உடன்|ுடன்|ோடு|யோடு|னோடு|த்தோடு|ட்டோடு)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'மூன்றாம் வேற்றுமை உருபு (ஓடு / உடன்)', {
      subType: 'case_3_odu_udan',
      subTypeTamil: 'மூன்றாம் வேற்றுமை உருபு',
      caseNumber: 3,
      caseMarker: baseWord.endsWith('டன்') ? 'உடன்' : 'ஓடு',
      ugaram,
      confidence: 0.91,
    });
  }
  if (baseWord.length > 4 && /(?:த்தால்|ட்டால்|னால்|யால்|வால்|லால்|ளால|றால்|ஆல்)$/.test(baseWord) && !/(?:த்தால்|ட்டால்|னால்|ஆல்)$/.test(baseWord) === false) {
    // Distinguish 3rd case ஆல் (கண்ணால், கையால், மரத்தால்) vs conditional வினையெச்சம் (வந்தால், செய்தால், படித்தால்)
    if (/(?:த்ததால்|ட்டதால்|ந்ததால்|ன்றதால்)$/.test(baseWord) || /(?:கையால்|கண்ணால்|வாயால்|காலால்|மரத்தால்|பேனாவால்|அன்பால்|அறிவால்|தமிழால்)$/.test(baseWord)) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'மூன்றாம் வேற்றுமை உருபு (ஆல்)', {
        subType: 'case_3_aal',
        subTypeTamil: 'மூன்றாம் வேற்றுமை உருபு',
        caseNumber: 3,
        caseMarker: 'ஆல்',
        ugaram,
        confidence: 0.88,
      });
    }
  }

  // Check 7th case: இல் / இடம் / கண் / கீழ் / மேல்
  if (baseWord.length > 3 && /(?:இடம்|ிடம்|த்தில்|ட்டில்|க்களில்|களில்|ங்கள்|ில்)$/.test(baseWord)) {
    if (/(?:இடம்|ிடம்)$/.test(baseWord)) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'ஏழாம் வேற்றுமை உருபு (இடம்)', {
        subType: 'case_7_idam',
        subTypeTamil: 'ஏழாம் வேற்றுமை உருபு',
        caseNumber: 7,
        caseMarker: 'இடம்',
        ugaram,
        confidence: 0.91,
      });
    }
    if (/(?:த்தில்|ட்டில்|களில்|ில்)$/.test(baseWord)) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'ஏழாம் வேற்றுமை உருபு (இல்)', {
        subType: 'case_7_il',
        subTypeTamil: 'ஏழாம் வேற்றுமை உருபு',
        caseNumber: 7,
        caseMarker: 'இல்',
        ugaram,
        confidence: 0.9,
      });
    }
  }

  // Check 2nd case: ஐ (மண்ணுயிர் + ஐ = மண்ணுயிரை போன்ற ரை-ஈறுகளும் அடங்கும்)
  const isBareNominativeAiWord =
    baseWord === 'களை' ||
    /(?:கலை|மலை|தலை|வலை|சிலை|நிலை|விலை|காலை|மாலை|வேலை|சாலை|தோலை|இலை|நெலை|குலை|புலை|எல்லை|முல்லை|தொல்லை|கொல்லை|உரை|துறை|முறை|குறை|நிறை|அறை|சிறை|பிறை|மறை|உறை|கறை|இறை|பறவை|சுவை|தேவை|சேவை|தடவை|பாவை|பார்வை|கோவை|கதை|படை|கடை|நடை|குடை|தடை|விடை|கூடை|மேடை|வாடை|ஓடை|ஆடை|மழை|பிழை|விதை|சபை|வகை|தொகை|நகை|பகை|முகை|வளை|துளை|பிளை|பூனை|யானை|ஆனை|குதிரை|தவளை|முதலை|ஆமை|கழுதை|சிறுத்தை|நாளை|இல்லை|பிள்ளை|வெள்ளை|அன்னை|தந்தை|தங்கை|மங்கை|நங்கை|பச்சை|கட்டை|முட்டை|சட்டை|பட்டை|வட்டை|தட்டை|குட்டை|பெட்டை)$/.test(baseWord) ||
    /(?:வில்லை)$/.test(baseWord) ||
    (baseWord.endsWith('ரை') && CASE2_RAI_NOMINATIVE_EXCEPTIONS.has(baseWord));
  if (
    /^(?:என்னை|நம்மை|எம்மை|உன்னை|நின்னை|உம்மை|உங்களை|எங்களை|தன்னை|தம்மை|தங்களை|அவளை|அவனை|அவரை|இவளை|இவனை|இவரை|அதனை|இதனை|எதனை|அவற்றை|இவற்றை|எவற்றை|அதை|இதை|எதை|என்பதை|தமிழை)$/.test(
      baseWord
    ) ||
    (baseWord.length > 3 &&
      /(?:த்தை|ட்டை|களை|ங்களை|ல்லை|லை|னை|வை|தை|யை|ழை|ளை|றை|ரை)$/.test(baseWord) &&
      !isBareNominativeAiWord)
  ) {
    const caseStem = getCase2AiStem(baseWord);
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'case_inflected', 'இரண்டாம் வேற்றுமை உருபு (ஐ)', {
      subType: 'case_2_ai',
      subTypeTamil: 'இரண்டாம் வேற்றுமை உருபு (ஐ)',
      caseNumber: 2,
      caseMarker: 'ஐ',
      caseStem,
      ugaram,
      confidence: 0.9,
      morphReason: `இரண்டாம் வேற்றுமை உருபு 'ஐ' வெளிப்படையாக உள்ளது (${caseStem} + ஐ = ${baseWord})`,
    });
  }

  // 4. Participial Nouns (வினையாலணையும் பெயர்): -பவன், -பவள், -பவர், -பவர்கள், -வோர், -தவர், -தவன், -தது, -வது
  if (
    baseWord.length > 4 &&
    /(?:பவன்|பவள்|பவர்|பவர்கள்|வோர்|தவர்|தவன்|தவள்|தவர்கள்|கிறவர்|கின்றவர்|ந்தவர்|ண்டவர்|ற்றவர்|ட்டவர்)$/.test(baseWord)
  ) {
    return makeBaseResult(
      index,
      original,
      cleaned,
      baseWord,
      hasAttachedSandhi,
      attachedSandhiChar,
      'participial_noun',
      `வினையாலணையும் பெயர் (${baseWord})`,
      {
        subType: 'vinaiyalanaiyum_peyar',
        subTypeTamil: 'வினையாலணையும் பெயர்',
        isSubjectCandidate: true,
        ugaram,
        confidence: 0.9,
      }
    );
  }

  // 5. Verbal Nouns (தொழிற்பெயர்): -தல், -த்தல், -அல், -ப்பு, -மை
  if (baseWord.length > 4 && /(?:த்தல்|தல்|டுதல்|றுதல்)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verbal_noun', `தொழிற்பெயர் (${baseWord})`, {
      subType: 'thozhil_peyar_thal',
      subTypeTamil: 'தொழிற்பெயர் (-தல்)',
      isSubjectCandidate: true,
      ugaram,
      confidence: 0.91,
    });
  }

  // 6. Finite Verbs (வினைமுற்று): PNG markers (-ஆன், -ஆள், -ஆர், -ஆர்கள், -அனர், -ஏன், -ஓம், -ஆய், -ஈர்கள், -கிறேன், -கிறான், -கின்றது, -அது, -அன, -உம், இல்லை, உண்டு, வேண்டும், கூடாது)
  if (
    /^(?:இல்லை|உண்டு|வேண்டும்|வேண்டாம்|கூடாது|முடியும்|முடியாது|தெரியும்|தெரியாது|கிடையாது|போதும்|ஆகும்|ஆகாது)$/.test(baseWord) ||
    (baseWord.length > 3 &&
      /(?:வில்லை|மாட்டேன்|மாட்டோம்|மாட்டாய்|மாட்டான்|மாட்டாள்|மாட்டார்|மாட்டார்கள்|மாட்டாது|கிறேன்|கின்றேன்|கிறாய்|கிறான்|கிறாள்|கிறார்|கிறார்கள்|கின்றது|கின்றன|கின்றார்|கின்றனர்|த்தேன்|ந்தேன்|ண்டேன்|ற்றேன்|ட்டேன்|னேன்|த்தோம்|ந்தோம்|ண்டோம்|னோம்|த்தாய்|ந்தாய்|த்தான்|ந்தான்|ண்டான்|ற்றான்|ட்டான்|னான்|த்தாள்|ந்தாள்|ண்டாள்|ற்றாள்|ட்டாள்|னாள்|த்தார்|ந்தார்|ண்டார்|ற்றார்|ட்டார்|னார்|த்தார்கள்|ந்தார்கள்|ண்டார்கள்|ற்றார்கள்|ட்டார்கள்|னார்கள்|த்தனர்|ந்தனர்|ண்டனர்|ற்றனர்|ட்டனர்|த்தது|ந்தது|ண்டது|ற்றது|ட்டது|ய்தது|னது|த்தன|ந்தன|ண்டன|ற்றன|ட்டன|ப்பேன்|ப்போம்|ப்பான்|ப்பாள்|ப்பார்|ப்பார்கள்|வான்|வாள்|வார்|வார்கள்|வோம்|வேன்|பேன்|போம்|பான்|பாள்|பார்|பார்கள்|விட்டான்|விட்டாள்|விட்டார்|விட்டது|விட்டனர்|பட்டது|பட்டான்|பட்டார்)$/.test(
        baseWord
      ))
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_finite', `வினைமுற்று (${baseWord})`, {
      subType: 'vinai_mutru',
      subTypeTamil: 'வினைமுற்று',
      ugaram,
      confidence: 0.93,
    });
  }

  // 7. வினையெச்சம் (Adverbial Participle)
  // 7a. Negative vinaiyecham (-ஆமல், -ஆது)
  if (baseWord.length > 4 && /(?:ாமல்|ாமலே)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', `எதிர்மறை வினையெச்சம் (-ஆமல்)`, {
      subType: 'ethirmarai_aamal',
      subTypeTamil: 'எதிர்மறை வினையெச்சம் (-ஆமல்)',
      ugaram,
      confidence: 0.92,
    });
  }
  if (baseWord.length > 4 && /(?:ஆது|யாது|க்காது|டாது|தாது|பாதது|றாது|லாது|ராது|ணாது|னாது)$/.test(baseWord) && !baseWord.endsWith('கூடாது') && !baseWord.endsWith('முடியாது') && !baseWord.endsWith('தெரியாது') && !baseWord.endsWith('கிடையாது')) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', `எதிர்மறை வினையெச்சம் (-ஆது)`, {
      subType: 'ethirmarai_aathu',
      subTypeTamil: 'எதிர்மறை வினையெச்சம் (-ஆது)',
      ugaram,
      confidence: 0.85,
    });
  }

  // 7b. யகர ஈற்று வினையெச்சம் (போய், ஆய்)
  if (/^(?:போய்|ஆய்)$/.test(baseWord)) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', `யகர ஈற்று வினையெச்சம் (${baseWord})`, {
      subType: 'yakara_eetru',
      subTypeTamil: 'யகர ஈற்று வினையெச்சம்',
      ugaram,
      confidence: 0.95,
    });
  }

  // 7c. குற்றியலுகர வினையெச்சம் (வன்தொடர் vs மென்தொடர் vs இடைத்தொடர்)
  if (ugaram.isKurriyalugaram) {
    if (
      ugaram.type === 'van_thodar' &&
      baseWord.length > 3 &&
      /(?:த்து|ட்டு|ற்று|பட்டு|விட்டு|போட்டு|கொண்டு|இட்டு)$/.test(baseWord) &&
      !/^(?:பாட்டு|காற்று|கூற்று|ஊற்று|கருத்து|எழுத்து|எட்டு|பத்து|கட்டு|நெட்டு|சொட்டு|முத்து|சத்து|வித்து|பொருட்டு|நாட்டு|வீட்டு|காட்டு|மாட்டு|ஆட்டு|கோட்டு|தோட்டு)$/.test(baseWord)
    ) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', 'வன்தொடர்க் குற்றியலுகர வினையெச்சம்', {
        subType: 'van_thodar',
        subTypeTamil: 'வன்தொடர்க் குற்றியலுகர வினையெச்சம்',
        ugaram,
        confidence: 0.88,
      });
    }
    if (
      ugaram.type === 'men_thodar' &&
      baseWord.length > 3 &&
      /(?:ந்து|ன்று|ண்டு)$/.test(baseWord) &&
      !/^(?:மருந்து|பந்து|கன்று|நண்டு|வண்டு|குரங்கு|சங்கு|பஞ்சு|தண்டு|பண்டு|ஆண்டு|பூண்டு)$/.test(baseWord)
    ) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', 'மென்தொடர்க் குற்றியலுகர வினையெச்சம்', {
        subType: 'men_thodar',
        subTypeTamil: 'மென்தொடர்க் குற்றியலுகர வினையெச்சம்',
        ugaram,
        confidence: 0.88,
      });
    }
    if (ugaram.type === 'idai_thodar' && /^(?:செய்து|எய்து|கொய்து|பெய்து|நெய்து)$/.test(baseWord)) {
      return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', 'இடைத்தொடர்க் குற்றியலுகர வினையெச்சம்', {
        subType: 'idai_thodar',
        subTypeTamil: 'இடைத்தொடர்க் குற்றியலுகர வினையெச்சம்',
        ugaram,
        confidence: 0.92,
      });
    }
  }

  // 7d. அகர ஈற்று வினையெச்சம் (செய்ய, போக, வர, காண, படிக்க, எழுத, இருக்க, கொள்ள, பட, -ஆக குறிப்பு வினையெச்சம்)
  if (
    baseWord.length > 2 &&
    (/(?:க்க|ங்க|ல்ல|ள்ள|ய்ய|ப்ப|பட|வர|தர|போக|ஆக|கொள்ள|விட|தொடங்க|இறங்க|எழுத|படிக்க|சொல்ல|நடக்க|இருக்க|பார்க்க|கேட்க|வாங்க|காண|உண்ண|அறிய|உணர|பெற|தொழ|பேச|ஓட|ஆட|பாட|தேட|கூற|மாற|ஏற|செல்ல|நிற்க|கற்க|விற்க|வாழ|வீழ|தாழ|எழ|விழ)$/.test(
      baseWord
    ) ||
      (baseWord.length >= 5 &&
        /(?:மாக|வாக|தாக|றாக|யாக|ளாக|ழாக|ணாக|னாக|லாக|டாக)$/.test(baseWord))) &&
    !/(?:மங்க|தங்க|வங்க|சங்க|கல்ல|நல்ல|வல்ல|வெள்ள|கள்ள|பள்ள|மல்ல)$/.test(baseWord) &&
    !/ுள்ள$/.test(baseWord)
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', 'அகர ஈற்று வினையெச்சம்', {
      subType: 'akara_eetru',
      subTypeTamil: 'அகர ஈற்று வினையெச்சம்',
      ugaram,
      confidence: 0.84,
    });
  }

  // 7e. இகர ஈற்று வினையெச்சம் (ஓடி, பாடி, தேடி, கூறி, ஏற்றி, வாங்கி, சொல்லி, தொடங்கி, ஏறி, இறங்கி, போற்றி, மாற்றி, -படுத்தி/-ப்படுத்தி)
  if (
    baseWord.length > 2 &&
    (/^(?:ஓடி|பாடி|தேடி|ஆடி|கூடி|கூறி|வாங்கி|தூங்கி|இறங்கி|தொடங்கி|சொல்லி|ஏறி|ஏற்றி|இறக்கி|ஊற்றி|பற்றி|வெட்டி|கட்டி|ஒட்டி|திருடி|விரட்டி|மிரட்டி|புரட்டி|திரட்டி|திருப்பி|அழுத்தி|உணர்த்தி|தாக்கி|போக்கி|நீக்கி|மடக்கி|அடக்கி|தொடக்கி|முடக்கி|துலக்கி|விளக்கி|கலக்கி|மயக்கி|இயக்கி|தயங்கி|கலங்கி|உறங்கி|பெருகி|சுருங்கி|நெருங்கி|ஒதுங்கி|மாறி|மாற்றி|போற்றி|தள்ளி|அள்ளி|கொட்டி|தட்டி|சுற்றி|நம்பி|விரும்பி|திரும்பி|எழுதி|நடத்தி|படுத்தி|அனுப்பி|நிறுத்தி|திருத்தி|விளங்கி|வணங்கி|எண்ணி|கருதி|பேசி|நோக்கி|ஆக்கி|நீங்கி|தாண்டி|தூக்கி)$/.test(
      baseWord
    ) ||
      (baseWord.length > 5 && /(?:ப்படுத்தி|படுத்தி)$/.test(baseWord)))
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_vinaiyecham', 'இகர ஈற்று வினையெச்சம்', {
      subType: 'ikara_eetru',
      subTypeTamil: 'இகர ஈற்று வினையெச்சம்',
      ugaram,
      confidence: 0.9,
    });
  }

  // 8. பெயரெச்சம் / உம்-ஈற்று வினை (Relative Participle / Habitual -உம்): -கிற, -கின்ற, -த்த, -ந்த, -ண்ட, -ற்ற, -ட்ட, -இய, -உம்
  if (
    /^(?:ஆன|போன|சொன்ன|என்ற|வந்த|சென்ற|செய்த|கண்ட|கொண்ட|நின்ற|பட்ட|விட்ட|உள்ள|வரும்|செல்லும்|ஓடும்|பாடும்|ஆடும்|படிக்கும்|எழுதும்|பார்க்கும்|கேட்கும்|கொடுக்கும்|இருக்கும்|நடக்கும்|தோன்றும்|வளரும்|கூறும்|சொல்லும்|பேசும்|தரும்|செய்யும்|விளக்கும்|உணர்த்தும்|குறிக்கும்|காட்டும்|அமையும்|நிற்கும்|போகும்|படும்|விடும்|கொள்ளும்|பெறும்|அறியும்|புரியும்|உதவும்|தடுக்கும்|காக்கும்|அளிக்கும்|சேர்க்கும்|நீக்கும்|மாற்றும்|கூடும்)$/.test(
      baseWord
    ) ||
    (baseWord.length > 3 &&
      /(?:கிற|கின்ற|த்த|ந்த|ண்ட|ற்ற|ட்ட|ுள்ள|இருந்த|ஆகிய|த்தக்க|தக்க|கூடிய|குரிய|ற்கான|க்கான|மான|ளான|ரான|னான|யான|வான|தான|கான|டான|றான|ழான|லான)$/.test(
        baseWord
      ) &&
      (/(?:ப்பட்ட)$/.test(baseWord) ||
        !/(?:மந்த|சொந்த|கந்த|சட்ட|பட்ட|தட்ட|மட்ட|வட்ட|திட்ட|சத்த|முத்த|ரத்த|பித்த|புத்த|சுத்த|சித்த)$/.test(baseWord)))
  ) {
    return makeBaseResult(index, original, cleaned, baseWord, hasAttachedSandhi, attachedSandhiChar, 'verb_peyarecham', `பெயரெச்சம் (${baseWord})`, {
      subType: 'peyarecham',
      subTypeTamil: 'பெயரெச்சம்',
      ugaram,
      confidence: 0.87,
    });
  }

  // 9. Check homographs (before defaulting to noun)
  if (HOMOGRAPH_NOUN_OR_VERB[baseWord]) {
    const h = HOMOGRAPH_NOUN_OR_VERB[baseWord];
    return makeBaseResult(
      index,
      original,
      cleaned,
      baseWord,
      hasAttachedSandhi,
      attachedSandhiChar,
      h.defaultPos,
      `சொல் வடிவம்: ${h.defaultPos === 'noun' ? h.nounMeaning : h.verbMeaning} (சூழல் சார்ந்து மாறக்கூடியது)`,
      {
        subType: 'homograph_candidate',
        subTypeTamil: 'பன்முகச் சொல்',
        ugaram,
        confidence: 0.65,
      }
    );
  }

  // 10. Default: Noun (பெயர்ச்சொல்)
  const isDir = DIRECTION_NOUNS.has(baseWord);
  return makeBaseResult(
    index,
    original,
    cleaned,
    baseWord,
    hasAttachedSandhi,
    attachedSandhiChar,
    'noun',
    isDir ? `திசைப் பெயர்ச்சொல் (${baseWord})` : `பெயர்ச்சொல் (${baseWord})`,
    {
      subType: isDir ? 'direction_noun' : ugaram.isKurriyalugaram ? `noun_${ugaram.type}` : 'noun_general',
      subTypeTamil: isDir ? 'திசைப்பெயர்' : ugaram.isKurriyalugaram ? `${ugaram.tamilLabel} பெயர்` : 'பெயர்ச்சொல்',
      isSubjectCandidate: false,
      ugaram,
      confidence: 0.8,
    }
  );
}

// ============================================================================
// 6. Contextual Sentence-Level Morphological Analyzer
// ============================================================================

const SENTENCE_END_PUNCT_RE = /[.!?\n\r]+$/;
const CLAUSE_BOUNDARY_PUNCT_RE = /[.,?!;:\n\r]+$/;

/**
 * Analyze a tokenized sentence using both morphological structure AND
 * left/right neighbor context (homograph disambiguation, reduplication,
 * compounds, peyarecham + படி, subject/verb roles).
 */
export function analyzeSentenceMorphology(
  tokens: string[],
  boundaries?: boolean[]
): MorphAnalysis[] {
  if (!tokens || tokens.length === 0) return [];

  const cleanTokens = tokens.map(t => getCleanTamilWord(t));
  const results: MorphAnalysis[] = tokens.map((tok, i) =>
    analyzeWordMorphology(tok, i, cleanTokens[i + 1])
  );

  const isBoundaryAt = (idx: number): boolean => {
    if (boundaries && typeof boundaries[idx] === 'boolean') return boundaries[idx];
    if (idx < 0 || idx >= tokens.length - 1) return true;
    return CLAUSE_BOUNDARY_PUNCT_RE.test(tokens[idx]);
  };

  const isSentenceEndAt = (idx: number): boolean => {
    if (idx === tokens.length - 1) return true;
    if (SENTENCE_END_PUNCT_RE.test(tokens[idx])) return true;
    const next = results[idx + 1];
    return next ? next.pos === 'punctuation' && SENTENCE_END_PUNCT_RE.test(next.original) : false;
  };

  // Contextual pass
  for (let i = 0; i < results.length; i++) {
    const curr = results[i];
    if (curr.pos === 'punctuation' || curr.pos === 'number_digit' || curr.pos === 'foreign') {
      continue;
    }

    const prev = i > 0 && !isBoundaryAt(i - 1) ? results[i - 1] : null;
    const next = i < results.length - 1 && !isBoundaryAt(i) ? results[i + 1] : null;
    const atSentenceEnd = isSentenceEndAt(i);

    // Rule A: 'படி' after பெயரெச்சம் (e.g., சொன்ன படி, வந்த படி, படிக்கும் படி) => particle
    if (curr.baseWord === 'படி' && prev && (prev.pos === 'verb_peyarecham' || prev.pos === 'verb_negative_peyarecham')) {
      curr.pos = 'particle';
      curr.posLabelTamil = POS_LABELS_TAMIL.particle;
      curr.subType = 'peyarecham_padi';
      curr.subTypeTamil = 'பெயரெச்சத்தோடு படி';
      curr.isVerbLike = false;
      curr.isNounLike = false;
      curr.confidence = 0.96;
      curr.morphReason = `பெயரெச்சம் (${prev.baseWord}) தொடர்ந்து வந்ததால் 'படி' இடைச்சொல்லாகிறது`;
      continue;
    }

    // Rule B: Homograph Disambiguation (படி, அடி, பார், சொல், கொடு, ஓடு, நட, காட்டு, கல், குடி, எண், நிலை, விடு, பெறு, தொடு, படு)
    if (HOMOGRAPH_NOUN_OR_VERB[curr.baseWord]) {
      const h = HOMOGRAPH_NOUN_OR_VERB[curr.baseWord];

      // Context 1: Preceded by adjective_kurippu, demonstrative, interrogative, number, or verb_peyarecham => NOUN
      if (
        prev &&
        (prev.pos === 'adjective_kurippu' ||
          prev.pos === 'demonstrative' ||
          prev.pos === 'interrogative' ||
          prev.pos === 'number' ||
          prev.pos === 'verb_peyarecham' ||
          prev.pos === 'verb_negative_peyarecham' ||
          (prev.pos === 'case_inflected' && prev.caseNumber === 6))
      ) {
        curr.pos = 'noun';
        curr.posLabelTamil = POS_LABELS_TAMIL.noun;
        curr.subType = curr.ugaram?.isKurriyalugaram ? `noun_${curr.ugaram.type}` : 'noun_contextual';
        curr.subTypeTamil = h.nounMeaning;
        curr.isVerbLike = false;
        curr.isNounLike = true;
        curr.confidence = 0.92;
        curr.morphReason = `முன்சொல் (${prev.baseWord} - ${prev.posLabelTamil}) அடிப்படையில் '${curr.baseWord}' பெயர்ச்சொல் (${h.nounMeaning})`;
        continue;
      }

      // Context 2: Followed by a noun or case-inflected noun (e.g., 'காட்டு விலங்கு', 'சொல் வளம்', 'கல் வீடு') => NOUN
      if (next && (next.pos === 'noun' || next.pos === 'case_inflected') && !atSentenceEnd && (!prev || prev.caseNumber !== 2)) {
        curr.pos = 'noun';
        curr.posLabelTamil = POS_LABELS_TAMIL.noun;
        curr.subType = curr.ugaram?.isKurriyalugaram ? `noun_${curr.ugaram.type}` : 'noun_contextual';
        curr.subTypeTamil = h.nounMeaning;
        curr.isVerbLike = false;
        curr.isNounLike = true;
        curr.confidence = 0.88;
        curr.morphReason = `பின்சொல் (${next.baseWord}) பெயர்ச்சொல்லாக உள்ளதால் '${curr.baseWord}' பெயர்ச்சொல் (${h.nounMeaning})`;
        continue;
      }

      // Context 3: Preceded by 2nd case (ஐ), 4th case (கு), or at sentence end => VERB (Imperative)
      if (
        atSentenceEnd ||
        (prev && (prev.caseNumber === 2 || prev.caseNumber === 4 || prev.pos === 'adverb_uri'))
      ) {
        curr.pos = 'verb_finite';
        curr.posLabelTamil = POS_LABELS_TAMIL.verb_finite;
        curr.subType = 'imperative_verb';
        curr.subTypeTamil = 'ஏவல் வினைமுற்று';
        curr.isVerbLike = true;
        curr.isNounLike = false;
        curr.confidence = 0.91;
        curr.morphReason = atSentenceEnd
          ? `தொடர் இறுதியில் வருவதால் '${curr.baseWord}' ஏவல் வினைமுற்று (${h.verbMeaning})`
          : `முன்சொல் (${prev?.baseWord}) அடிப்படையில் '${curr.baseWord}' ஏவல் வினைமுற்று (${h.verbMeaning})`;
        continue;
      }
    }

    // Rule C: அடுக்குத்தொடர் (Exact word repetition: பாம்பு பாம்பு, வா வா, வருக வருக)
    if (next && curr.baseWord === next.baseWord && curr.baseWord.length > 0) {
      curr.pos = 'compound_hint';
      curr.posLabelTamil = POS_LABELS_TAMIL.compound_hint;
      curr.subType = 'adukku_thodar';
      curr.subTypeTamil = 'அடுக்குத்தொடர்';
      curr.confidence = 0.96;
      curr.morphReason = `ஒரே சொல் (${curr.baseWord}) அடுக்கி வருவதால் அடுக்குத்தொடர்`;
      continue;
    }

    // Rule D: உம்மைத்தொகை (இரவு பகல், தாய் தந்தை, காய் கனி)
    if (next && UMMAI_THOGAI_PAIRS[curr.baseWord]?.has(next.baseWord)) {
      curr.pos = 'compound_hint';
      curr.posLabelTamil = POS_LABELS_TAMIL.compound_hint;
      curr.subType = 'ummai_thogai';
      curr.subTypeTamil = 'உம்மைத்தொகை';
      curr.isNounLike = true;
      curr.confidence = 0.96;
      curr.morphReason = `'${curr.baseWord} ${next.baseWord}' என்பது உம்மைத்தொகை`;
      continue;
    }

    // Rule E: வினைத்தொகை (சுடு சொல், குடி நீர், வளர் பிறை, ஊறு காய்)
    if (next && VINAI_THOGAI_STEMS.has(curr.baseWord) && (next.isNounLike || next.pos === 'noun')) {
      curr.pos = 'compound_hint';
      curr.posLabelTamil = POS_LABELS_TAMIL.compound_hint;
      curr.subType = 'vinai_thogai';
      curr.subTypeTamil = 'வினைத்தொகை';
      curr.isVerbLike = false;
      curr.isNounLike = false;
      curr.confidence = 0.93;
      curr.morphReason = `காலம் கரந்த பெயரெச்சம் + பெயர் ('${curr.baseWord} ${next.baseWord}') = வினைத்தொகை`;
      continue;
    }

    // Rule E2: Sentence-final -உம் verb (e.g. 'நாலடியார் கூறும்') acts as finite verb (வினைமுற்று)
    if (
      curr.pos === 'verb_peyarecham' &&
      curr.baseWord.endsWith('ும்') &&
      (!next || boundaries?.[i])
    ) {
      curr.pos = 'verb_finite';
      curr.posLabelTamil = 'வினைமுற்று';
      curr.subType = 'vinai_mutru_um';
      curr.subTypeTamil = 'செய்யும் என்னும் வாய்பாட்டு வினைமுற்று';
      curr.morphReason = `வாக்கிய முடிவில் நிற்கும் '${curr.baseWord}' (-உம்) வினைமுற்று`;
    }

    // Rule F: Sentence-initial / subject noun followed by finite verb => Subject candidate
    if (
      curr.pos === 'noun' &&
      !prev &&
      next &&
      (next.pos === 'verb_finite' ||
        next.pos === 'verb_vinaiyecham' ||
        (next.pos === 'verb_peyarecham' && next.baseWord.endsWith('ும்') && (!results[i + 2] || boundaries?.[i + 1])))
    ) {
      curr.isSubjectCandidate = true;
      curr.subType = 'eluvai_subject';
      curr.subTypeTamil = 'எழுவாய்ச் சொல்';
      curr.morphReason = `வினைமுற்று/வினையெச்சத்திற்கு முன் நிற்கும் எழுவாய்ப் பெயர்ச்சொல் (${curr.baseWord})`;
    }
  }

  return results;
}

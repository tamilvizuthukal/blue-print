'use strict';

/**
 * Semantic Guard for Tamil Proofreader (Phase 7).
 *
 * Protects critical meaning-bearing elements from accidental alteration or
 * over-correction by rule or AI engines:
 *   1. Negation markers & negative polarity suffixes
 *   2. Tense / time cues
 *   3. Numbers, dates, quantities, and Tamil/Arabic numerals
 *   4. Proper nouns, initialed names, honorifics, and quoted literary titles
 */

const NEGATION_TOKENS = [
  'இல்லை',
  'அல்ல',
  'மாட்டான்',
  'மாட்டாள்',
  'மாட்டார்',
  'மாட்டார்கள்',
  'மாட்டோம்',
  'மாட்டேன்',
  'மாட்டாய்',
  'மாட்டாது',
  'முடியாது',
  'வேண்டாம்',
  'கூடாது',
  'ஆகாது',
  'இல்லாமல்',
  'அல்லாமல்',
];

const NEGATION_SUFFIXES = ['வில்லை', 'ஆமல்', 'ாமல்', 'மாட்டா'];

const TIME_CUES = [
  { word: 'நேற்று', tense: 'past' },
  { word: 'நேற்றைய', tense: 'past' },
  { word: 'முன்பு', tense: 'past' },
  { word: 'அன்று', tense: 'past' },
  { word: 'இன்று', tense: 'present' },
  { word: 'இன்றைய', tense: 'present' },
  { word: 'இப்போது', tense: 'present' },
  { word: 'நாளை', tense: 'future' },
  { word: 'நாளைய', tense: 'future' },
  { word: 'விரைவில்', tense: 'future' },
];

const TAMIL_NUMBER_WORDS = [
  'ஒன்று',
  'இரண்டு',
  'மூன்று',
  'நான்கு',
  'ஐந்து',
  'ஆறு',
  'ஏழு',
  'எட்டு',
  'ஒன்பது',
  'பத்து',
  'நூறு',
  'ஆயிரம்',
  'லட்சம்',
  'கோடி',
  'அரை',
  'பாதி',
  'கால்',
];

const HONORIFIC_TITLES = [
  'டாக்டர்',
  'திரு.',
  'திருமதி',
  'பேராசிரியர்',
  'முனைவர்',
  'கவிஞர்',
  'அறிஞர்',
];

const VALLINAM_TRAILING_RE = /[க்ச்த்ப்]்?$/;
const QUOTED_SPAN_RE = /(["'“‘])([^"'”’\n]+)\1/g;
const INITIAL_NAME_RE = /(?:^|\s)([A-Z]\.|[\u0B80-\u0BFF]{1,3}\.)(?:\s*[A-Z]\.|\s*[\u0B80-\u0BFF]{1,3}\.)*/g;

function normalizeText(text) {
  return String(text || '').normalize('NFC');
}

function stripTrailingVallinamDoubling(token) {
  // Only strip a trailing pure vallinam consonant (க், ச், த், ப்) added by sandhi
  return String(token || '').replace(/[க்ச்த்ப]்$/, '');
}

function extractNegationSignature(text) {
  const norm = normalizeText(text);
  const tokens = norm.split(/\s+/).filter(Boolean);
  const hits = [];

  for (const rawTok of tokens) {
    const tok = rawTok.replace(/[.,!?;:"'“”‘’()]/g, '');
    if (!tok) continue;
    if (NEGATION_TOKENS.includes(tok)) {
      hits.push(`tok:${tok}`);
      continue;
    }
    for (const suf of NEGATION_SUFFIXES) {
      if (tok.endsWith(suf) && tok.length > suf.length) {
        hits.push(`suf:${suf}`);
        break;
      }
    }
  }
  return hits;
}

function extractNumericSignature(text) {
  const norm = normalizeText(text);
  const digits = norm.match(/\d+(?:[.,:/-]\d+)*/g) || [];
  const tamilDigits = norm.match(/[\u0BE6-\u0BEF]+/g) || [];
  const wordNums = [];

  const tokens = norm.split(/\s+/).filter(Boolean);
  for (const rawTok of tokens) {
    const clean = stripTrailingVallinamDoubling(
      rawTok.replace(/[.,!?;:"'“”‘’()]/g, '')
    );
    if (TAMIL_NUMBER_WORDS.includes(clean)) {
      wordNums.push(clean);
    }
  }

  return [...digits, ...tamilDigits, ...wordNums];
}

function extractTimeCues(text) {
  const norm = normalizeText(text);
  const tokens = norm.split(/\s+/).map((t) => t.replace(/[.,!?;:"'“”‘’()]/g, ''));
  const found = [];
  for (const cue of TIME_CUES) {
    if (tokens.includes(cue.word)) {
      found.push(cue);
    }
  }
  return found;
}

function inferVerbTenseHint(word) {
  const w = normalizeText(word).replace(/[.,!?;:"'“”‘’()]/g, '');
  if (!w) return null;
  // Common Tamil finite verb tense markers
  if (/(?:கிற|கின்ற)(?:ேன்|ோம்|ாய்|ீர்கள்|ான்|ாள்|ார்|ார்கள்|து|ன)$/.test(w)) {
    return 'present';
  }
  if (/(?:ப்ப|வ்|ப்)(?:ேன்|ோம்|ாய்|ீர்கள்|ான்|ாள்|ார்|ார்கள்)$/.test(w) || /(?:க்கும்|டும்|லும்)$/.test(w)) {
    return 'future';
  }
  if (/(?:ந்த|த்த|ற்ற|இன|டி|ட்ட|ன்ற)(?:ேன்|ோம்|ாய்|ீர்கள்|ான்|ாள்|ார்|ார்கள்|து|ன)$/.test(w)) {
    return 'past';
  }
  return null;
}

function getProtectedSpans(text) {
  const norm = normalizeText(text);
  const spans = [];

  // 1. Quoted spans (literary titles, direct quotes)
  for (const m of norm.matchAll(QUOTED_SPAN_RE)) {
    spans.push({
      start: m.index,
      end: m.index + m[0].length,
      kind: 'quoted_entity',
      text: m[0],
    });
  }

  // 2. Initialed names (e.g., பி.வி. அகிலாண்டம்)
  for (const m of norm.matchAll(INITIAL_NAME_RE)) {
    spans.push({
      start: m.index,
      end: m.index + m[0].length,
      kind: 'initialed_name',
      text: m[0].trim(),
    });
  }

  // 3. Honorific title + following name token
  for (const title of HONORIFIC_TITLES) {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s+[^\\s.,!?;:]+`, 'g');
    for (const m of norm.matchAll(re)) {
      spans.push({
        start: m.index,
        end: m.index + m[0].length,
        kind: 'named_entity',
        text: m[0],
      });
    }
  }

  return spans;
}

function isSimpleSandhiOnlyEdit(original, suggestion) {
  const a = normalizeText(original).trim();
  const b = normalizeText(suggestion).trim();
  if (!a || !b) return false;
  return stripTrailingVallinamDoubling(a) === stripTrailingVallinamDoubling(b);
}

function sameArray(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Evaluate a single proposed change against semantic preservation rules.
 *
 * @param {string} originalText
 * @param {object} change
 * @returns {object} Guarded change with `semantic_risk`, `auto_apply: false`, and `blocked_reason`.
 */
function guardChange(originalText, change) {
  const origText = normalizeText(originalText);
  const origSpan = normalizeText(change?.original || '');
  const suggSpan = normalizeText(change?.suggestion || '');
  const start = Number.isInteger(change?.start) ? change.start : 0;
  const end = Number.isInteger(change?.end) ? change.end : start + origSpan.length;

  const riskCategories = [];
  const reasons = [];

  // 1. Negation preservation
  const origNeg = extractNegationSignature(origSpan);
  const suggNeg = extractNegationSignature(suggSpan);
  if (!sameArray(origNeg, suggNeg)) {
    riskCategories.push('negation');
    reasons.push(
      'எதிர்மறைச் சொல்/பொருள் மாறுபாடு கண்டறியப்பட்டது (Negation marker altered).'
    );
  }

  // 2. Numbers / dates / quantities preservation
  const origNum = extractNumericSignature(origSpan);
  const suggNum = extractNumericSignature(suggSpan);
  if (!sameArray(origNum, suggNum)) {
    riskCategories.push('number_date');
    reasons.push(
      'எண்/தேதி/அளவு மதிப்பு மாறுபாடு கண்டறியப்பட்டது (Numeric/date value altered).'
    );
  }

  // 3. Tense / time cue preservation
  const timeCues = extractTimeCues(origText);
  if (!isSimpleSandhiOnlyEdit(origSpan, suggSpan)) {
    const origCue = extractTimeCues(origSpan);
    const suggCue = extractTimeCues(suggSpan);
    if (
      origCue.length !== suggCue.length ||
      origCue.some((c, idx) => c.word !== suggCue[idx]?.word)
    ) {
      riskCategories.push('tense');
      reasons.push(
        'காலக்குறிப்புச் சொல் மாற்றப்பட்டுள்ளது (Time cue altered).'
      );
    } else if (timeCues.length > 0) {
      const origTense = inferVerbTenseHint(origSpan);
      const suggTense = inferVerbTenseHint(suggSpan);
      if (origTense && suggTense && origTense !== suggTense) {
        riskCategories.push('tense');
        reasons.push(
          `காலப் பொருத்தம் மீறப்பட்டது: '${origTense}' -> '${suggTense}' (Tense mismatch with time cue).`
        );
      }
    }
  }

  // 4. Proper nouns / named entities / quoted spans
  const protectedSpans = getProtectedSpans(origText);
  for (const pSpan of protectedSpans) {
    const overlaps = start < pSpan.end && end > pSpan.start;
    if (overlaps && !isSimpleSandhiOnlyEdit(origSpan, suggSpan)) {
      riskCategories.push('named_entity');
      reasons.push(
        `பெயர்ச்சொல்/மேற்கோள் தொடர் ('${pSpan.text}') மாற்றம் தடுக்கப்பட்டது (Protected named entity/quote).`
      );
      break;
    }
  }

  const semanticRisk = riskCategories.length > 0;
  return {
    ...change,
    semantic_risk: semanticRisk,
    auto_apply: false,
    risk_categories: riskCategories,
    blocked_reason: semanticRisk ? reasons.join(' ') : null,
  };
}

/**
 * Evaluate full-sentence semantic preservation across originalText,
 * correctedText, and proposed changes.
 *
 * @param {string} originalText
 * @param {string} correctedText
 * @param {Array<object>} changes
 * @returns {object}
 */
function checkSemanticPreservation(originalText, correctedText, changes = []) {
  const orig = normalizeText(originalText);
  const corr = normalizeText(correctedText);
  const guardedChanges = (Array.isArray(changes) ? changes : []).map((c) =>
    guardChange(orig, c)
  );

  const riskCategories = new Set();
  const blockedReasons = [];

  for (const gc of guardedChanges) {
    if (gc.semantic_risk) {
      for (const cat of gc.risk_categories || []) {
        riskCategories.add(cat);
      }
      if (gc.blocked_reason) {
        blockedReasons.push(gc.blocked_reason);
      }
    }
  }

  // Sentence-level cross-check (catches changes not represented in `changes`)
  if (!sameArray(extractNegationSignature(orig), extractNegationSignature(corr))) {
    riskCategories.add('negation');
    blockedReasons.push(
      'வாக்கியத்தின் எதிர்மறைப் பொருள் மாற்றப்பட்டுள்ளது (Sentence negation polarity changed).'
    );
  }

  if (!sameArray(extractNumericSignature(orig), extractNumericSignature(corr))) {
    riskCategories.add('number_date');
    blockedReasons.push(
      'வாக்கியத்தின் எண்/தேதி/அளவு மாற்றப்பட்டுள்ளது (Sentence numeric/date content changed).'
    );
  }

  const origCues = extractTimeCues(orig);
  const corrCues = extractTimeCues(corr);
  if (
    origCues.length !== corrCues.length ||
    origCues.some((c, i) => c.word !== corrCues[i]?.word)
  ) {
    riskCategories.add('tense');
    blockedReasons.push(
      'வாக்கியத்தின் காலக்குறிப்பு மாற்றப்பட்டுள்ளது (Sentence time cue changed).'
    );
  }

  const uniqueReasons = Array.from(new Set(blockedReasons));
  const semanticRisk = riskCategories.size > 0;

  return {
    preserved: !semanticRisk,
    semantic_risk: semanticRisk,
    risk_categories: Array.from(riskCategories),
    blocked_reasons: uniqueReasons,
    guarded_changes: guardedChanges,
  };
}

module.exports = {
  checkSemanticPreservation,
  guardChange,
  // Exported for unit tests / diagnostics
  extractNegationSignature,
  extractNumericSignature,
  extractTimeCues,
  getProtectedSpans,
};

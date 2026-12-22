'use strict';

/**
 * OOV & Named-Entity Protection for Tamil Spellchecking (Phase 10).
 * Prevents false-positive flagging of unknown dictionary words that represent:
 * - Proper nouns / person names (with or without initials/titles)
 * - Place names / geographic locations
 * - School / college / institution names
 * - Technical / loanword / transliterated terms
 * - Morphologically valid OOV Tamil inflections
 */

const PERSON_TITLE_CUES = new Set([
  'திரு', 'திருமதி', 'டாக்டர்', 'பேராசிரியர்', 'ஆசிரியர்', 'மாணவர்', 'மாணவி',
  'இயற்பெயர்', 'புனைபெயர்', 'தலைவர்', 'அமைச்சர்', 'கவிஞர்', 'புலவர்',
  'எழுத்தாளர்', 'முனைவர்', 'அறிஞர்', 'மருத்துவர்', 'பொறியாளர்', 'செல்வி', 'செல்வன்',
]);

const PERSON_NAME_SUFFIXES = [
  'குமார்', 'ராஜ்', 'ராஜன்', 'நாதன்', 'மூர்த்தி', 'சாமி', 'வேல்', 'மணி',
  'லட்சுமி', 'தேவி', 'செல்வம்', 'செல்வி', 'அரசன்', 'அரசி', 'பாண்டியன்',
  'சுந்தரம்', 'கண்ணன்', 'சேகர்', 'மோகன்', 'பிரகாஷ்', 'வள்ளி', 'அம்மாள்',
  'அய்யர்', 'பிள்ளை', 'முதலியார்', 'நாடார்', 'கவுண்டர்', 'தேவர்', 'ரெட்டி',
  'நாயர்', 'மேனன்', 'வளவன்', 'மாறன்', 'செழியன்', 'அழகன்', 'அழகி',
];

const PLACE_CUES = new Set([
  'ஊர்', 'நகர்', 'மாவட்டம்', 'மாநிலம்', 'கிராமம்', 'தெரு', 'சாலை', 'நாடு',
  'வட்டம்', 'பகுதி', 'தொகுதி', 'நகராட்சி', 'மாநகராட்சி', 'பேரூராட்சி', 'ஊராட்சி',
]);

const PLACE_SUFFIXES = [
  'ஊர்', 'புரம்', 'பட்டி', 'குளம்', 'மங்கலம்', 'சேரி', 'காடு', 'பாளையம்',
  'கோட்டை', 'குடி', 'துறை', 'மலை', 'நாடு', 'ஆறு', 'ஏரி', 'கரை', 'புத்தூர்',
  'நல்லூர்', 'பாக்கம்', 'மேடு', 'தாங்கல்', 'வயல்', 'தோட்டம்',
];

const KNOWN_PLACES = new Set([
  'பாலக்காடு', 'சென்னை', 'மதுரை', 'கோயம்புத்தூர்', 'கோவை', 'திருச்சிராப்பள்ளி',
  'திருச்சி', 'சேலம்', 'திருநெல்வேலி', 'நெல்லை', 'கன்னியாகுமரி', 'தஞ்சாவூர்',
  'ஈரோடு', 'வேலூர்', 'தூத்துக்குடி', 'திண்டுக்கல்', 'காஞ்சிபுரம்', 'கடலூர்',
  'கேரளா', 'தமிழ்நாடு', 'இந்தியா', 'பெங்களூரு', 'திருவனந்தபுரம்', 'கொச்சி',
  'கோழிக்கோடு', 'திருச்சூர்', 'மும்பை', 'டெல்லி', 'ஹைதராபாத்', 'புதுச்சேரி',
]);

const SCHOOL_INSTITUTION_KEYWORDS = new Set([
  'பள்ளி', 'மேல்நிலைப்', 'மேல்நிலை', 'உயர்நிலைப்', 'உயர்நிலை', 'நடுநிலைப்',
  'நடுநிலை', 'தொடக்கப்', 'தொடக்க', 'கல்லூரி', 'பல்கலைக்கழகம்', 'வித்யாலயா',
  'நிகேதன்', 'அகாடமி', 'நிறுவனம்', 'மையம்', 'அறக்கட்டளை', 'சங்கம்', 'குழுமம்',
  'அரசு', 'அரசினர்', 'மாவட்ட', 'மெட்ரிக்', 'சிபிஎஸ்இ',
]);

const SCHOOL_INSTITUTION_SUFFIXES = [
  'வித்யாலயா', 'வித்யாலயம்', 'நிகேதன்', 'அகாடமி', 'கல்லூரி', 'பள்ளி',
  'பல்கலைக்கழகம்', 'நிறுவனம்', 'அறக்கட்டளை',
];

const TECHNICAL_TERMS = new Set([
  'கம்ப்யூட்டர்', 'இன்டர்நெட்', 'மொபைல்', 'பிரின்டர்', 'ஸ்கேனர்', 'டவுன்லோட்',
  'அப்லோட்', 'அல்காரிதம்', 'புரோகிராம்', 'டேட்டாபேஸ்', 'சாஃப்ட்வேர்', 'ஹார்டுவேர்',
  'இமெயில்', 'வெப்சைட்', 'சர்வர்', 'கிளவுட்', 'பிரவுசர்', 'கீபோர்டு', 'மவுஸ்',
  'ஸ்கிரீன்', 'வீடியோ', 'ஆடியோ', 'டிஜிட்டல்', 'ஆன்லைன்', 'ஆஃப்லைன்', 'பாஸ்வேர்ட்',
  'லாபம்', 'புளூடூத்', 'வைஃபை', 'யூடியூப்', 'கூகுள்', 'வாட்ஸ்அப்', 'ஃபேஸ்புக்',
]);

const TECHNICAL_SUFFIXES = [
  'ஷன்', 'மென்ட்', 'மன்ட்', 'சிஸ்', 'லஜி', 'கிராஃபி', 'மீட்டர்', 'ஸ்கோப்',
  'வேர்', 'நெட்', 'போன்', 'கார்டு', 'பைல்', 'டேட்டா', 'சர்வர்', 'கிளவுட்',
  'லோட்', 'டெக்', 'சிஸ்டம்', 'புரோட்டோகால்',
];

const GRANTHA_OR_LOAN_RE = /(?:க்ஷ|ஶ்ரீ|[ஜஷஸஹ]|ஃப|ஃப்|ஃஜ)/;
const TAMIL_INITIAL_RE = /^([\u0B80-\u0BFF]{1,3}\.){1,4}[\u0B80-\u0BFF]{0,4}$/;
// Invalid Tamil clusters & phonotactic/suffix violations (ன்ட, ண்ற, ன்த, ம்க/ம்ச/ம்த, verb -ஏண்)
const INVALID_TAMIL_CLUSTER_RE = /([\u0BBE-\u0BCD])\1|\u0BCD\u0BCD|^[\u0BBE-\u0BCD]|^[\u0B95-\u0BB9]\u0BCD|ன்[டத]|ண்ற|ம்[கசத]|(?:ண்ட|ன்ற|ந்த|த்த|ட்ட|ய்த|கிற|கின்ற)ேண்$/;

function stripTrailingCaseSuffix(word) {
  return String(word || '')
    .normalize('NFC')
    .replace(/(?:ிலிருந்து|இடமிருந்து|உடைய|க்காக|க்கு|க்குச்|க்குக்|க்குத்|க்குப்|ஆல்|ஓடு|உடன்|இடம்|இல்|ஐ|கள்|மார்கள்)$/, '');
}

function classifyOovEntity(word, prevWord = '', nextWord = '') {
  const clean = String(word || '').normalize('NFC').replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
  if (!clean) return { protected: false, reason: null };

  const root = stripTrailingCaseSuffix(clean) || clean;
  const prevClean = String(prevWord || '').normalize('NFC').replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
  const nextClean = String(nextWord || '').normalize('NFC').replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');

  // Never protect words with structurally invalid Tamil character sequences (e.g., double pulli/vowel sign)
  if (INVALID_TAMIL_CLUSTER_RE.test(clean)) {
    return { protected: false, reason: 'invalid_tamil_cluster' };
  }

  // 1. Tamil initials or title-cued proper nouns
  if (TAMIL_INITIAL_RE.test(clean)) {
    return { protected: true, reason: 'proper_noun_initial' };
  }
  if (PERSON_TITLE_CUES.has(prevClean) || TAMIL_INITIAL_RE.test(prevClean)) {
    return { protected: true, reason: 'proper_noun_title_cue' };
  }
  if (PERSON_NAME_SUFFIXES.some((s) => root.length > s.length + 1 && root.endsWith(s))) {
    return { protected: true, reason: 'proper_noun_suffix' };
  }

  // 2. Place names
  if (KNOWN_PLACES.has(clean) || KNOWN_PLACES.has(root)) {
    return { protected: true, reason: 'place_name_known' };
  }
  if (PLACE_CUES.has(nextClean) || PLACE_CUES.has(prevClean)) {
    return { protected: true, reason: 'place_name_cue' };
  }
  if (PLACE_SUFFIXES.some((s) => root.length > s.length + 1 && root.endsWith(s))) {
    return { protected: true, reason: 'place_name_suffix' };
  }

  // 3. School & institution names
  if (SCHOOL_INSTITUTION_KEYWORDS.has(clean) || SCHOOL_INSTITUTION_KEYWORDS.has(root)) {
    return { protected: true, reason: 'school_institution_keyword' };
  }
  if (SCHOOL_INSTITUTION_KEYWORDS.has(nextClean) || SCHOOL_INSTITUTION_KEYWORDS.has(prevClean)) {
    return { protected: true, reason: 'school_institution_context' };
  }
  if (SCHOOL_INSTITUTION_SUFFIXES.some((s) => root.length >= s.length && root.endsWith(s))) {
    return { protected: true, reason: 'school_institution_suffix' };
  }

  // 4. Technical / loanword / transliterated terms
  if (TECHNICAL_TERMS.has(clean) || TECHNICAL_TERMS.has(root)) {
    return { protected: true, reason: 'technical_term_known' };
  }
  if (TECHNICAL_SUFFIXES.some((s) => root.length > s.length + 1 && root.endsWith(s))) {
    return { protected: true, reason: 'technical_term_suffix' };
  }
  if (GRANTHA_OR_LOAN_RE.test(clean)) {
    return { protected: true, reason: 'grantha_loanword' };
  }

  return { protected: false, reason: null };
}

function shouldProtectOovWord(word, prevWord = '', nextWord = '', options = {}) {
  const entity = classifyOovEntity(word, prevWord, nextWord);
  if (entity.protected) return entity;

  // Phase 10 Rule 4: Do not immediately flag unknown dictionary words unless strictDictionaryMode is enabled
  // or the word has an invalid Tamil cluster.
  if (options.strictDictionaryMode !== true && !INVALID_TAMIL_CLUSTER_RE.test(String(word || ''))) {
    return { protected: true, reason: 'oov_conservative_skip' };
  }
  return { protected: false, reason: null };
}

module.exports = {
  classifyOovEntity,
  shouldProtectOovWord,
  stripTrailingCaseSuffix,
};

'use strict';

/**
 * Deterministic Tamil Subject-Verb Number/Gender/Person Agreement Checker.
 *
 * Works across multi-line text with exact UTF-16 character offsets (`start`, `end`)
 * and zero external dependencies.
 */

const PLURAL_HUMAN_NOUNS = new Set([
  'மாணவர்கள்',
  'ஆசிரியர்கள்',
  'மக்கள்',
  'குழந்தைகள்',
  'பிள்ளைகள்',
  'பெண்கள்',
  'ஆண்கள்',
  'நண்பர்கள்',
  'சிறுவர்கள்',
  'சிறுமிகள்',
  'பெற்றோர்கள்',
  'பயணிகள்',
  'தொழிலாளர்கள்',
  'விவசாயிகள்',
]);

const NON_VERB_MALE_NOUNS = new Set([
  'அண்ணன்',
  'தம்பி',
  'அப்பா',
  'தந்தை',
  'மகன்',
  'தலைவன்',
  'அரசன்',
  'சிறுவன்',
  'மாணவன்',
  'ஆசிரியன்',
  'ஆண்',
  'அமைச்சன்',
  'பையன்',
  'மனிதன்',
  'அவன்',
  'இவன்',
  'எவன்',
]);

const NON_VERB_FEMALE_NOUNS = new Set([
  'அம்மா',
  'தாய்',
  'மகள்',
  'தலைவி',
  'அரசி',
  'சிறுமி',
  'மாணவி',
  'அக்கா',
  'தங்கை',
  'செல்வி',
  'பெண்',
  'ஆசிரியை',
  'அவள்',
  'இவள்',
  'எவள்',
]);

function inferSubjectGnp(token) {
  const w = String(token || '').trim();
  if (!w) return null;

  if (w === 'நான்') return '1st_sg';
  if (w === 'நாம்' || w === 'நாங்கள்') return '1st_pl';
  if (w === 'நீ') return '2nd_sg';
  if (w === 'நீங்கள்') return '2nd_pl';
  if (w === 'அவர்கள்' || w === 'இவர்கள்' || w === 'எவர்கள்') return 'honorific_pl';
  if (w === 'அவர்' || w === 'இவர்' || w === 'எவர்') return 'honorific_sg';
  if (PLURAL_HUMAN_NOUNS.has(w) || w.endsWith('ர்கள்') || w.endsWith('மார்கள்')) {
    return 'honorific_pl';
  }
  return null;
}

function inferFiniteVerbGnp(token) {
  const w = String(token || '').trim();
  if (!w || w.length < 4) return null;
  if (NON_VERB_MALE_NOUNS.has(w) || NON_VERB_FEMALE_NOUNS.has(w)) return null;

  if (
    w.endsWith('றார்கள்') ||
    w.endsWith('தார்கள்') ||
    w.endsWith('னார்கள்') ||
    w.endsWith('பார்கள்') ||
    w.endsWith('வார்கள்') ||
    w.endsWith('ந்தார்கள்') ||
    w.endsWith('ட்டார்கள்') ||
    w.endsWith('ன்றார்கள்') ||
    w.endsWith('றனர்') ||
    w.endsWith('ந்தனர்') ||
    w.endsWith('ட்டனர்') ||
    w.endsWith('ன்றனர்') ||
    w.endsWith('னார்') ||
    w.endsWith('னர்கள்') ||
    w.endsWith('னர்')
  ) {
    return 'honorific_pl';
  }
  if (
    w.endsWith('றோம்') ||
    w.endsWith('தோம்') ||
    w.endsWith('னோம்') ||
    w.endsWith('போம்') ||
    w.endsWith('வோம்')
  ) {
    return '1st_pl';
  }
  if (
    w.endsWith('றீர்கள்') ||
    w.endsWith('தீர்கள்') ||
    w.endsWith('னீர்கள்') ||
    w.endsWith('பீர்கள்') ||
    w.endsWith('வீர்கள்')
  ) {
    return '2nd_pl';
  }
  if (
    w.endsWith('றேன்') ||
    w.endsWith('தேன்') ||
    w.endsWith('னேன்') ||
    w.endsWith('பேன்') ||
    w.endsWith('வேன்')
  ) {
    return '1st_sg';
  }
  if (
    w.endsWith('றாய்') ||
    w.endsWith('தாய்') ||
    w.endsWith('னாய்') ||
    w.endsWith('பாய்') ||
    w.endsWith('வாய்')
  ) {
    return '2nd_sg';
  }
  if (
    w.endsWith('றான்') ||
    w.endsWith('தான்') ||
    w.endsWith('னான்') ||
    w.endsWith('பான்') ||
    w.endsWith('வான்') ||
    w.endsWith('ன்றான்') ||
    w.endsWith('ட்டான்') ||
    w.endsWith('ந்தான்')
  ) {
    return 'male';
  }
  if (
    w.endsWith('றாள்') ||
    w.endsWith('தாள்') ||
    w.endsWith('னாள்') ||
    w.endsWith('பாள்') ||
    w.endsWith('வாள்') ||
    w.endsWith('ன்றாள்') ||
    w.endsWith('ட்டாள்') ||
    w.endsWith('ந்தாள்')
  ) {
    return 'female';
  }
  return null;
}

function inflectVerbToTarget(verb, targetGnp) {
  const targetSuffixMap = {
    honorific_pl: 'ார்கள்',
    '1st_pl': 'ோம்',
    '2nd_pl': 'ீர்கள்',
    '1st_sg': 'ேன்',
    '2nd_sg': 'ாய்',
    male: 'ான்',
    female: 'ாள்',
  };
  const newEnding = targetSuffixMap[targetGnp];
  if (!newEnding) return verb;

  // Replace trailing person/number/gender ending (ான், ாள், ேன், ோம், ாய், ீர்கள், ார்கள்)
  const endings = ['ார்கள்', 'ீர்கள்', 'ான்', 'ாள்', 'ேன்', 'ோம்', 'ாய்'];
  for (const end of endings) {
    if (verb.endsWith(end)) {
      return verb.slice(0, -end.length) + newEnding;
    }
  }
  return verb;
}

function splitSentencesWithSpans(text) {
  const str = String(text || '');
  const clauses = [];
  let start = 0;

  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '.' || ch === '!' || ch === '?' || ch === '\n') {
      if (i > start) {
        clauses.push({ start, end: i, text: str.slice(start, i) });
      }
      start = i + 1;
    }
  }
  if (start < str.length) {
    clauses.push({ start, end: str.length, text: str.slice(start) });
  }
  return clauses;
}

function tokenizeWithOffsets(clauseText, baseOffset) {
  const tokens = [];
  const re = /[^\s.,!?;:"'“”‘’()]+/g;
  for (const m of clauseText.matchAll(re)) {
    tokens.push({
      word: m[0],
      start: baseOffset + m.index,
      end: baseOffset + m.index + m[0].length,
    });
  }
  return tokens;
}

/**
 * Check Tamil text for deterministic Subject-Verb Number/Gender/Person agreement errors.
 *
 * @param {string} text
 * @returns {Array<object>}
 */
function checkSubjectVerbAgreement(text) {
  const str = String(text || '');
  if (!str.trim()) return [];

  const issues = [];
  const clauses = splitSentencesWithSpans(str);

  for (const clause of clauses) {
    const tokens = tokenizeWithOffsets(clause.text, clause.start);
    if (tokens.length < 2) continue;

    // Look for an explicit subject and the clause-final finite verb
    const verbTok = tokens[tokens.length - 1];
    const verbGnp = inferFiniteVerbGnp(verbTok.word);
    if (!verbGnp) continue;

    let subjectTok = null;
    let subjectGnp = null;
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const gnp = inferSubjectGnp(tokens[i].word);
      if (gnp) {
        subjectTok = tokens[i];
        subjectGnp = gnp;
        break;
      }
    }

    if (!subjectTok || !subjectGnp || subjectGnp === verbGnp) continue;

    const suggestion = inflectVerbToTarget(verbTok.word, subjectGnp);
    if (!suggestion || suggestion === verbTok.word) continue;

    issues.push({
      start: verbTok.start,
      end: verbTok.end,
      original: verbTok.word,
      suggestion,
      category: 'subject_verb_agreement',
      confidence: 0.92,
      explanation: `'${subjectTok.word}' என்ற பன்மை/இட எழுவாய்க்குப் பின் '${verbTok.word}' என்பது '${suggestion}' என முடிய வேண்டும்.`,
      auto_apply: false,
      source_engine: 'subject_verb_checker',
      rule_id: 'verb_agreement',
    });
  }

  return issues;
}

module.exports = {
  checkSubjectVerbAgreement,
  inferSubjectGnp,
  inferFiniteVerbGnp,
  inflectVerbToTarget,
};

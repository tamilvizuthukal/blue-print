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
  if (w === 'அவை' || w === 'இவை' || w === 'எவை') return 'neuter_pl';
  if (w === 'எல்லா' || w === 'அனைத்து' || w === 'அனைத்தும்') return 'neuter_pl';
  if (w === 'அது' || w === 'இது' || w === 'எது' || w === 'அஃது' || w === 'இஃது' || w === 'ஒவ்வொரு') return 'neuter_sg';
  if (NON_VERB_MALE_NOUNS.has(w)) return 'male';
  if (NON_VERB_FEMALE_NOUNS.has(w)) return 'female';
  if (w.endsWith('கள்') && w.length > 3) return 'neuter_pl';
  return null;
}

const NEUTER_SINGULAR_NOUNS = new Set([
  'காடு',
  'நாடு',
  'உலகம்',
  'பறவை',
  'மிருகம்',
  'விலங்கு',
  'மரம்',
  'நதி',
  'ஆறு',
  'குளம்',
  'கடல்',
  'மலை',
  'பூ',
  'மலர்',
  'காய்',
  'கனி',
  'பழம்',
  'இலை',
  'கிளை',
  'வேர்',
  'வீடு',
  'கல்',
  'நிலா',
  'சூரியன்',
  'வானம்',
  'மழை',
  'காற்று',
  'நாய்',
  'பூனை',
  'மாடு',
  'பசு',
  'குதிரை',
  'யானை',
  'சிங்கம்',
  'புலி',
  'மான்',
  'மீன்',
  'பாம்பு',
]);

const CASE_OR_MODIFIER_ENDINGS = [
  'க்காகவே',
  'க்காக',
  'ஆகவே',
  'உடன்',
  'ஓடு',
  'ஒடு',
  'உக்கு',
  'க்கு',
  'யின்',
  'னின்',
  'இல்',
  'ஆல்',
  'உடைய',
  'ஐ',
  'த்',
  'க்',
  'ச்',
  'ப்',
];

const NON_SUBJECT_MODIFIERS = new Set([
  'ஒரு',
  'ஓர்',
  'இரு',
  'பல',
  'சில',
  'வன',
  'ஆழ்ந்த',
  'தூங்காத',
  'பங்கு',
  'சோம்பல்',
  'பெருமூச்சு',
]);

function inferFiniteVerbGnp(token) {
  const w = String(token || '').trim();
  if (!w || w.length < 4) return null;
  if (NON_VERB_MALE_NOUNS.has(w) || NON_VERB_FEMALE_NOUNS.has(w)) return null;
  // எதிர்மறை வினைமுற்று (எ.கா: தெரிவதில்லை) ஒருமைக்கும் பன்மைக்கும் பொதுவானது
  if (w.endsWith('இல்லை') || w.endsWith('தில்லை') || w.endsWith('வதில்லை')) return null;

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
  if (
    w.endsWith('கின்றது') ||
    w.endsWith('கிறது') ||
    w.endsWith('ந்தது') ||
    w.endsWith('ட்டது') ||
    w.endsWith('ன்றது') ||
    w.endsWith('ியது') ||
    w.endsWith('யது')
  ) {
    return 'neuter_sg';
  }
  if (
    w.endsWith('கின்றன') ||
    w.endsWith('ன்றன') ||
    w.endsWith('ந்தன') ||
    w.endsWith('ட்டன') ||
    w.endsWith('றன') ||
    w.endsWith('தன') ||
    w.endsWith('வன') ||
    w.endsWith('பன')
  ) {
    return 'neuter_pl';
  }
  return null;
}

function inflectVerbToTarget(verb, targetGnp) {
  if (targetGnp === 'neuter_sg' || targetGnp === 'neuter_pl') {
    const neuterSuffixes = [
      { suffix: 'க்கின்றன', k: 'க்க', sg: 'க்கின்றது' },
      { suffix: 'கின்றன', k: 'க', sg: 'கின்றது' },
      { suffix: 'க்கின்றது', k: 'க்க', sg: 'க்கின்றது' },
      { suffix: 'கின்றது', k: 'க', sg: 'கின்றது' },
      { suffix: 'க்கிறது', k: 'க்க', sg: 'க்கிறது' },
      { suffix: 'கிறது', k: 'க', sg: 'கிறது' },
      { suffix: 'ந்தது', sg: 'ந்தது', pl: 'ந்தன' },
      { suffix: 'ந்தன', sg: 'ந்தது', pl: 'ந்தன' },
    ];
    for (const item of neuterSuffixes) {
      if (verb.endsWith(item.suffix)) {
        const base = verb.slice(0, -item.suffix.length);
        if (item.k) {
          return base + (targetGnp === 'neuter_pl' ? `${item.k}ின்றன` : item.sg);
        }
        return base + (targetGnp === 'neuter_pl' ? item.pl : item.sg);
      }
    }
    return verb;
  }

  const targetSuffixMap = {
    honorific_sg: 'ார்',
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

  const matraEndingMap = {
    honorific_sg: '\u0BBEர்',
    honorific_pl: '\u0BBEர்கள்',
    '1st_pl': '\u0BCBம்',
    '2nd_pl': '\u0BC0ர்கள்',
    '1st_sg': '\u0BC7ன்',
    '2nd_sg': '\u0BBEய்',
    male: '\u0BBEன்',
    female: '\u0BBEள்',
  };

  // Replace trailing person/number/gender ending (ான், ாள், ார், ேன், ோம், ாய், ீர்கள், ார்கள்)
  const endings = ['ார்கள்', 'ீர்கள்', 'ான்', 'ாள்', 'ார்', 'ேன்', 'ோம்', 'ாய்'];
  for (const end of endings) {
    if (verb.endsWith(end)) {
      return verb.slice(0, -end.length) + newEnding;
    }
  }

  // Replace neuter singular/plural ending (-அது / -அன) when subject is human/pronoun
  if (/(?:கின்றது|கிறது|ந்தது|ட்டது|ன்றது|யது)$/.test(verb)) {
    const stemWithInherentA = verb.slice(0, -2); // strips 'து' (த + ு)
    return stemWithInherentA + (matraEndingMap[targetGnp] || '');
  }
  if (/(?:கின்றன|ந்தன|ட்டன|ன்றன)$/.test(verb)) {
    const stemWithInherentA = verb.slice(0, -1); // strips 'ன'
    return stemWithInherentA + (matraEndingMap[targetGnp] || '');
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

    // Check 'ஒவ்வொரு' + plural noun (e.g., ஒவ்வொரு விலங்குகளுக்கும் -> ஒவ்வொரு விலங்குக்கும்)
    for (let i = 0; i < tokens.length - 1; i += 1) {
      if (tokens[i].word === 'ஒவ்வொரு') {
        const nextTok = tokens[i + 1];
        const nw = nextTok.word;
        let singularNoun = '';
        if (nw.endsWith('களுக்கும்')) {
          singularNoun = nw.slice(0, -'களுக்கும்'.length) + 'க்கும்';
        } else if (nw.endsWith('களுக்காகவே')) {
          singularNoun = nw.slice(0, -'களுக்காகவே'.length) + 'க்காகவே';
        } else if (nw.endsWith('களுக்காக')) {
          singularNoun = nw.slice(0, -'களுக்காக'.length) + 'க்காக';
        } else if (nw.endsWith('கள்') && !nw.endsWith('ர்கள்') && !nw.endsWith('மார்கள்')) {
          singularNoun = nw.slice(0, -'கள்'.length);
        }
        if (singularNoun && singularNoun !== nw) {
          issues.push({
            start: nextTok.start,
            end: nextTok.end,
            original: nw,
            suggestion: singularNoun,
            category: 'subject_verb_agreement',
            confidence: 0.94,
            explanation: `'ஒவ்வொரு' என்பது தனித்தனி ஒன்றைக் குறிக்கும் ஒருமைச் சொல்; எனவே '${nw}' என்பது '${singularNoun}' என ஒருமையில் வர வேண்டும்.`,
            auto_apply: false,
            source_engine: 'subject_verb_checker',
            rule_id: 'GR_AGREE_01',
          });
        }
      }
    }

    // Look for an explicit subject and the clause-final finite verb
    const verbTok = tokens[tokens.length - 1];
    const verbGnp = inferFiniteVerbGnp(verbTok.word);
    if (!verbGnp) continue;

    let subjectTok = null;
    let subjectGnp = null;
    const isNeuterVerb = verbGnp === 'neuter_sg' || verbGnp === 'neuter_pl';
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const w = tokens[i].word;
      let gnp = inferSubjectGnp(w);
      if (!gnp && isNeuterVerb && NEUTER_SINGULAR_NOUNS.has(w)) {
        gnp = 'neuter_sg';
      }
      if (gnp) {
        subjectTok = tokens[i];
        subjectGnp = gnp;
        break;
      }
    }

    if (!subjectTok && isNeuterVerb) {
      for (let i = 0; i < tokens.length - 1; i += 1) {
        const w = tokens[i].word;
        if (
          w.length >= 2 &&
          !NON_SUBJECT_MODIFIERS.has(w) &&
          !NON_VERB_MALE_NOUNS.has(w) &&
          !NON_VERB_FEMALE_NOUNS.has(w) &&
          !CASE_OR_MODIFIER_ENDINGS.some((suf) => w.endsWith(suf))
        ) {
          subjectTok = tokens[i];
          subjectGnp = 'neuter_sg';
          break;
        }
      }
    }

    if (!subjectTok || !subjectGnp || subjectGnp === verbGnp) continue;
    // Allow human subject + neuter finite verb correction (e.g., அவர் ... சென்றது -> சென்றார்),
    // but do not cross-inflect neuter subject + human verb unless explicitly handled.
    const isNeuterSubject = subjectGnp === 'neuter_sg' || subjectGnp === 'neuter_pl';
    if (isNeuterSubject && !isNeuterVerb) continue;

    const suggestion = inflectVerbToTarget(verbTok.word, subjectGnp);
    if (!suggestion || suggestion === verbTok.word) continue;

    issues.push({
      start: verbTok.start,
      end: verbTok.end,
      original: verbTok.word,
      suggestion,
      category: 'subject_verb_agreement',
      confidence: 0.92,
      explanation: isNeuterVerb
        ? `'${subjectTok.word}' என்ற ${subjectGnp === 'neuter_pl' ? 'அஃறிணைப் பன்மை' : 'அஃறிணை ஒருமை'} எழுவாய்க்குப் பின் '${verbTok.word}' என்பது '${suggestion}' என முடிய வேண்டும்.`
        : `'${subjectTok.word}' என்ற பன்மை/இட எழுவாய்க்குப் பின் '${verbTok.word}' என்பது '${suggestion}' என முடிய வேண்டும்.`,
      auto_apply: false,
      source_engine: 'subject_verb_checker',
      rule_id: isNeuterVerb ? 'GR_AGREE_01' : 'verb_agreement',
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

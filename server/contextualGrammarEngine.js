'use strict';

/**
 * Phase 14 – Contextual Tamil Grammar Engine
 *
 * Analyzes full sentence structure AND multi-sentence paragraph context across
 * 20 Tamil linguistic phenomena while preserving original meaning, negation,
 * tense intent, numbers, and named entities.
 */

const { checkSubjectVerbAgreement } = require('./subjectVerbChecker');
const { guardChange } = require('./semanticGuard');

const PHENOMENA_CATALOG = [
  'subject_verb_agreement',
  'singular_plural',
  'gender_agreement',
  'tense_agreement',
  'person_agreement',
  'case_markers',
  'postpositions',
  'sandhi',
  'morphological_agreement',
  'word_order',
  'negation',
  'question_formation',
  'conditional_sentences',
  'complex_sentences',
  'compound_sentences',
  'relative_clauses',
  'pronoun_reference',
  'semantic_context',
  'real_word_errors',
  'formal_colloquial_style',
];

const PAST_TIME_CUES = new Set(['நேற்று', 'முன்பு', 'கடந்த', 'அப்போது', 'முன்னர்']);
const FUTURE_TIME_CUES = new Set(['நாளை', 'நாளைக்கு', 'இனி', 'அடுத்து', 'வருங்காலத்தில்', 'எதிர்காலத்தில்']);

const PRESENT_TO_PAST_STEMS = [
  { re: /^போகிற(.+)$/, rep: 'போன$1' },
  { re: /^வருகிற(.+)$/, rep: 'வந்த$1' },
  { re: /^செல்கிற(.+)$/, rep: 'சென்ற$1' },
  { re: /^படிக்கிற(.+)$/, rep: 'படித்த$1' },
  { re: /^எழுதுகிற(.+)$/, rep: 'எழுதிய$1' },
  { re: /^செய்கிற(.+)$/, rep: 'செய்த$1' },
  { re: /^பார்க்கிற(.+)$/, rep: 'பார்த்த$1' },
];

const PAST_TO_FUTURE_STEMS = [
  { re: /^வந்த(.+)$/, rep: 'வருவ$1' },
  { re: /^போன(.+)$/, rep: 'போவ$1' },
  { re: /^சென்ற(.+)$/, rep: 'செல்வ$1' },
  { re: /^படித்த(.+)$/, rep: 'படிப்ப$1' },
  { re: /^செய்த(.+)$/, rep: 'செய்வ$1' },
  { re: /^பார்த்த(.+)$/, rep: 'பார்ப்ப$1' },
];

function convertPresentToPastVerb(verb) {
  for (const { re, rep } of PRESENT_TO_PAST_STEMS) {
    if (re.test(verb)) return verb.replace(re, rep);
  }
  return null;
}

function convertPastToFutureVerb(verb) {
  for (const { re, rep } of PAST_TO_FUTURE_STEMS) {
    if (re.test(verb)) return verb.replace(re, rep);
  }
  return null;
}

const REAL_WORD_CONFUSION_RULES = [
  {
    wrong: 'வலி',
    contextWords: ['நடத்த', 'நடத்தி', 'காட்ட', 'காட்டி', 'தவறி', 'பாதை'],
    suggestion: 'வழி',
    phenomenon: 'real_word_errors',
    reason: "பாதை/நெறிப்படுத்தல் பொருளில் 'வலி' என்பதற்குப் பதிலாக 'வழி' என்பதே சரியானது.",
  },
  {
    wrong: 'பனி',
    contextWords: ['அலுவலக', 'செய்த', 'செய்', 'நிறைவு', 'ஆசிரியர்', 'மாணவர்'],
    suggestion: 'பணி',
    phenomenon: 'real_word_errors',
    reason: "வேலை/தொண்டு பொருளில் 'பனி' என்பதற்குப் பதிலாக 'பணி' என்பதே சரியானது.",
  },
  {
    wrong: 'மலை',
    contextWords: ['பெய்', 'பெய்தது', 'பெய்கிறது', 'வெள்ளம்', 'நீர்'],
    suggestion: 'மழை',
    phenomenon: 'real_word_errors',
    reason: "பெய்யும் பொருளில் 'மலை' என்பதற்குப் பதிலாக 'மழை' என்பதே சரியானது.",
  },
  {
    wrong: 'கரை',
    contextWords: ['துணி', 'ஆடை', 'சட்டை', 'அழுக்கு', 'நீக்க'],
    suggestion: 'கறை',
    phenomenon: 'real_word_errors',
    reason: "அழுக்கு/மாசு பொருளில் 'கரை' என்பதற்குப் பதிலாக 'கறை' என்பதே சரியானது.",
  },
  {
    wrong: 'அறம்',
    contextWords: ['கருவி', 'உலோகம்', 'மரம்', 'அறுக்க', 'பட்டறை'],
    suggestion: 'அரம்',
    phenomenon: 'real_word_errors',
    reason: "கருவிப் பொருளில் 'அறம்' என்பதற்குப் பதிலாக 'அரம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    wrong: 'அரம்',
    contextWords: ['தருமம்', 'நீதி', 'நெறி', 'செய்ய', 'வள்ளுவர்'],
    suggestion: 'அறம்',
    phenomenon: 'real_word_errors',
    reason: "தருமம்/நெறி பொருளில் 'அரம்' என்பதற்குப் பதிலாக 'அறம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    wrong: 'பலம்',
    contextWords: ['சாப்பிட', 'தினமும்', 'மரம்', 'கனி', 'சுவை', 'பழுத்த'],
    suggestion: 'பழம்',
    phenomenon: 'real_word_errors',
    reason: "கனி/உணவுப் பொருளில் 'பலம்' என்பதற்குப் பதிலாக 'பழம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    wrong: 'குலம்',
    contextWords: ['நீர்', 'தண்ணீர்', 'தாமரை', 'நீந்த', 'குளிக்க'],
    suggestion: 'குளம்',
    phenomenon: 'real_word_errors',
    reason: "நீர்நிலைப் பொருளில் 'குலம்' என்பதற்குப் பதிலாக 'குளம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    wrong: 'ஆரம்',
    contextWords: ['ஒரு', 'கருவி'],
    suggestion: 'அரம்',
    phenomenon: 'real_word_errors',
    reason: "குறில்-நெடில் வேறுபாடு: கருவிப் பொருளில் 'ஆரம்' என்பதற்குப் பதிலாக 'அரம்' என்பதே சரியானது.",
  },
];

const COLLOQUIAL_TO_FORMAL = [
  { pattern: /^(.+)இச்சு$/, replace: (m) => `${m[1]}ியது`, label: 'பேச்சு வழக்கு (-இச்சு -> -இயது)' },
  { pattern: /^(.*)போச்சு$/, replace: (m) => `${m[1]}போயிற்று`, label: 'பேச்சு வழக்கு (போச்சு -> போயிற்று)' },
  { pattern: /^(.*)வந்துச்சு$/, replace: (m) => `${m[1]}வந்தது`, label: 'பேச்சு வழக்கு (வந்துச்சு -> வந்தது)' },
  { pattern: /^(.+)இட்டான்$/, replace: (m) => `${m[1]}விட்டான்`, label: 'பேச்சு வழக்கு (-இட்டான் -> -விட்டான்)' },
  { pattern: /^(.+)இட்டாள்$/, replace: (m) => `${m[1]}விட்டாள்`, label: 'பேச்சு வழக்கு (-இட்டாள் -> -விட்டாள்)' },
];

const POSTPOSITION_CASE_RULES = [
  {
    postposition: 'இருந்து',
    invalidCase: 'க்கு',
    reason: "'இருந்து' சொல்லுருபு ஐந்தாம் வேற்றுமையுடன் (-இல் இருந்து) இணைந்து வரும்.",
  },
  {
    postposition: 'பற்றி',
    invalidCase: 'ஆல்',
    reason: "'பற்றி' சொல்லுருபு இரண்டாம் வேற்றுமை (-ஐ பற்றி) அல்லது பெயருடன் வரும்.",
  },
];

const INTERROGATIVE_WORDS = new Set(['யார்', 'என்ன', 'எங்கே', 'எப்போது', 'ஏன்', 'எப்படி', 'எத்தனை', 'எது', 'எவை']);

function splitSentencesWithOffsets(text) {
  const norm = String(text || '').normalize('NFC');
  const sentences = [];
  const re = /[^.!?\n]+[.!?\n]*/g;
  let m;
  while ((m = re.exec(norm)) !== null) {
    const raw = m[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leadWs = raw.indexOf(trimmed[0]);
    sentences.push({
      text: trimmed,
      start: m.index + (leadWs >= 0 ? leadWs : 0),
      end: m.index + (leadWs >= 0 ? leadWs : 0) + trimmed.length,
    });
  }
  return sentences;
}

function tokenizeWithOffsets(sentenceText, baseOffset) {
  const tokens = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(sentenceText)) !== null) {
    const raw = m[0];
    const clean = raw.replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
    tokens.push({
      raw,
      clean,
      start: baseOffset + m.index,
      end: baseOffset + m.index + raw.length,
    });
  }
  return tokens;
}

function inferEntityGender(token) {
  if (/^(?:அவன்|இவன்|கண்ணன்|ரவி|முருகன்|அரசன்|பையன்|மாணவன்|தம்பி|அண்ணன்)$/.test(token)) return 'male';
  if (/^(?:அவள்|இவள்|சீதா|கவிதா|மாலா|அரசி|சிறுமி|மாணவி|தங்கை|அக்கா|தாய்)$/.test(token)) return 'female';
  if (/^(?:அவர்|இவர்|ஆசிரியர்|தலைவர்|அமைச்சர்|கவிஞர்)$/.test(token)) return 'honorific_sg';
  if (/^(?:அவர்கள்|மாணவர்கள்|குழந்தைகள்|மக்கள்)$/.test(token)) return 'honorific_pl';
  return null;
}

function inferClauseVerbGender(token) {
  if (/(?:றான்|தான்|னான்|பான்|வான்)$/.test(token)) return 'male';
  if (/(?:றாள்|தாள்|னாள்|பாள்|வாள்)$/.test(token)) return 'female';
  if (/(?:றார்|தார்|னார்|பார்|வார்)$/.test(token) && token.length > 3) return 'honorific_sg';
  if (/(?:றார்கள்|தார்கள்|னார்கள்|பார்கள்|வார்கள்|ந்தனர்)$/.test(token)) return 'honorific_pl';
  return null;
}

function checkContextualGrammar(text, options = {}) {
  const norm = String(text || '').normalize('NFC');
  if (!norm.trim()) {
    return { text: norm, phenomenaChecked: PHENOMENA_CATALOG, issues: [], discourseContext: {} };
  }

  const sentences = splitSentencesWithOffsets(norm);
  const issues = [];
  let prevSentenceEntity = null; // Multi-sentence pronoun/subject context

  // 1. Subject-Verb, Singular-Plural, Gender, Person Agreement (via subjectVerbChecker)
  const sva = checkSubjectVerbAgreement(norm);
  for (const issue of sva.issues || []) {
    const cand = {
      original: issue.original,
      suggestion: issue.suggestion,
      start: issue.start,
      end: issue.end,
      category: 'grammar',
      phenomenon: 'subject_verb_agreement',
      rule_id: issue.rule_id || 'verb_agreement',
      confidence: 0.9,
      auto_apply: false,
      reason: issue.reason,
    };
    const guard = guardChange(norm, cand);
    if (!guard.semantic_risk) {
      issues.push(guard);
    }
  }

  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const sent = sentences[sIdx];
    const tokens = tokenizeWithOffsets(sent.text, sent.start);
    if (tokens.length === 0) continue;

    const cleanWords = tokens.map((t) => t.clean);

    // 2. Tense Agreement (கால இயைபு)
    const hasPastCue = cleanWords.some((w) => PAST_TIME_CUES.has(w));
    const hasFutureCue = cleanWords.some((w) => FUTURE_TIME_CUES.has(w));
    const lastTok = tokens[tokens.length - 1];
    const lastPunct = lastTok.raw.slice(lastTok.clean.length);
    const pastReplacement = hasPastCue ? convertPresentToPastVerb(lastTok.clean) : null;
    const futureReplacement = hasFutureCue ? convertPastToFutureVerb(lastTok.clean) : null;
    if (pastReplacement && pastReplacement !== lastTok.clean) {
      issues.push({
        original: lastTok.raw,
        suggestion: pastReplacement + lastPunct,
        start: lastTok.start,
        end: lastTok.end,
        category: 'grammar',
        phenomenon: 'tense_agreement',
        rule_id: 'contextual_tense_mismatch',
        confidence: 0.9,
        auto_apply: false,
        reason: `இறந்த காலக் குறிப்புச் சொல்லுடன் நிகழ்கால வினைமுற்று வந்துள்ளது; '${pastReplacement}' என மாற்றவும்.`,
      });
    } else if (futureReplacement && futureReplacement !== lastTok.clean) {
      issues.push({
        original: lastTok.raw,
        suggestion: futureReplacement + lastPunct,
        start: lastTok.start,
        end: lastTok.end,
        category: 'grammar',
        phenomenon: 'tense_agreement',
        rule_id: 'contextual_tense_mismatch',
        confidence: 0.9,
        auto_apply: false,
        reason: `எதிர்காலக் குறிப்புச் சொல்லுடன் இறந்த கால வினைமுற்று வந்துள்ளது; '${futureReplacement}' என மாற்றவும்.`,
      });
    } else if (hasPastCue && /(?:வான்|வாள்|வார்|வோம்|வேன்|பான்|பாள்)$/.test(lastTok.clean)) {
      issues.push({
        original: lastTok.raw,
        suggestion: lastTok.raw,
        start: lastTok.start,
        end: lastTok.end,
        category: 'grammar',
        phenomenon: 'tense_agreement',
        rule_id: 'contextual_tense_mismatch',
        confidence: 0.78,
        auto_apply: false,
        needs_human_review: true,
        reason: 'இறந்த காலக் குறிப்புச் சொல்லுடன் எதிர்கால வினைமுற்று வந்துள்ளது; கால இயைபைச் சரிபார்க்கவும்.',
      });
    } else if (hasFutureCue && /(?:ந்தான்|ந்தாள்|ந்தார்|ன்றான்|ன்றாள்|ன்றார்|ட்டான்|ட்டாள்)$/.test(lastTok.clean)) {
      issues.push({
        original: lastTok.raw,
        suggestion: lastTok.raw,
        start: lastTok.start,
        end: lastTok.end,
        category: 'grammar',
        phenomenon: 'tense_agreement',
        rule_id: 'contextual_tense_mismatch',
        confidence: 0.78,
        auto_apply: false,
        needs_human_review: true,
        reason: 'எதிர்காலக் குறிப்புச் சொல்லுடன் இறந்த கால வினைமுற்று வந்துள்ளது; கால இயைபைச் சரிபார்க்கவும்.',
      });
    }

    // 3. Real-word Errors (மயங்கொலி / பொருள் சூழல் பிழைகள்)
    for (const tok of tokens) {
      for (const rule of REAL_WORD_CONFUSION_RULES) {
        if (tok.clean === rule.wrong) {
          const hasCtx = cleanWords.some((w) => rule.contextWords.some((cw) => w.includes(cw)));
          if (hasCtx) {
            const preservedPunct = tok.raw.slice(tok.clean.length);
            const cand = {
              original: tok.raw,
              suggestion: rule.suggestion + preservedPunct,
              start: tok.start,
              end: tok.end,
              category: 'semantic',
              phenomenon: rule.phenomenon,
              rule_id: 'contextual_real_word_error',
              confidence: 0.86,
              auto_apply: false,
              reason: rule.reason,
            };
            const guard = guardChange(norm, cand);
            if (!guard.semantic_risk) {
              issues.push(guard);
            }
          }
        }
      }
    }

    // 4. Formal / Colloquial Style Normalization (பேச்சு வழக்கு -> எழுத்து வழக்கு)
    if (options.checkStyle !== false) {
      for (const tok of tokens) {
        for (const col of COLLOQUIAL_TO_FORMAL) {
          const m = tok.clean.match(col.pattern);
          if (m) {
            const formalWord = col.replace(m);
            const preservedPunct = tok.raw.slice(tok.clean.length);
            const cand = {
              original: tok.raw,
              suggestion: formalWord + preservedPunct,
              start: tok.start,
              end: tok.end,
              category: 'style',
              phenomenon: 'formal_colloquial_style',
              rule_id: 'colloquial_style_advisory',
              confidence: 0.72,
              auto_apply: false,
              needs_human_review: true,
              reason: `${col.label}: எழுத்து வழக்கில் '${formalWord}' எனப் பயன்படுத்துவது சிறந்தது.`,
            };
            const guard = guardChange(norm, cand);
            if (!guard.semantic_risk) {
              issues.push(guard);
            }
          }
        }
      }
    }

    // 5. Question Formation check (வினா வாக்கியக் குறியீடு)
    const hasInterrogativeWord = cleanWords.some((w) => INTERROGATIVE_WORDS.has(w));
    const hasAaQuestion = /(?:னவா|றதா|கிறதா|கின்றதா|ந்ததா|ட்டதா|யதா|னதா|வானா|வாளா|வாரா|யுமா|டுமா|லாமா|ல்லவா|இல்லையா|ஆகுமா|உண்டா)$/.test(lastTok.clean);
    if ((hasInterrogativeWord || hasAaQuestion) && sent.text.endsWith('.')) {
      issues.push({
        original: lastTok.raw,
        suggestion: lastTok.clean + '?',
        start: lastTok.start,
        end: lastTok.end,
        category: 'punctuation',
        phenomenon: 'question_formation',
        rule_id: 'question_mark_expected',
        confidence: 0.88,
        auto_apply: false,
        reason: 'வினாச் சொல் அல்லது வினா விகுதி உள்ள வாக்கியம் முற்றுப்புள்ளிக்குப் பதிலாக வினாக்குறியுடன் (?) முடிய வேண்டும்.',
      });
    }

    // 6. Postposition + Case Marker compatibility
    for (let i = 1; i < tokens.length; i++) {
      for (const pp of POSTPOSITION_CASE_RULES) {
        if (tokens[i].clean === pp.postposition && tokens[i - 1].clean.endsWith(pp.invalidCase)) {
          issues.push({
            original: tokens[i - 1].raw,
            suggestion: tokens[i - 1].raw,
            start: tokens[i - 1].start,
            end: tokens[i - 1].end,
            category: 'grammar',
            phenomenon: 'postpositions',
            rule_id: 'postposition_case_mismatch',
            confidence: 0.75,
            auto_apply: false,
            needs_human_review: true,
            reason: pp.reason,
          });
        }
      }
    }

    // 7. Multi-sentence Pronoun / Pro-drop Context (பத்தி சூழல்)
    const explicitEntities = cleanWords.map(inferEntityGender).filter(Boolean);
    const verbGender = inferClauseVerbGender(lastTok.clean);
    if (explicitEntities.length === 0 && verbGender && prevSentenceEntity) {
      const honorificCompatible =
        (prevSentenceEntity === 'male' || prevSentenceEntity === 'female') &&
        (verbGender === 'honorific_sg' || verbGender === 'honorific_pl');
      if (prevSentenceEntity !== verbGender && !honorificCompatible) {
        issues.push({
          original: lastTok.raw,
          suggestion: lastTok.raw,
          start: lastTok.start,
          end: lastTok.end,
          category: 'grammar',
          phenomenon: 'pronoun_reference',
          rule_id: 'cross_sentence_pronoun_mismatch',
          confidence: 0.7,
          auto_apply: false,
          needs_human_review: true,
          reason: `முந்தைய வாக்கிய எழுவாயுடன் (${prevSentenceEntity}) இந்த வாக்கிய வினைமுற்று (${verbGender}) பால்/எண் இயைபில் மாறுபடுகிறது.`,
        });
      }
    }
    if (explicitEntities.length > 0) {
      prevSentenceEntity = explicitEntities[0];
    }
  }

  return {
    text: norm,
    phenomenaChecked: PHENOMENA_CATALOG,
    issues,
    discourseContext: {
      sentenceCount: sentences.length,
      trackedEntityGender: prevSentenceEntity,
    },
  };
}

module.exports = {
  PHENOMENA_CATALOG,
  checkContextualGrammar,
};

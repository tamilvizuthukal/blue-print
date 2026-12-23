'use strict';

/**
 * Contextual Thinking & Neuro-Symbolic Arbitration Engine
 *
 * Implements multi-step contextual reasoning ("சிந்தனை செய்து திருத்தும் தன்மை"):
 * 1. Register / Diglossia detection (formal prose vs quoted dialogue vs colloquial)
 * 2. Context-window collocation scoring for Mayangoli (ல/ள/ழ, ர/ற, ந/ன/ண) & Kuril-Nedil
 * 3. Morphological compatibility & TamilSpell error-code tagging
 * 4. Learned-rule evaluation (approved rules from DB / self-learning engine)
 * 5. Neuro-symbolic arbitration with structured `reasoning_trace`
 */

const morph = require('./morphologicalAnalyzer');

// Expanded bidirectional confusion sets with positive & negative context cues
const CONTEXTUAL_CONFUSION_PAIRS = [
  {
    a: 'குளம்', b: 'குலம்', errorCode: 'RWE_M',
    cuesA: ['நீர்', 'தண்ணீர்', 'தாமரை', 'நீந்த', 'குளிக்க', 'மீன்', 'ஏரி', 'வெட்ட'],
    cuesB: ['சாதி', 'மதம்', 'வம்சம்', 'குடும்ப', 'பிறந்த', 'தெய்வம்', 'உயர்', 'கீழ்'],
    reasonA: "நீர்நிலைச் சூழலில் 'குலம்' என்பதற்குப் பதிலாக 'குளம்' என்பதே பொருத்தமானது (மயங்கொலி).",
    reasonB: "மரபு/குடும்பச் சூழலில் 'குளம்' என்பதற்குப் பதிலாக 'குலம்' என்பதே பொருத்தமானது (மயங்கொலி).",
  },
  {
    a: 'மரம்', b: 'மறம்', errorCode: 'RWE_M',
    cuesA: ['கிளை', 'இலை', 'வேர்', 'பழம்', 'காடு', 'நட', 'வெட்ட', 'நிழல்', 'பூ'],
    cuesB: ['வீரம்', 'போர்', 'தைரியம்', 'அறம்', 'சீற்றம்', 'புறநானூறு'],
    reasonA: "தாவர/இயற்கைச் சூழலில் 'மறம்' என்பதற்குப் பதிலாக 'மரம்' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "வீரம்/போர்ச் சூழலில் 'மரம்' என்பதற்குப் பதிலாக 'மறம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'பழம்', b: 'பலம்', errorCode: 'RWE_M',
    cuesA: ['சாப்பிட', 'சாப்பிட்டான்', 'சாப்பிட்டாள்', 'தினமும்', 'சுவை', 'பழுத்த', 'மா', 'வாழை', 'கனி'],
    cuesB: ['உடல்', 'மன', 'வலிமை', 'படை', 'சக்தி', 'எடை', 'குறை'],
    reasonA: "உணவு/கனிச் சூழலில் 'பலம்' என்பதற்குப் பதிலாக 'பழம்' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "வலிமை/சக்திச் சூழலில் 'பழம்' என்பதற்குப் பதிலாக 'பலம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'வழி', b: 'வலி', errorCode: 'RWE_M',
    cuesA: ['நடத்த', 'நடத்தி', 'காட்ட', 'காட்டி', 'தவறி', 'பாதை', 'சாலை', 'செல்ல', 'தேட'],
    cuesB: ['உடல்', 'தலை', 'வயிறு', 'கால்', 'மருந்து', 'தாங்க', 'நோவு'],
    reasonA: "பாதை/நெறிச் சூழலில் 'வலி' என்பதற்குப் பதிலாக 'வழி' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "உடல் வேதனைச் சூழலில் 'வழி' என்பதற்குப் பதிலாக 'வலி' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'பணி', b: 'பனி', errorCode: 'RWE_M',
    cuesA: ['அலுவலக', 'செய்த', 'செய்', 'நிறைவு', 'ஆசிரியர்', 'மாணவர்', 'வேலை', 'தொண்டு'],
    cuesB: ['குளிர்', 'மழை', 'காலை', 'மலை', 'உறை', 'வெண்'],
    reasonA: "வேலை/தொண்டுச் சூழலில் 'பனி' என்பதற்குப் பதிலாக 'பணி' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "குளிர்/இயற்கைச் சூழலில் 'பணி' என்பதற்குப் பதிலாக 'பனி' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'மழை', b: 'மலை', errorCode: 'RWE_M',
    cuesA: ['பெய்', 'பெய்தது', 'பெய்கிறது', 'வெள்ளம்', 'மேகம்', 'குடை', 'நனை'],
    cuesB: ['ஏற', 'உச்சி', 'சிகரம்', 'குகை', 'அருவி', 'உயர்ந்த', 'கல்'],
    reasonA: "பெய்யும் நீர்ச்சூழலில் 'மலை' என்பதற்குப் பதிலாக 'மழை' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "உயரம்/சிகரச் சூழலில் 'மழை' என்பதற்குப் பதிலாக 'மலை' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'கறை', b: 'கரை', errorCode: 'RWE_M',
    cuesA: ['துணி', 'ஆடை', 'சட்டை', 'அழுக்கு', 'நீக்க', 'படிந்த', 'சோப்பு'],
    cuesB: ['கடல்', 'ஆறு', 'குளம்', 'ஓரம்', 'நதி', 'மணல்', 'அலை'],
    reasonA: "அழுக்கு/மாசுச் சூழலில் 'கரை' என்பதற்குப் பதிலாக 'கறை' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "நீர்நிலை ஓரச் சூழலில் 'கறை' என்பதற்குப் பதிலாக 'கரை' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'அறம்', b: 'அரம்', errorCode: 'RWE_M',
    cuesA: ['தருமம்', 'நீதி', 'நெறி', 'செய்ய', 'வள்ளுவர்', 'குறள்', 'பொருள்', 'இன்பம்'],
    cuesB: ['கருவி', 'உலோகம்', 'மரம்', 'அறுக்க', 'பட்டறை', 'கூர்மை'],
    reasonA: "நீதி/நெறிச் சூழலில் 'அரம்' என்பதற்குப் பதிலாக 'அறம்' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "கருவி/பட்டறைச் சூழலில் 'அறம்' என்பதற்குப் பதிலாக 'அரம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'பாடம்', b: 'படம்', errorCode: 'RWE_KN',
    cuesA: ['படி', 'படித்தான்', 'படித்தாள்', 'ஆசிரியர்', 'பள்ளி', 'தேர்வு', 'புத்தகம்', 'கற்பி'],
    cuesB: ['வரை', 'வரைந்தான்', 'ஓவியம்', 'புகை', 'திரை', 'பார்', 'வண்ண'],
    reasonA: "குறில்-நெடில் வேறுபாடு: கல்விச் சூழலில் 'படம்' என்பதற்குப் பதிலாக 'பாடம்' என்பதே சரியானது.",
    reasonB: "குறில்-நெடில் வேறுபாடு: காட்சி/ஓவியச் சூழலில் 'பாடம்' என்பதற்குப் பதிலாக 'படம்' என்பதே சரியானது.",
  },
  {
    a: 'சாரம்', b: 'சரம்', errorCode: 'RWE_KN',
    cuesA: ['கட்டுரை', 'கருத்து', 'பழ', 'உணவு', 'சத்து', 'முக்கிய'],
    cuesB: ['பூ', 'மாலை', 'தொடுத்த', 'வட', 'மணி'],
    reasonA: "குறில்-நெடில் வேறுபாடு: கருத்து/சத்துச் சூழலில் 'சரம்' என்பதற்குப் பதிலாக 'சாரம்' என்பதே சரியானது.",
    reasonB: "குறில்-நெடில் வேறுபாடு: மாலை/பூச் சூழலில் 'சாரம்' என்பதற்குப் பதிலாக 'சரம்' என்பதே சரியானது.",
  },
  {
    a: 'மணம்', b: 'மனம்', errorCode: 'RWE_M',
    cuesA: ['பூ', 'மலர்', 'வாசனை', 'வீசும்', 'கமழும்', 'திருமணம்'],
    cuesB: ['சிந்தனை', 'நினை', 'துன்பம்', 'மகிழ்ச்சி', 'அமைதி', 'உள்ளம்'],
    reasonA: "வாசனை/மலர்ச்சூழலில் 'மனம்' என்பதற்குப் பதிலாக 'மணம்' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "உள்ளம்/எண்ணச் சூழலில் 'மணம்' என்பதற்குப் பதிலாக 'மனம்' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'பறந்தன', b: 'பரந்தன', errorCode: 'RWE_M',
    cuesA: ['வானத்தில்', 'வானம்', 'பறவை', 'பறவைகள்', 'சிறகு', 'காற்றில்', 'பட்டம்', 'விமானம்'],
    cuesB: ['நீர்', 'வெள்ளம்', 'கடல்', 'இருள்', 'நோய்', 'செய்தி', 'எங்கும்'],
    reasonA: "வானம்/பறவைச் சூழலில் 'பரந்தன' என்பதற்குப் பதிலாக 'பறந்தன' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "பரவல்/நீர்ச்சூழலில் 'பறந்தன' என்பதற்குப் பதிலாக 'பரந்தன' என்பதே சரியானது (மயங்கொலி).",
  },
  {
    a: 'மண்', b: 'மனம்', errorCode: 'RWE_M',
    cuesA: ['சரிந்தது', 'கரையோர', 'ஆற்றில்', 'வெள்ளம்', 'தோண்ட', 'விவசாயம்', 'மலை'],
    cuesB: ['சிந்தனை', 'நினை', 'துன்பம்', 'மகிழ்ச்சி', 'அமைதி', 'உள்ளம்', 'கவலை'],
    reasonA: "நிலம்/கரைச் சரிவுச் சூழலில் 'மனம்' என்பதற்குப் பதிலாக 'மண்' என்பதே சரியானது (மயங்கொலி).",
    reasonB: "உள்ளம்/எண்ணச் சூழலில் 'மண்' என்பதற்குப் பதிலாக 'மனம்' என்பதே சரியானது (மயங்கொலி).",
  },
];

const COLLOQUIAL_MARKERS = ['சொல்றான்', 'சொல்றாள்', 'போறான்', 'வந்தான்னு', 'இருக்குது', 'பண்றான்', 'ஆச்சு', 'போச்சு'];

// Module 1 Phonotactic cluster rules: ன்ட->ண்ட, ண்ற->ன்ற, ன்த->ந்த, ம்க->ங்க, ம்ச->ஞ்ச, ம்த->ந்த
const PHONOTACTIC_CLUSTER_RULES = [
  {
    regex: /ன்(ட(?:\u0BC6\u0BBE|\u0BC7\u0BBE|\u0BC6\u0BD7|[\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCD\u0BD7])?)/g,
    replace: 'ண்$1',
    ruleId: 'phono_nd_to_nnd',
    explanation: "தமிழ் இலக்கணப் (மயங்கொலி மற்றும் புணர்ச்சி) விதிப்படி, டகர வர்க்க எழுத்துக்களான ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ ஆகியவற்றிற்கு முன்னால் எப்போதும் மூச்சுச் சுழியான டண்ணகரம் (ண்) மட்டுமே வரும்; ரன்னகரம் (ன்) வராது (எ.கா: மாட்டிக்கொன்டேன் → மாட்டிக்கொண்டேன், கன்டேன் → கண்டேன், உன்டேன் → உண்டேன், நன்டு → நண்டு, வன்டு → வண்டு, தொன்டை → தொண்டை).",
  },
  {
    regex: /ண்(ற[\u0BBE-\u0BCD\u0BD7]?)/g,
    replace: 'ன்$1',
    ruleId: 'phono_nr_to_nnr',
    explanation: "'ண்' எழுத்தைத் தொடர்ந்து 'ற' வரிசை வராது; 'ன்' இடம்பெற வேண்டும் (எ.கா: செண்றான் → சென்றான்).",
  },
  {
    regex: /ன்(த[\u0BBE-\u0BCD\u0BD7]?)/g,
    replace: 'ந்$1',
    ruleId: 'phono_nt_to_ndh',
    explanation: "'ன்' எழுத்தைத் தொடர்ந்து 'த' வரிசை வராது; 'ந்' இடம்பெற வேண்டும் (எ.கா: வன்தான் → வந்தான்).",
  },
  {
    regex: /ம்(க[\u0BBE-\u0BCD\u0BD7]?)/g,
    replace: 'ங்$1',
    ruleId: 'phono_mk_to_ngk',
    explanation: "'ம்' எழுத்தைத் தொடர்ந்து 'க' வரும்போது 'ங்' ஆகத் திரியும் (எ.கா: மரம்கள் → மரங்கள்).",
  },
  {
    regex: /ம்(ச[\u0BBE-\u0BCD\u0BD7]?)/g,
    replace: 'ஞ்$1',
    ruleId: 'phono_mc_to_njc',
    explanation: "'ம்' எழுத்தைத் தொடர்ந்து 'ச' வரும்போது 'ஞ்' ஆகத் திரியும்.",
  },
  {
    regex: /ம்(த[\u0BBE-\u0BCD\u0BD7]?)/g,
    replace: 'ந்$1',
    ruleId: 'phono_mt_to_ndh',
    explanation: "'ம்' எழுத்தைத் தொடர்ந்து 'த' வரும்போது 'ந்' ஆகத் திரியும்.",
  },
  {
    regex: /(ண்ட|ன்ற|ந்த|த்த|ட்ட|ய்த|கிற|கின்ற)ேண்$/g,
    replace: '$1ேன்',
    ruleId: 'phono_verb_suffix_en',
    explanation: "தன்மை ஒருமை வினைமுற்று விகுதி '-ஏன்' என முடிய வேண்டும் ('-ஏண்' தவறு; எ.கா: கொண்டேண் → கொண்டேன்).",
  },
  {
    regex: /ள்ல/g,
    replace: 'ள',
    ruleId: 'phono_lla_to_la',
    explanation: "'ள்' எழுத்தைத் தொடர்ந்து 'ல' வராது (எ.கா: விள்லக்கு → விளக்கு).",
  },
  {
    regex: /(ன்ற|கின்ற|கிற)ணர்$/g,
    replace: '$1னர்',
    ruleId: 'phono_png_nar_mayangoli',
    explanation: "பலர்பால் வினைமுற்று விகுதி '-னர்' என வர வேண்டும் ('-ணர்' தவறு).",
  },
  {
    regex: /^மகிழ்சி/g,
    replace: 'மகிழ்ச்சி',
    ruleId: 'morph_magizhchi_double_ch',
    explanation: "'மகிழ் + சி' புணரும்போது 'ச்' தோன்றி 'மகிழ்ச்சி' என அமையும்.",
  },
  {
    regex: /^வாழ்த்துக்கள்$/g,
    replace: 'வாழ்த்துகள்',
    ruleId: 'morph_vaazhthugal_no_double',
    explanation: "'வாழ்த்து + கள்' புணரும்போது வல்லினம் மிகாது; 'வாழ்த்துகள்' என்பதே சரியானது.",
  },
  {
    regex: /^மாம்பலம்$/g,
    replace: 'மாம்பழம்',
    ruleId: 'spell_maampazham_mayangoli',
    explanation: "'மா + பழம்' என்பதன் சரியான வடிவம் 'மாம்பழம்' ('மாம்பலம்' அல்ல).",
  },
  {
    regex: /^படிதாள்கள்$/g,
    replace: 'படித்தாள்',
    ruleId: 'spell_padiththaal_blend',
    explanation: "பெண்பால் ஒருமை வினைமுற்று 'படித்தாள்' என இருக்க வேண்டும்.",
  },
  {
    regex: /^([\u0B80-\u0BFF]+இய|[அ-ஹ]+டிய)[க்ச்த்ப]்$/g,
    replace: '$1',
    ruleId: 'peyarecham_migaathu',
    explanation: "இறந்தகாலப் பெயரெச்சத்தின் பின் வல்லினம் மிகாது (எ.கா: ஓடிய குதிரை).",
  },
];

function applyPhonotacticClusterFix(word) {
  let current = String(word || '').normalize('NFC');
  const matchedRules = [];
  for (const r of PHONOTACTIC_CLUSTER_RULES) {
    const next = current.replace(r.regex, r.replace);
    if (next !== current) {
      matchedRules.push(r);
      current = next;
    }
  }
  return { fixed: current, matchedRules };
}

/**
 * Detects sentence register/diglossia (Yazhmozhi, 2025 Sec 8.4; Segar & Sarveswaran, 2015).
 */
function detectSentenceRegister(sentenceText) {
  const s = String(sentenceText || '').trim();
  if (/["'“”‘’]/.test(s)) {
    return 'quoted_dialogue';
  }
  if (COLLOQUIAL_MARKERS.some((m) => s.includes(m))) {
    return 'colloquial';
  }
  return 'formal';
}

function stripPunct(tok) {
  return String(tok || '').replace(/[.,;:!?'"“”‘’()[\]{}]/g, '');
}

function countCueMatches(contextTokens, cues) {
  let hits = [];
  for (const tok of contextTokens) {
    const clean = stripPunct(tok);
    if (!clean) continue;
    for (const cue of cues) {
      if (clean === cue || clean.startsWith(cue)) {
        hits.push(cue);
      }
    }
  }
  return [...new Set(hits)];
}

/**
 * Runs contextual thinking on a single sentence to detect Mayangoli, Kuril-Nedil,
 * and approved learned-rule issues, returning candidates with full `reasoning_trace`.
 */
function reasonOverSentence(sentenceText, baseOffset = 0, options = {}) {
  const norm = String(sentenceText || '').normalize('NFC');
  const register = detectSentenceRegister(norm);
  const tokens = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(norm)) !== null) {
    const clean = stripPunct(m[0]);
    const leadOffset = clean ? m[0].indexOf(clean) : 0;
    const tokStart = baseOffset + m.index + (leadOffset >= 0 ? leadOffset : 0);
    const tokEnd = clean ? tokStart + clean.length : baseOffset + m.index + m[0].length;
    tokens.push({
      raw: m[0],
      clean,
      start: tokStart,
      end: tokEnd,
    });
  }

  const issues = [];
  const tokenCleans = tokens.map((t) => t.clean);

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (!tok.clean) continue;

    // 0. Tamil Phonotactic Consonant Cluster Check (ன்ட->ண்ட, ண்ற->ன்ற, ன்த->ந்த, ம்க->ங்க)
    const phono = applyPhonotacticClusterFix(tok.clean);
    if (phono.fixed !== tok.clean && phono.matchedRules.length > 0) {
      issues.push({
        start: tok.start,
        end: tok.end,
        original: tok.clean,
        suggestion: phono.fixed,
        category: 'spelling',
        error_code: 'NWE_SUB',
        confidence: 0.96,
        explanation: phono.matchedRules.map((r) => r.explanation).join(' '),
        source_engine: 'contextual_reasoner',
        rule_id: phono.matchedRules[0].ruleId,
        reasoning_trace: {
          register,
          context_cues: ['phonotactic_cluster_rule'],
          morphology: morph.analyzeMorphology(tok.clean),
          decision_rationale: `Violated Tamil phonotactic cluster rule (${phono.matchedRules[0].ruleId}): '${tok.clean}' -> '${phono.fixed}'.`,
        },
      });
      continue;
    }

    // Context window excluding current token
    const contextOthers = tokenCleans.filter((_, idx) => idx !== i);

    for (const pair of CONTEXTUAL_CONFUSION_PAIRS) {
      const isA = tok.clean === pair.a;
      const isB = tok.clean === pair.b;
      if (!isA && !isB) continue;

      const hitsA = countCueMatches(contextOthers, pair.cuesA);
      const hitsB = countCueMatches(contextOthers, pair.cuesB);

      if (isA && hitsB.length > 0 && hitsA.length === 0) {
        const conf = Math.min(0.94, 0.8 + hitsB.length * 0.05);
        issues.push({
          start: tok.start,
          end: tok.end,
          original: tok.clean,
          suggestion: pair.b,
          category: 'semantic',
          error_code: pair.errorCode,
          confidence: Number(conf.toFixed(3)),
          explanation: pair.reasonB,
          source_engine: 'contextual_reasoner',
          rule_id: `ctx_${pair.errorCode.toLowerCase()}_${pair.a}_${pair.b}`,
          reasoning_trace: {
            register,
            context_cues: hitsB,
            morphology: morph.analyzeMorphology(tok.clean),
            decision_rationale: `Found ${hitsB.length} semantic cue(s) [${hitsB.join(', ')}] favoring '${pair.b}' over '${pair.a}'.`,
          },
        });
      } else if (isB && hitsA.length > 0 && hitsB.length === 0) {
        const conf = Math.min(0.94, 0.8 + hitsA.length * 0.05);
        issues.push({
          start: tok.start,
          end: tok.end,
          original: tok.clean,
          suggestion: pair.a,
          category: 'semantic',
          error_code: pair.errorCode,
          confidence: Number(conf.toFixed(3)),
          explanation: pair.reasonA,
          source_engine: 'contextual_reasoner',
          rule_id: `ctx_${pair.errorCode.toLowerCase()}_${pair.b}_${pair.a}`,
          reasoning_trace: {
            register,
            context_cues: hitsA,
            morphology: morph.analyzeMorphology(tok.clean),
            decision_rationale: `Found ${hitsA.length} semantic cue(s) [${hitsA.join(', ')}] favoring '${pair.a}' over '${pair.b}'.`,
          },
        });
      }
    }

    // Evaluate approved LearnedGrammarRules passed via options.learnedRules
    if (Array.isArray(options.learnedRules)) {
      for (const lr of options.learnedRules) {
        if (!lr || lr.status !== 'approved' || !lr.pattern || !lr.suggestion) continue;
        if (tok.clean !== lr.pattern) continue;
        const ctxWords = Array.isArray(lr.contextWords) ? lr.contextWords : [];
        const matchedCtx = ctxWords.length === 0 ? ['global'] : countCueMatches(contextOthers, ctxWords);
        if (ctxWords.length === 0 || matchedCtx.length > 0) {
          issues.push({
            start: tok.start,
            end: tok.end,
            original: tok.clean,
            suggestion: lr.suggestion,
            category: lr.category || 'grammar',
            error_code: morph.classifyTamilSpellErrorCode(tok.clean, lr.suggestion, lr.category || 'grammar'),
            confidence: Math.min(0.95, Math.max(0.75, Number(lr.approvalWeight) || 0.88)),
            explanation: lr.explanation || `கற்ற இலக்கண விதி: '${lr.pattern}' -> '${lr.suggestion}'`,
            source_engine: 'learned_rule',
            rule_id: lr.id || lr.ruleCode || 'learned_rule',
            reasoning_trace: {
              register,
              context_cues: matchedCtx,
              approval_weight: lr.approvalWeight ?? 1.0,
              decision_rationale: `Matched approved learned rule (${lr.source || 'admin'}) with weight ${lr.approvalWeight ?? 1.0}.`,
            },
          });
        }
      }
    }
  }

  return { register, issues };
}

/**
 * Enriches and arbitrates all merged candidates across symbolic, contextual, dictionary, and neural engines.
 */
function arbitrateCandidates(text, candidates, options = {}) {
  const register = detectSentenceRegister(text);
  const feedbackWeights = options.feedbackWeights || new Map();

  return candidates.map((ch) => {
    const errorCode =
      ch.error_code ||
      morph.classifyTamilSpellErrorCode(ch.original, ch.suggestion, ch.category);
    const phonotactics = morph.validateTamilPhonotactics(ch.suggestion);
    const morphology = morph.analyzeMorphology(ch.original);

    let adjustedConf = typeof ch.confidence === 'number' ? ch.confidence : 0.75;

    // Penalize AI/dictionary suggestions that violate Tamil phonotactics
    if (!phonotactics.valid && ch.source_engine === 'mt5_ai') {
      adjustedConf -= 0.25;
    }

    // Diglossia protection: in quoted dialogue or colloquial mode, don't auto-force formal style changes
    let needsReview = Boolean(ch.needs_human_review);
    if (
      (register === 'quoted_dialogue' || register === 'colloquial') &&
      ch.category === 'style' &&
      !options.forceFormal
    ) {
      adjustedConf -= 0.2;
      needsReview = true;
    }

    // Apply self-learned feedback weight adjustment if available
    const fbKey = `${ch.original}=>${ch.suggestion}`;
    const fbDelta = feedbackWeights.get(fbKey);
    if (typeof fbDelta === 'number') {
      adjustedConf += fbDelta;
    }

    const boundedConf = Math.max(0.1, Math.min(0.99, Number(adjustedConf.toFixed(3))));
    const trace = ch.reasoning_trace || {
      register,
      error_code: errorCode,
      morphology,
      phonotactics_valid: phonotactics.valid,
      decision_rationale: `Engine '${ch.source_engine}' proposed '${ch.suggestion}' (code=${errorCode || 'N/A'}).`,
    };

    return {
      ...ch,
      error_code: errorCode,
      confidence: boundedConf,
      needs_human_review: needsReview,
      reasoning_trace: trace,
    };
  });
}

module.exports = {
  CONTEXTUAL_CONFUSION_PAIRS,
  detectSentenceRegister,
  reasonOverSentence,
  arbitrateCandidates,
};

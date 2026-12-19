// Tamil Grammar & Sandhi Checking Engine
// Integrates contextual morphological analysis (utils/tamilMorphology.ts) with
// comprehensive Tamil ஒற்றுப்பிழை (வல்லினம் மிகும் / மிகா இடங்கள்), வேற்றுமை,
// தொகை, மரபு, மற்றும் திணை-பால்-எண்-இட இயைபு விதிகள்.

import {
  WordAnalysis,
  GrammarExplanation,
  GrammarExplanationCategory,
  WordPosInfo,
  CustomSandhiRule,
} from '../types';
import {
  analyzeSentenceMorphology,
  getCleanTamilWord,
  getFirstTamilLetter,
  getInitialSandhiConsonant,
  getLastTamilLetter,
  isOrezhuthuOruMozhi,
  MorphAnalysis,
  TAMIL_UYIR,
  TAMIL_MEY,
} from './tamilMorphology';

export type {
  WordAnalysis,
  GrammarExplanation,
  GrammarExplanationCategory,
  WordPosInfo,
};

// ============================================================================
// 1. Rule Metadata & Settings Helpers
// ============================================================================

interface RuleConfigMeta {
  dbCategory: string;
  dbRuleCode: string;
}

const RULE_CONFIG_MAP: Record<string, RuleConfigMeta> = {
  // Sandhi - மிகும்
  vallinam_miguthal: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  suttu_vina_migum: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  case_2_migum: { dbCategory: 'case_suffixes', dbRuleCode: 'case_2' },
  case_4_migum: { dbCategory: 'case_suffixes', dbRuleCode: 'case_4' },
  van_thodar_migum: { dbCategory: 'sandhi', dbRuleCode: 'kutriyabugaram' },
  vinaiyecham_migum: { dbCategory: 'finite_verb', dbRuleCode: 'vinaiyecham' },
  eeruketta_migum: { dbCategory: 'finite_verb', dbRuleCode: 'peyardhecham' },
  orezhuthu_migum: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  uri_idaichol_migum: { dbCategory: 'particle', dbRuleCode: 'idaichol_payanpaadu' },
  makaram_ketta_migum: { dbCategory: 'sandhi', dbRuleCode: 'mey_sandhi' },
  thogai_migum: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  en_migum: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  thunai_vinai_join: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },

  // Sandhi - மிகா
  vallinam_migaamai: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  eluvai_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_1' },
  vili_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_8' },
  viyangol_migaathu: { dbCategory: 'finite_verb', dbRuleCode: 'therinilai_vinaimutru' },
  vinaimutru_migaathu: { dbCategory: 'finite_verb', dbRuleCode: 'therinilai_vinaimutru' },
  peyarecham_migaathu: { dbCategory: 'finite_verb', dbRuleCode: 'peyardhecham' },
  vinai_thogai_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  ummai_thogai_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  adukku_irattai_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  case_3_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_3' },
  case_5_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_5' },
  case_6_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_6' },
  case_7_migaathu: { dbCategory: 'case_suffixes', dbRuleCode: 'case_7' },
  men_thodar_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'kutriyabugaram' },
  suttu_pronoun_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  en_migaathu: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_migaamai' },
  idaichol_migaathu: { dbCategory: 'particle', dbRuleCode: 'idaichol_payanpaadu' },
  padi_migaathu: { dbCategory: 'finite_verb', dbRuleCode: 'peyardhecham' },

  // Custom & Dictionary
  custom_sandhi: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },
  exception_dict: { dbCategory: 'sandhi', dbRuleCode: 'vallinam_miguthal' },

  // Traditional & Agreement
  uyir_sandhi: { dbCategory: 'sandhi', dbRuleCode: 'uyir_sandhi' },
  verb_agreement: { dbCategory: 'singular_plural', dbRuleCode: 'verb_agreement' },
  subject_predicate: { dbCategory: 'singular_plural', dbRuleCode: 'subject_predicate' },
};

function isRuleEnabled(ruleCode: string, config?: any): boolean {
  if (!config) return true;
  if (config.globalEnabled === false) return false;
  if (config.ruleStates && config.ruleStates[ruleCode] === false) return false;
  if (Array.isArray(config.rules)) {
    const found = config.rules.find((r: any) => r.ruleCode === ruleCode);
    if (found && found.isEnabled === false) return false;
  }
  return true;
}

function isCategoryEnabled(categoryCode: string, config?: any): boolean {
  if (!config) return true;
  if (config.globalEnabled === false) return false;
  if (config.categoryStates && config.categoryStates[categoryCode] === false) return false;
  return true;
}

function isGrammarRuleActive(ruleId: string, decision: 'migum' | 'migathu' | 'none', config?: any): boolean {
  if (!config) return true;
  if (config.globalEnabled === false) return false;

  const meta = RULE_CONFIG_MAP[ruleId];
  if (meta) {
    if (!isCategoryEnabled(meta.dbCategory, config)) return false;
    if (!isRuleEnabled(meta.dbRuleCode, config)) return false;
  }
  if (decision === 'migum') {
    if (!isCategoryEnabled('sandhi', config) || !isRuleEnabled('vallinam_miguthal', config)) {
      return false;
    }
  } else if (decision === 'migathu') {
    if (!isCategoryEnabled('sandhi', config) || !isRuleEnabled('vallinam_migaamai', config)) {
      return false;
    }
  }
  return true;
}

// ============================================================================
// 2. Lexical Sets for Sandhi & Traditional Rules
// ============================================================================

const SUTTU_VINA_MIGUM_WORDS = new Set([
  'அ', 'இ', 'உ', 'எ',
  'அந்த', 'இந்த', 'உந்த', 'எந்த',
  'அப்படி', 'இப்படி', 'எப்படி',
  'அங்கு', 'இங்கு', 'எங்கு', 'ஆங்கு', 'ஈங்கு', 'யாங்கு', 'ஆண்டு', 'ஈண்டு', 'யாண்டு',
  'அத்துணை', 'இத்துணை', 'எத்துணை',
]);

const SUTTU_MIGAATHU_WORDS = new Set([
  'அது', 'இது', 'உது', 'எது', 'யாது', 'அஃது', 'இஃது',
  'அவை', 'இவை', 'எவை', 'யாவை',
  'அங்கே', 'இங்கே', 'எங்கே',
  'அத்தனை', 'இத்தனை', 'எத்தனை',
  'அவ்வளவு', 'இவ்வளவு', 'எவ்வளவு',
  'அத்தகைய', 'இத்தகைய', 'எத்தகைய',
  'அவ்வாறு', 'இவ்வாறு', 'எவ்வாறு',
  'அப்போது', 'இப்போது', 'எப்போது',
  'அன்று', 'இன்று', 'என்று', 'ஒவ்வொரு',
]);

const SPECIAL_MIGUM_PREFIX_WORDS = new Set([
  'இனி', 'தனி', 'மற்ற', 'மற்றை', 'பொது', 'நடு', 'முழு', 'திரு', 'புது',
  'பசு', 'பழ', 'அரை', 'பாதி', 'சிறப்பு', 'கடைசி', 'சின்ன', 'அடுத்த',
  'என', 'ஆக', 'மிக', 'இன்றி', 'அன்றி', 'பற்றி', 'போல', 'முன்னர்', 'பின்னர்',
  'கடு', 'விள', 'இரா', 'தாரா', 'ஆமா',
]);

const TAMIL_MONTHS = new Set([
  'சித்திரை', 'வைகாசி', 'ஆனி', 'ஆடி', 'ஆவணி', 'புரட்டாசி',
  'ஐப்பசி', 'கார்த்திகை', 'மார்கழி', 'தை', 'மாசி', 'பங்குனி',
]);

const HUMAN_OR_DEITY_NOUNS = new Set([
  'தங்கை', 'அண்ணன்', 'தம்பி', 'அக்கா', 'தந்தை', 'மகன்', 'மகள்',
  'ஆசிரியர்', 'தலைவர்', 'அமைச்சர்', 'மாணவர்', 'நண்பர்', 'தக்கோர்',
  'கண்ணகி', 'காளி', 'வள்ளி', 'கூனி', 'முருகன்', 'சிவன்',
]);

const MAKARAM_KETTA_WORDS = new Set([
  'மர', 'வட்ட', 'பழ', 'குள', 'நில', 'இலக்கிய', 'வாக்கிய', 'முக்கிய', 'அதிக',
  'ஐக்கிய', 'ஆரோக்கிய', 'பாக்கிய', 'எல்லா', 'பண', 'குண', 'தள', 'கால', 'மன',
  'மத', 'சமூக', 'நகர', 'வணிக', 'அழக', 'பயண', 'தங்க', 'வண்ண',
]);

const EN_MIGUM_WORDS = new Set(['எட்டு', 'பத்து']);
const DIRECTIONAL_NOUNS = new Set(['கிழக்கு', 'மேற்கு', 'வடக்கு', 'தெற்கு']);

const EN_MIGAATHU_WORDS = new Set([
  'ஒன்று', 'இரண்டு', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'ஒன்பது',
  'நூறு', 'ஆயிரம்', 'கோடி', 'ஒரு', 'ஓர்', 'இரு', 'ஈர்', 'அறு', 'எழு',
  'பல', 'சில', 'ஒரே',
]);

const IDAICHOL_MIGAATHU_WORDS = new Set([
  'போல்', 'போன்ற', 'தவிர', 'கூட', 'விட', 'காட்டிலும்', 'மட்டும்', 'தான்',
  'அல்ல', 'அல்லது', 'அல்லாது', 'இல்லை', 'என்று', 'பிறகு', 'வேளை', 'வரை',
  'பின்', 'முன்', 'வேறு', 'சரி', 'தவறு', 'முடியாது', 'கூடாது', 'வேண்டும்',
  'ஆகிய', 'முதலிய', 'வெகு', 'நன்கு',
]);

const VINAIYECHAM_AAY_POY = new Set(['ஆய்', 'போய்', 'நன்றாய்', 'அழகாய்', 'விரைவாய்']);

const NOUN_COMPOUND_MIGAATHU_WORDS = new Set([
  'உணவு', 'வேளாண்மை', 'வளமை', 'உற்பத்தி', 'கட்டுரை', 'உரை', 'குறிப்பு', 'சொற்பொழிவுரை', 'தயார்',
]);

const NAME_INTRO_MIGAATHU_WORDS = new Set([
  'இயற்பெயர்', 'புனைபெயர்', 'சிறப்புப்பெயர்', 'முழுப்பெயர்', 'பட்டப்பெயர்',
]);

const NEXT_IDAICHOL_MIGAATHU_WORDS = new Set([
  'போன்றவை', 'போன்றன', 'போன்ற', 'போன்று', 'போல்',
  'முதலியவை', 'முதலியன', 'ஆகியவை', 'ஆகியன',
]);

const TRADITIONAL_UYIRMEY_PAIRS: Array<{ beforeConsonant: string; beforeVowel: string }> = [
  { beforeConsonant: 'ஒரு', beforeVowel: 'ஓர்' },
  { beforeConsonant: 'இரு', beforeVowel: 'ஈர்' },
  { beforeConsonant: 'அது', beforeVowel: 'அஃது' },
  { beforeConsonant: 'இது', beforeVowel: 'இஃது' },
  { beforeConsonant: 'அதாவது', beforeVowel: 'அஃதாவது' },
];

const UYIR_SET = new Set<string>(TAMIL_UYIR);
const MEY_SET = new Set<string>(TAMIL_MEY);

interface PreciseExceptionEntry {
  prev: string;
  nextPrefix: string;
  decision: 'migum' | 'migathu';
  ruleId: string;
  ruleTitle: string;
  explanation: string;
  example: string;
}

const PRECISE_EXCEPTION_DICTIONARY: PreciseExceptionEntry[] = [
  {
    prev: 'உணவு',
    nextPrefix: 'பொருள்கள்',
    decision: 'migathu',
    ruleId: 'exception_dict',
    ruleTitle: 'நடைமுறை மரபுத் தொடர்',
    explanation: "'உணவு பொருள்கள்' என்பது பொதுவான எழுத்து வழக்கில் ஒற்று மிகாமல் வழங்கப்படும் தொடர்.",
    example: 'உணவு பொருள்கள்',
  },
  {
    prev: 'உணவு',
    nextPrefix: 'பழக்க',
    decision: 'migum',
    ruleId: 'van_thodar_migum',
    ruleTitle: 'உணவு + பழக்கம் (பண்பு/பயன்பாட்டுத் தொகை)',
    explanation: "'உணவு' என்ற பெயர்ச்சொல்லுடன் 'பழக்கம்' இணையும்போது வல்லினம் மிகும்.",
    example: 'உணவுப் பழக்கம்',
  },
  {
    prev: 'உண்டி',
    nextPrefix: 'கொடுத்தோர்',
    decision: 'migathu',
    ruleId: 'vallinam_migaamai',
    ruleTitle: 'இரண்டாம் வேற்றுமைத் தொகை',
    explanation: "'உண்டியைக் கொடுத்தோர்' என்பதன் தொகை வடிவமான 'உண்டி கொடுத்தோர்' என்பதில் வல்லினம் மிகாது.",
    example: 'உண்டி கொடுத்தோர்',
  },
  {
    prev: 'கட்டுரை',
    nextPrefix: 'தயார்',
    decision: 'migathu',
    ruleId: 'vallinam_migaamai',
    ruleTitle: 'கூட்டு வினைத்தொடர்',
    explanation: "'கட்டுரை தயார் செய்க' என்பது கூட்டு வினைத்தொடர் ஆதலால் ஒற்று மிகாது.",
    example: 'கட்டுரை தயார் செய்க',
  },
  {
    prev: 'தயார்',
    nextPrefix: 'செய்க',
    decision: 'migathu',
    ruleId: 'vallinam_migaamai',
    ruleTitle: 'கூட்டு வினைத்தொடர்',
    explanation: "'தயார் செய்க' என்ற கூட்டு வினைத்தொடரில் வல்லினம் மிகாது.",
    example: 'தயார் செய்க',
  },
];

// ============================================================================
// 3. Sandhi Decision Engine (Morphology-Driven)
// ============================================================================

interface SandhiEvaluation {
  decision: 'migum' | 'migathu' | 'none';
  explanation: GrammarExplanation;
}

function makeExplanation(
  ruleId: string,
  ruleTitle: string,
  category: GrammarExplanationCategory,
  explanation: string,
  curr: MorphAnalysis,
  next: MorphAnalysis,
  example?: string,
  confidence: 'certain' | 'contextual' | 'ambiguous' = 'certain'
): GrammarExplanation {
  return {
    ruleId,
    ruleTitle,
    category,
    explanation,
    example,
    word1Pos: curr.subTypeTamil ? `${curr.posLabelTamil} (${curr.subTypeTamil})` : curr.posLabelTamil,
    word2Pos: next.subTypeTamil ? `${next.posLabelTamil} (${next.subTypeTamil})` : next.posLabelTamil,
    confidence,
  };
}

function evaluateSandhiPair(
  curr: MorphAnalysis,
  next: MorphAnalysis,
  isBoundary: boolean,
  customSandhiRules?: CustomSandhiRule[]
): SandhiEvaluation | null {
  const prevBase = curr.baseWord;
  const nextBase = next.baseWord;

  if (
    isBoundary ||
    !prevBase ||
    !nextBase ||
    curr.pos === 'punctuation' ||
    curr.pos === 'number_digit' ||
    curr.pos === 'foreign' ||
    next.pos === 'punctuation' ||
    next.pos === 'number_digit' ||
    next.pos === 'foreign'
  ) {
    return null;
  }

  // Only க, ச, த, ப (uyirmey, NOT bare consonant with pulli) can double in sandhi
  const nextFirstLetter = getFirstTamilLetter(nextBase);
  const sandhiConsonant = getInitialSandhiConsonant(nextBase);
  if (!sandhiConsonant || !nextFirstLetter || nextFirstLetter.type !== 'uyirmey') {
    return null;
  }

  // A word ending in pulli (மெய்யெழுத்து) generally cannot take a doubled க்/ச்/த்/ப்
  // (except ழ்/ய்/ர் in specific compounds like தமிழ்ப் பாடம், போய்ப் பார்)
  const endsWithPulli = prevBase.endsWith('\u0BCD');
  if (endsWithPulli && !prevBase.endsWith('ய்') && !prevBase.endsWith('ழ்') && !prevBase.endsWith('ர்')) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'vallinam_migaamai',
        'மெய்யீற்றுச் சொல்',
        'மிகா',
        `'${prevBase}' மெய்யெழுத்தில் முடிவதால் அடுத்த வல்லினம் (${sandhiConsonant}) மிகாது.`,
        curr,
        next
      ),
    };
  }

  // 1. Custom Sandhi Rules (Admin/User overrides)
  if (Array.isArray(customSandhiRules) && customSandhiRules.length > 0) {
    for (const rule of customSandhiRules) {
      const succeedsMatch = rule.succeedingWord === '*' || nextBase.startsWith(rule.succeedingWord);
      if (prevBase === rule.precedingWord && succeedsMatch) {
        const isDouble = rule.behavior === 'double';
        return {
          decision: isDouble ? 'migum' : 'migathu',
          explanation: makeExplanation(
            'custom_sandhi',
            isDouble ? 'தனிப்பயன் சந்தி விதி (மிகும்)' : 'தனிப்பயன் சந்தி விதி (மிகாது)',
            isDouble ? 'மிகும்' : 'மிகா',
            rule.reason ||
              (isDouble
                ? `'${prevBase}' + '${nextBase}' இடையே வல்லினம் மிகும் (தனிப்பயன் விதி).`
                : `'${prevBase}' + '${nextBase}' இடையே வல்லினம் மிகாது (தனிப்பயன் விதி).`),
            curr,
            next,
            isDouble ? `${prevBase}${sandhiConsonant}் ${nextBase}` : `${prevBase} ${nextBase}`
          ),
        };
      }
    }
  }

  // 2. Precise Exception Dictionary
  for (const entry of PRECISE_EXCEPTION_DICTIONARY) {
    if (prevBase === entry.prev && nextBase.startsWith(entry.nextPrefix)) {
      return {
        decision: entry.decision,
        explanation: makeExplanation(
          entry.ruleId,
          entry.ruleTitle,
          entry.decision === 'migum' ? 'மிகும்' : 'மிகா',
          entry.explanation,
          curr,
          next,
          entry.example
        ),
      };
    }
  }

  // ========================================================================
  // 3. Explicit வல்லினம் மிகா இடங்கள் (High-priority false-positive guards)
  // ========================================================================

  // 3a. அடுக்குத்தொடர் & இரட்டைக்கிளவி
  if (curr.subType === 'adukku_thodar' || curr.pos === 'onomatopoeia') {
    const label = curr.pos === 'onomatopoeia' ? 'இரட்டைக்கிளவி' : 'அடுக்குத்தொடர்';
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'adukku_irattai_migaathu',
        `${label} (வல்லினம் மிகா இடம்)`,
        'மிகா',
        `${label} தொடரில் ('${prevBase} ${nextBase}') வல்லினம் மிகாது.`,
        curr,
        next,
        `${prevBase} ${nextBase}`
      ),
    };
  }

  // 3a-1. இயற்பெயர் / புனைபெயர் போன்றவற்றை அடுத்து வரும் பெயர்
  if (NAME_INTRO_MIGAATHU_WORDS.has(prevBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'name_intro_migaathu',
        'பெயர் அறிமுகத் தொடர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'${prevBase}' என்ற சொல்லுக்கு அடுத்து வருவது பெயர்ச்சொல் ('${nextBase}') என்பதால் வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'இயற்பெயர் பி.வி அகிலாண்டம், புனைபெயர் கண்ணன்'
      ),
    };
  }

  // 3a-2. நூல் / பொருள் பெயரை அடுத்து 'போன்றவை', 'போன்ற', 'முதலியவை' வரும்போது
  if (NEXT_IDAICHOL_MIGAATHU_WORDS.has(nextBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'next_idaichol_migaathu',
        `'${nextBase}' இடைச்சொல் தொடர் (வல்லினம் மிகா இடம்)`,
        'மிகா',
        `'${prevBase}' என்ற பெயர்ச்சொல்லைத் தொடர்ந்து '${nextBase}' என்ற இடைச்சொல்/ஒப்புமைச் சொல் வரும்போது வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'பாவை விளக்கு போன்றவை, திருக்குறள் போன்ற'
      ),
    };
  }

  // 3b. உம்மைத்தொகை (இரவு பகல், தாய் தந்தை, காய் கனி)
  if (curr.subType === 'ummai_thogai') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'ummai_thogai_migaathu',
        'உம்மைத்தொகை (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'${prevBase} ${nextBase}' என்பது உம்மைத்தொகை ('${prevBase}ம் ${nextBase}ம்') ஆதலால் வல்லினம் மிகாது.`,
        curr,
        next,
        `${prevBase} ${nextBase}`
      ),
    };
  }

  // 3c. வினைத்தொகை (சுடு சொல், குடி நீர், வளர் பிறை, ஊறு காய்)
  if (curr.subType === 'vinai_thogai' && !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'vinai_thogai_migaathu',
        'வினைத்தொகை (வல்லினம் மிகா இடம்)',
        'மிகா',
        `காலம் கரந்த பெயரெச்சமாகிய வினைத்தொகையில் ('${prevBase} ${nextBase}') வல்லினம் மிகாது.`,
        curr,
        next,
        'சுடுசொல், வளர்பிறை, குடிநீர்'
      ),
    };
  }

  // 3d. பெயரெச்சத்தோடு 'படி' (சொன்ன படி, வந்த படி)
  if (curr.subType === 'peyarecham_padi') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'padi_migaathu',
        "பெயரெச்சத்தோடு 'படி' (வல்லினம் மிகா இடம்)",
        'மிகா',
        `பெயரெச்சத்தைத் தொடர்ந்து வரும் 'படி' என்பதன் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        'சொன்னபடி செய்'
      ),
    };
  }

  // 3e. விளித்தொடர் (எட்டாம் வேற்றுமை)
  if (curr.isVocativeCandidate) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'vili_migaathu',
        'விளித்தொடர் / எட்டாம் வேற்றுமை (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'${prevBase}' என்பது விளிப்பெயர் (அழைத்தல்) ஆதலால் அடுத்த வல்லினம் (${sandhiConsonant}) மிகாது.`,
        curr,
        next,
        'அண்ணா பார், தம்பி கேள்'
      ),
    };
  }

  // 3f. எழுவாய்த் தொடர் (Subject + Verb / Predicate)
  // Note: ஓரெழுத்து ஒருமொழி (தீ, பூ, கை) and வன்தொடர் noun+noun compounds (பட்டுச் சேலை)
  // are NOT treated as eluvai_migaathu.
  const isPronounSubject = curr.pos === 'pronoun' && !curr.caseNumber;
  const isNounSubject =
    curr.isSubjectCandidate &&
    !isOrezhuthuOruMozhi(prevBase) &&
    curr.ugaram?.type !== 'van_thodar' &&
    (next.pos === 'verb_finite' || next.pos === 'verb_viyangol');
  if (
    isPronounSubject
      ? next.isVerbLike || next.pos === 'adjective_kurippu' || next.pos === 'noun'
      : isNounSubject
  ) {
    const rEndingNote = prevBase.endsWith('ர்')
      ? `\n• மெய்யீற்று விதி: நிலைமொழியின் இறுதியில் 'ர்' என்ற மெய்யெழுத்து (${prevBase}) நிற்கும்போது, எழுவாய்த் தொடரில் அதன் பின்னால் வல்லின ஒற்று ('${sandhiConsonant}்') சேர்ந்து '${prevBase}${sandhiConsonant}் ${nextBase}' என மயங்கி வராது.`
      : '';
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'eluvai_migaathu',
        prevBase.endsWith('ர்') ? "எழுவாய்த் தொடர் & 'ர்' ஒற்று விதி (வல்லினம் மிகாது)" : 'எழுவாய்த் தொடர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase} ${nextBase}.\n• எழுவாய்த் தொடர்: '${prevBase}' என்பது இங்கே செயலைச் செய்யும் எழுவாயாக (Subject) வந்துள்ளது. தமிழ் இலக்கண விதிப்படி, எழுவாய்த் தொடரில் வல்லினம் மிகாது.${rEndingNote}`,
        curr,
        next,
        'நாலடியார் கூறும், கபிலர் பாடினார், கண்ணன் சென்றான், குமரன் படித்தான்'
      ),
    };
  }

  // 3g. வியங்கோள் வினைமுற்று (வாழ்க தமிழ், வெல்க பாரதம்)
  if (curr.pos === 'verb_viyangol') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'viyangol_migaathu',
        'வியங்கோள் வினைமுற்று (வல்லினம் மிகா இடம்)',
        'மிகா',
        `வியங்கோள் வினைமுற்று ('${prevBase}') அடுத்து வல்லினம் மிகாது.`,
        curr,
        next,
        'வாழ்க தமிழ், வெல்க பாரதம்'
      ),
    };
  }

  // 3h. வினைமுற்று (வந்தான் குமரன், படித்தது பெண்)
  if (curr.pos === 'verb_finite') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'vinaimutru_migaathu',
        'வினைமுற்றுத் தொடர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `வினைமுற்று ('${prevBase}') அடுத்து வல்லினம் மிகாது.`,
        curr,
        next,
        'வந்தான் குமரன்'
      ),
    };
  }

  // 3i. சுட்டு / வினாப் பெயர்கள் (அது, இது, எது, அவை, இவை, எவை, அத்தனை, இத்தனை, எத்தனை, அவ்வளவு...)
  if (SUTTU_MIGAATHU_WORDS.has(prevBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'suttu_pronoun_migaathu',
        'சுட்டு / வினாச் சொல் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'${prevBase}' என்ற சுட்டு/வினாச் சொல்லின் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        'அது கண்டேன், எத்தனை பழம், அங்கே சென்றான்'
      ),
    };
  }

  // 3j. எண்ணுப்பெயர் (எட்டு, பத்து தவிர்த்த பிற எண்கள்)
  if (EN_MIGAATHU_WORDS.has(prevBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'en_migaathu',
        'எண்ணுப்பெயர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'எட்டு', 'பத்து' தவிர்த்த பிற எண்ணுப்பெயர்களின் ('${prevBase}') பின் வல்லினம் மிகாது.`,
        curr,
        next,
        'இரண்டு புத்தகம், பல கதைகள்'
      ),
    };
  }

  // 3k. 3, 5, 6, 7 ஆம் வேற்றுமை விரிகள்
  if (curr.pos === 'case_inflected' && curr.caseNumber && [3, 5, 6, 7].includes(curr.caseNumber)) {
    const caseRuleMap: Record<number, { id: string; title: string; ex: string }> = {
      3: { id: 'case_3_migaathu', title: 'மூன்றாம் வேற்றுமை விரி (ஆல், ஒடு, ஓடு, உடன்)', ex: 'அவனோடு சென்றான்' },
      5: { id: 'case_5_migaathu', title: 'ஐந்தாம் வேற்றுமை விரி (இன், இருந்து)', ex: 'மரத்திலிருந்து பறித்தான்' },
      6: { id: 'case_6_migaathu', title: 'ஆறாம் வேற்றுமை விரி (அது, ஆது, உடைய)', ex: 'எனது புத்தகம்' },
      7: { id: 'case_7_migaathu', title: 'ஏழாம் வேற்றுமை விரி (இல், கண், இடம்)', ex: 'வீட்டில் புகுந்தான்' },
    };
    const info = caseRuleMap[curr.caseNumber];
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        info.id,
        `${info.title} — வல்லினம் மிகா இடம்`,
        'மிகா',
        `${info.title} என்பதன் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        info.ex
      ),
    };
  }

  // 3l. பெயரெச்சம் & எதிர்மறைப் பெயரெச்சம் (ஈறுகெட்ட எதிர்மறை தவிர)
  if (curr.pos === 'verb_peyarecham') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'peyarecham_migaathu',
        'பெயரெச்சத் தொடர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `பெயரெச்சம் ('${prevBase}') அடுத்து வல்லினம் மிகாது.`,
        curr,
        next,
        'செய்த செயல், வரும் காலம்'
      ),
    };
  }

  if (curr.pos === 'verb_negative_peyarecham' && curr.subType !== 'eeruketta_ethirmarai') {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'peyarecham_migaathu',
        'எதிர்மறைப் பெயரெச்சம் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `ஈறுகெடாத எதிர்மறைப் பெயரெச்சம் ('${prevBase}') அடுத்து வல்லினம் மிகாது.`,
        curr,
        next,
        'செய்யாத செயல், இல்லாத பொருள்'
      ),
    };
  }

  // 3m. குறிப்புப் பெயரெச்சம் (நல்ல, பெரிய, சிறிய, புதிய...) - மிகும் விதிவிலக்குகள் தவிர
  if (curr.pos === 'adjective_kurippu' && !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase)) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'peyarecham_migaathu',
        'குறிப்புப் பெயரெச்சம் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `குறிப்புப் பெயரெச்சம் ('${prevBase}') அடுத்து வல்லினம் மிகாது.`,
        curr,
        next,
        'நல்ல பையன், பெரிய கோயில்'
      ),
    };
  }

  // 3m-2. உயர்திணை 'ர்' ஈற்றுப் பெயர் + பெயர்ச்சொல் (ஆறாம் வேற்றுமைத் தொகை: முதியோர் தினத்தில், தமிழர் திருநாள், கபிலர் பாட்டு)
  const isUyirthinaiREnding =
    prevBase.length > 2 &&
    /(?:ோர்|அர்|ஆர்|இயர்|வர்|ளர்|ழர்|யர்|லர்|ணர்|னர்|றர்|ரர்|மர்|பர்|கர்|சர்|தர்)$/.test(prevBase) &&
    !/(?:நீர்|ணீர்|ஊர்|தேர்|போர்|தார்|கார்|சீர்|மலர்|பயிர்|தயிர்|வேர்|நார்|சுவர்|பெயர்|உயிர்|சுடர்|மோர்|முன்னர்|பின்னர்)$/.test(
      prevBase
    );
  if (
    (isUyirthinaiREnding || HUMAN_OR_DEITY_NOUNS.has(prevBase)) &&
    curr.pos === 'noun' &&
    (next.pos === 'noun' || next.pos === 'case_inflected')
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'case_6_migaathu',
        "ஆறாம் வேற்றுமைத் தொகை & 'ர்' மெய்யீற்று விதி (வல்லினம் மிகாது)",
        'மிகா',
        `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase} ${nextBase}.\n• மெய்யீற்று விதி: நிலைமொழியின் இறுதியில் '${prevBase.slice(-2)}' நிற்கும்போது, உயர்திணைப் பெயர்களின் பின் வல்லின ஒற்று ('${sandhiConsonant}்') சேர்ந்து '${prevBase}${sandhiConsonant}் ${nextBase}' என மயங்கி வராது.\n• வேற்றுமை விதி: '${prevBase}து ${nextBase}' என ஆறாம் வேற்றுமை உருபு ('அது') மறைந்து வந்துள்ள ஆறாம் வேற்றுமைத் தொகையில் உயர்திணைக்குப் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        'முதியோர் தினத்தில், தமிழர் திருநாள், கபிலர் பாட்டு, காளி கோயில்'
      ),
    };
  }

  // 3n. மென்தொடர்க் குற்றியலுகர வினையெச்சம் (தெரிந்து கொண்டார், நடந்து சென்றான், வந்து போனான்)
  if (curr.pos === 'verb_vinaiyecham' && curr.ugaram?.type === 'men_thodar') {
    const detailedMenThodar = [
      `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase} ${nextBase}.`,
      `• இலக்கண வகை: '${prevBase}' என்பது ஒரு வினையெச்சம் (முற்றுப்பெறாத வினைச்சொல்). இதன் இறுதியில் உள்ள குற்றியலுகர எழுத்திற்கு முன்னால் மெல்லின மெய்யெழுத்து வந்துள்ளதால், இது மென்தொடர்க் குற்றியலுகரம் ஆகும்.`,
      `• விதி: மென்தொடர்க் குற்றியலுகர வினையெச்சங்களின் பின்னால் வல்லின ஒற்று (க், ச், த், ப்) மிகாது.`,
    ].join('\n');

    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'men_thodar_migaathu',
        'மென்தொடர்க் குற்றியலுகர வினையெச்சம் (வல்லினம் மிகாது)',
        'மிகா',
        detailedMenThodar,
        curr,
        next,
        'மிகாது: தெரிந்து கொண்டார், நடந்து சென்றான், வந்து போனான் | மிகும் (வன்தொடர்): படித்துக் கொண்டார், பார்த்துப் படித்தான், எடுத்துச் சென்றான்'
      ),
    };
  }

  // 3o. இடைச்சொற்கள் & மிகா உரிச்சொற்கள் (நனி, கடி, மா, கூர், வெகு, நன்கு, ஏ/ஓ/உம், ஆ-வினா)
  const isAaQuestion =
    prevBase.length > 2 &&
    prevBase.endsWith('ா') &&
    !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase) &&
    curr.pos !== 'verb_negative_peyarecham' &&
    curr.pos !== 'noun';

  if (
    IDAICHOL_MIGAATHU_WORDS.has(prevBase) ||
    curr.subType === 'uri_migaathu' ||
    curr.subType === 'idaichol_migaathu' ||
    curr.subType === 'uvamai_migaathu' ||
    isAaQuestion ||
    (curr.pos === 'particle' && curr.subType !== 'idaichol_migum' && !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase))
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'idaichol_migaathu',
        curr.subType === 'uri_migaathu'
          ? 'உரிச்சொல் (நனி, கடி, மா — வல்லினம் மிகாது)'
          : isAaQuestion
            ? 'வினா இறுதி (ஆ — வல்லினம் மிகாது)'
            : 'இடைச்சொல் (வல்லினம் மிகா இடம்)',
        'மிகா',
        curr.subType === 'uri_migaathu'
          ? `'${prevBase}' என்ற உரிச்சொல்லின் பின் வல்லினம் மிகாது.`
          : isAaQuestion
            ? `'${prevBase}' என 'ஆ' வினாவெழுத்தில் முடியும் சொல்லின் பின் வல்லினம் மிகாது.`
            : `'${prevBase}' என்ற இடைச்சொல்லின் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        curr.subType === 'uri_migaathu'
          ? 'நனி சிறந்தது, கடி நகர், மா பெரிய'
          : isAaQuestion
            ? 'அவனா சொன்னான், அப்படியா சொன்னான்'
            : 'அவனே செய்தான், அது போல் பெரியது'
      ),
    };
  }

  // ========================================================================
  // 4. வல்லினம் மிகும் இடங்கள் (Sandhi Doubling Rules)
  // ========================================================================

  // 4a. சுட்டு - வினா எழுத்துகள் & சொற்கள் (அ, இ, எ, அந்த, இந்த, எந்த, அப்படி, அங்கு...)
  if (SUTTU_VINA_MIGUM_WORDS.has(prevBase)) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'suttu_vina_migum',
        'சுட்டு / வினா விதி (வல்லினம் மிகும்)',
        'மிகும்',
        `'${prevBase}' என்ற சுட்டு/வினாச் சொல்லின் பின் வல்லினம் (${sandhiConsonant}) வருவதால் ஒற்று மிகும்.`,
        curr,
        next,
        'அந்தப் பையன், எப்படிச் செய்தாய், அங்குச் சென்றான்'
      ),
    };
  }

  // 4b. இரண்டாம் வேற்றுமை விரி ('ஐ') — மண்ணுயிர் + ஐ = மண்ணுயிரைக் காப்போம்
  if (curr.pos === 'case_inflected' && curr.caseNumber === 2) {
    const stemLine = curr.caseStem
      ? `• சொல் பிரிப்பு: ${curr.caseStem} + ஐ = ${prevBase}.\n`
      : '';
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'case_2_migum',
        'இரண்டாம் வேற்றுமை விரி (வல்லினம் மிகும்)',
        'மிகும்',
        `${stemLine}• இலக்கண விதி: '${prevBase}' என்பது இரண்டாம் வேற்றுமை உருபான 'ஐ' வெளிப்படையாக வரும் சொல். எனவே அதனைத் தொடர்ந்து வரும் வல்லின மெய் (க், ச், த், ப் — இங்கு ${sandhiConsonant}்) கட்டாயம் மிகும்.\n• சரியான வடிவம்: ${prevBase}${sandhiConsonant}் ${nextBase}`,
        curr,
        next,
        'மண்ணுயிரைக் காப்போம், புத்தகத்தைப் படித்தான், கதையைக் கேட்டான்'
      ),
    };
  }

  // 4b-dir. திசைப்பெயர்கள் (கிழக்கு, மேற்கு, வடக்கு, தெற்கு — வன்தொடர்க் குற்றியலுகரம்)
  if (DIRECTIONAL_NOUNS.has(prevBase)) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'van_thodar_migum',
        'திசைப்பெயர் / வன்தொடர்க் குற்றியலுகரம் (வல்லினம் மிகும்)',
        'மிகும்',
        `'${prevBase}' என்பது திசைப்பெயர் (வன்தொடர்க் குற்றியலுகரம்) ஆதலால் அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'கிழக்குப் பக்கம், மேற்குத் தொடர்ச்சி, வடக்குப் பகுதி'
      ),
    };
  }

  // 4c. நான்காம் வேற்றுமை விரி ('கு')
  if (curr.pos === 'case_inflected' && curr.caseNumber === 4) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'case_4_migum',
        'நான்காம் வேற்றுமை விரி (வல்லினம் மிகும்)',
        'மிகும்',
        `நான்காம் வேற்றுமை உருபு ('கு') வெளிப்படையாக வரும்போது ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'பள்ளிக்குச் சென்றான், எனக்குக் கொடு'
      ),
    };
  }

  // 4d. ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் (வரா, தரா, சொல்லா, ஓடா...)
  if (curr.pos === 'verb_negative_peyarecham' && curr.subType === 'eeruketta_ethirmarai') {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'eeruketta_migum',
        'ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் (வல்லினம் மிகும்)',
        'மிகும்',
        `ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) வந்தால் ஒற்று மிகும்.`,
        curr,
        next,
        'வராத் துன்பம், ஓடாப் பையன், செல்லாக் காசு'
      ),
    };
  }

  // 4e. எண்ணுப்பெயர் (எட்டு, பத்து)
  if (EN_MIGUM_WORDS.has(prevBase)) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'en_migum',
        'எண்ணுப்பெயர் விதி (எட்டு, பத்து — வல்லினம் மிகும்)',
        'மிகும்',
        `'${prevBase}' என்ற எண்ணுப்பெயரின் பின் வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'எட்டுப் புத்தகம், பத்துப் பழம்'
      ),
    };
  }

  // 4f. இனி, தனி, மற்ற, போல, முன்னர், பின்னர், கடு, விள, தமிழ் மாதங்கள், மிகும் உரிச்சொற்கள்
  if (
    SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase) ||
    TAMIL_MONTHS.has(prevBase) ||
    curr.subType === 'idaichol_migum' ||
    curr.subType === 'uri_migum' ||
    (curr.pos === 'adverb_uri' && curr.subType !== 'uri_migaathu')
  ) {
    const title = TAMIL_MONTHS.has(prevBase)
      ? 'தமிழ் மாதப் பெயர் (வல்லினம் மிகும்)'
      : prevBase === 'போல'
        ? 'உவம உருபு (போல — வல்லினம் மிகும்)'
        : curr.pos === 'adverb_uri'
          ? 'உரிச்சொற்றொடர் (வல்லினம் மிகும்)'
          : `'${prevBase}' சிறப்புச் சொல் (வல்லினம் மிகும்)`;
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'uri_idaichol_migum',
        title,
        'மிகும்',
        `'${prevBase}' என்ற சொல்லின் பின் வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'தனித் தமிழ், பாம்பு போலச் சீறினான், சித்திரைத் திருவிழா, முன்னர்ப் பார்த்தோம், கடுச் சிறிது'
      ),
    };
  }

  // 4g. மகர ஈறு கெட்டு வல்லினம் மிகுதல் (மரப் பெட்டி, வட்டப் பலகை, இலக்கியச் சுவை)
  if (MAKARAM_KETTA_WORDS.has(prevBase)) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'makaram_ketta_migum',
        'மகர ஈறு கெட்டு வல்லினம் மிகுதல்',
        'மிகும்',
        `'${prevBase}ம்' என்ற சொல்லின் இறுதி மகரம் ('ம்') கெட்டு, அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'மரப் பெட்டி, வட்டப் பலகை, இலக்கியச் சுவை'
      ),
    };
  }

  // 4h. ஓரெழுத்து ஒருமொழி (பூ, கை, தீ, மா, தை, கோ...)
  if (isOrezhuthuOruMozhi(prevBase) && curr.pos !== 'pronoun') {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'orezhuthu_migum',
        'ஓரெழுத்து ஒருமொழி (வல்லினம் மிகும்)',
        'மிகும்',
        `ஓரெழுத்து ஒருமொழி ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'பூப் பறித்தாள், கைக் குழந்தை, தீப் பிடித்தது'
      ),
    };
  }

  // 4i. வன்தொடர்க் குற்றியலுகர வினையெச்சம் & பெயர்ச்சொல் (படித்துக் கொண்டார், பார்த்துப் படித்தான், எடுத்துச் சென்றான்)
  if (
    curr.ugaram?.type === 'van_thodar' &&
    (curr.pos === 'verb_vinaiyecham' || curr.pos === 'noun' || curr.isNounLike)
  ) {
    const detailedVanThodar = [
      `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase}${sandhiConsonant}் ${nextBase}.`,
      `• இலக்கண வகை: '${prevBase}' என்பதன் இறுதியில் உள்ள குற்றியலுகர எழுத்திற்கு முன்னால் வல்லின மெய்யெழுத்து வந்துள்ளதால், இது வன்தொடர்க் குற்றியலுகரம் ஆகும்.`,
      `• விதி: வன்தொடர்க் குற்றியலுகரத்தின் பின்னால் வல்லினம் (${sandhiConsonant}) வரும்போது இடையில் வல்லின ஒற்று ('${sandhiConsonant}்') மிகும்.`,
    ].join('\n');

    return {
      decision: 'migum',
      explanation: makeExplanation(
        'van_thodar_migum',
        'வன்தொடர்க் குற்றியலுகரம் (வல்லினம் மிகும்)',
        'மிகும்',
        detailedVanThodar,
        curr,
        next,
        'படித்துக் கொண்டார், பார்த்துப் படித்தான், எடுத்துச் சென்றான், கிழக்குப் பகுதி'
      ),
    };
  }

  // 4j-neg. ஆது-ஈற்று எதிர்மறை வினையெச்சம் (சொல்லாது போனான், வராதது? இல்லை: சொல்லாது, செய்யாது, நில்லாது)
  if (prevBase.endsWith('ாது') && next.isVerbLike && !SUTTU_MIGAATHU_WORDS.has(prevBase)) {
    return {
      decision: 'migum',
      explanation: makeExplanation(
        'vinaiyecham_migum',
        'ஆது-ஈற்று எதிர்மறை வினையெச்சம் (வல்லினம் மிகும்)',
        'மிகும்',
        `ஆது-ஈற்று எதிர்மறை வினையெச்சம் ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
        curr,
        next,
        'சொல்லாதுப் போனான், செய்யாதுத் தவிர்த்தான்'
      ),
    };
  }

  // 4j. வினையெச்சங்கள்: இகர ஈறு (ஓடிப் போனான்), யகர ஈறு (போய்ப் பார்), அகர ஈறு (செய்யப் போனான்)
  if (curr.pos === 'verb_vinaiyecham') {
    if (VINAIYECHAM_AAY_POY.has(prevBase) || prevBase.endsWith('ய்')) {
      return {
        decision: 'migum',
        explanation: makeExplanation(
          'vinaiyecham_migum',
          'யகர ஈற்று வினையெச்சம் (வல்லினம் மிகும்)',
          'மிகும்',
          `'${prevBase}' என்ற யகர ஈற்று வினையெச்சத்தின் பின் வல்லினம் (${sandhiConsonant}) மிகும்.`,
          curr,
          next,
          'போய்ப் பார், நன்றாய்ச் செய்'
        ),
      };
    }

    if (prevBase.endsWith('ி')) {
      return {
        decision: 'migum',
        explanation: makeExplanation(
          'vinaiyecham_migum',
          'இகர ஈற்று வினையெச்சம் (வல்லினம் மிகும்)',
          'மிகும்',
          `இகர ஈற்று வினையெச்சம் ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
          curr,
          next,
          'ஓடிப் போனான், தேடிக் கிடைத்தது'
        ),
      };
    }

    const lastLetter = getFirstTamilLetter(prevBase.slice(-1));
    // அகர ஈறு (செய்ய என்னும் வாய்ப்பாட்டு வினையெச்சம்): ends in consonant without vowel sign (not pulli)
    if (
      prevBase.endsWith('ய') ||
      prevBase.endsWith('க') ||
      prevBase.endsWith('ல') ||
      prevBase.endsWith('ள') ||
      prevBase.endsWith('ட') ||
      prevBase.endsWith('ற') ||
      prevBase.endsWith('த') ||
      prevBase.endsWith('ப') ||
      prevBase.endsWith('வ') ||
      (lastLetter && lastLetter.vowel === 'அ')
    ) {
      return {
        decision: 'migum',
        explanation: makeExplanation(
          'vinaiyecham_migum',
          "அகர ஈற்று வினையெச்சம் ('செய்ய' வாய்ப்பாடு — வல்லினம் மிகும்)",
          'மிகும்',
          `அகர ஈற்று வினையெச்சம் ('${prevBase}') அடுத்து வல்லினம் (${sandhiConsonant}) மிகும்.`,
          curr,
          next,
          'செய்யப் போனான், படிக்கச் சென்றான்'
        ),
      };
    }
  }

  // 4k. பெயர் + பெயர் (இருபெயரொட்டுப் பண்புத்தொகை, உவமைத்தொகை, வேற்றுமை உருபும் பயனும் உடன்தொக்க தொகை, ய்/ர்/ழ் ஈற்றுப் பெயர்)
  const isHumanTitleR = /(?:ோர்|அர்|ஆர்|இயர்|ஆசிரியர்|தலைவர்|அமைச்சர்|மாணவர்|நண்பர்|தொழிலாளர்|அறிஞர்|கவிஞர்|பெரியார்|பாரதியார்|வள்ளுவர்|கபிலர்)$/.test(prevBase);
  const isYRZhEndingNoun =
    (prevBase.endsWith('ய்') || prevBase.endsWith('ர்') || prevBase.endsWith('ழ்')) &&
    !isHumanTitleR &&
    !HUMAN_OR_DEITY_NOUNS.has(prevBase);

  if (
    curr.pos === 'noun' &&
    (next.pos === 'noun' || next.pos === 'case_inflected') &&
    !HUMAN_OR_DEITY_NOUNS.has(prevBase) &&
    !NOUN_COMPOUND_MIGAATHU_WORDS.has(prevBase) &&
    !NOUN_COMPOUND_MIGAATHU_WORDS.has(nextBase) &&
    (prevBase.endsWith('ை') || prevBase.endsWith('ி') || isYRZhEndingNoun)
  ) {
    const lastDecomp = getLastTamilLetter(prevBase);
    const endingVowelLabel = lastDecomp?.vowel
      ? `உயிரெழுத்து ('${lastDecomp.vowel}' - ${prevBase})`
      : prevBase.endsWith('ழ்')
        ? `ஒற்று ('ழ்' - ${prevBase})`
        : `நிலைமொழி ஈறு (${prevBase})`;

    const detailedCompoundExplanation = [
      `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase}${sandhiConsonant}் ${nextBase}.`,
      `• விளக்கம்: இதில் '${prevBase}' என்பது சிறப்புப் பெயராகவும், '${nextBase}' என்பது பொதுப் பெயராகவும் அமைந்துள்ளது.`,
      `• விதி: சிறப்புப் பெயர் முன்னும் பொதுப் பெயர் பின்னும் நின்று இடையே 'ஆகிய' என்னும் பண்பு உருபு மறைந்து வருவது இருபெயரொட்டுப் பண்புத்தொகை ஆகும். (மாற்றுப் பொருள்: '${prevBase}க்குரிய ${nextBase}' என நான்காம் வேற்றுமை உருபும் பயனும் உடன்தொக்க தொகையாகப் பொருள் கொண்டாலும் வல்லினம் மிகும்).`,
      `• ஒற்று மிகும் விதி: நிலைமொழியின் இறுதியில் ${endingVowelLabel} இருந்து, வருமொழியின் முதலில் வல்லின மெய்யெழுத்து ('${sandhiConsonant}' - ${nextBase}) வந்தால் இடையில் வல்லினம் ('${sandhiConsonant}்') மிகும். (க, ச, த, ப ஆகிய வல்லின எழுத்துகள் வருமொழி முதலாக வரும்போது மட்டுமே மிகும்; 'பனை மரம்' போன்று மகரம் முதலானால் மிகாது).`,
    ].join('\n');

    return {
      decision: 'migum',
      explanation: {
        ...makeExplanation(
          'thogai_migum',
          'இருபெயரொட்டுப் பண்புத்தொகை / நான்காம் வேற்றுமைத் தொகை',
          'மிகும்',
          detailedCompoundExplanation,
          curr,
          next,
          'சாரைப் பாம்பு (சாரை + பாம்பு), மல்லிகைப் பூ (மல்லிகை + பூ), பள்ளிப் பாடநூல் (பள்ளி + பாடநூல்)',
          'contextual'
        ),
        word1Pos: `சிறப்புப் பெயர் (${curr.posLabelTamil})`,
        word2Pos: `பொதுப் பெயர் (${next.posLabelTamil})`,
      },
    };
  }

  return null;
}

// துணைவினை ('கொள்') வடிவங்கள் — கொள்ள, கொள்ளவும், கொள்கிறேன் முதலியன வினையெச்சத்திற்குப் பின் சேர்ந்து வரும்
// ('கொண்டார்', 'கொண்டான்', 'கொண்டாள்' போன்ற இறந்தகால வடிவங்கள் பிரிந்து நிற்கும்: தெரிந்து கொண்டார் / படித்துக் கொண்டார்)
const THUNAI_VINAI_KOL_FORMS = new Set([
  'கொள்ள', 'கொள்ளவும்', 'கொள்ளுங்கள்', 'கொள்',
  'கொள்வோம்', 'கொள்வேன்', 'கொள்வான்', 'கொள்வாள்', 'கொள்வார்', 'கொள்வர்', 'கொள்ளும்',
  'கொள்கிறேன்', 'கொள்கிறோம்', 'கொள்கிறாய்', 'கொள்கிறீர்', 'கொள்கிறீர்கள்',
  'கொள்கிறான்', 'கொள்கிறாள்', 'கொள்கிறார்', 'கொள்கிறார்கள்', 'கொள்கிறது', 'கொள்கின்றன',
]);

// ============================================================================
// 4. Subject-Verb Agreement & Traditional Rules
// ============================================================================

type GenderNumberPerson =
  | 'male'
  | 'female'
  | 'honorific_sg'
  | 'honorific_pl'
  | 'neuter_sg'
  | 'neuter_pl'
  | '1st_sg'
  | '1st_pl'
  | '2nd_sg'
  | '2nd_pl';

const MALE_WORDS = new Set([
  'அண்ணன்', 'தம்பி', 'அப்பா', 'தந்தை', 'மகன்', 'தலைவன்', 'அரசன்',
  'சிறுவன்', 'மாணவன்', 'ஆசிரியன்', 'ஆண்', 'அமைச்சன்', 'அவன்', 'இவன்', 'எவன்',
]);
const FEMALE_WORDS = new Set([
  'அம்மா', 'தாய்', 'மகள்', 'தலைவி', 'அரசி', 'சிறுமி', 'மாணவி',
  'அக்கா', 'தங்கை', 'செல்வி', 'பெண்', 'ஆசிரியை', 'அவள்', 'இவள்', 'எவள்',
]);
const HONORIFIC_PL_WORDS = new Set([
  'குழந்தைகள்', 'பிள்ளைகள்', 'பெண்கள்', 'ஆண்கள்', 'மக்கள்', 'அவர்கள்', 'இவர்கள்', 'எவர்கள்',
]);

function inferSubjectGnp(m: MorphAnalysis): GenderNumberPerson | null {
  if (m.caseNumber || m.isVerbLike || m.pos === 'punctuation' || m.pos === 'number_digit') {
    return null;
  }
  if (!m.isSubjectCandidate && m.pos !== 'pronoun' && m.pos !== 'noun') {
    return null;
  }

  const w = m.baseWord;
  if (w === 'நான்') return '1st_sg';
  if (w === 'நாம்' || w === 'நாங்கள்') return '1st_pl';
  if (w === 'நீ') return '2nd_sg';
  if (w === 'நீங்கள்') return '2nd_pl';
  if (w === 'அவர்' || w === 'இவர்' || w === 'எவர்') return 'honorific_sg';
  if (w === 'அது' || w === 'இது' || w === 'எது' || w === 'அஃது' || w === 'இஃது') return 'neuter_sg';
  if (w === 'அவை' || w === 'இவை' || w === 'எவை') return 'neuter_pl';

  if (HONORIFIC_PL_WORDS.has(w) || w.endsWith('ர்கள்') || w.endsWith('மார்கள்')) return 'honorific_pl';
  if (MALE_WORDS.has(w) || (w.endsWith('ன்') && m.pos === 'noun')) return 'male';
  if (FEMALE_WORDS.has(w) || (w.endsWith('ள்') && m.pos === 'noun')) return 'female';
  if (w.endsWith('ர்') && m.pos === 'noun') return 'honorific_sg';
  if (w.endsWith('கள்')) return 'neuter_pl';
  if (m.isSubjectCandidate) return 'neuter_sg';

  return null;
}

function inferVerbGnp(word: string): GenderNumberPerson | null {
  if (!word) return null;
  if (word.endsWith('றேன்') || word.endsWith('தேன்') || word.endsWith('னேன்') || word.endsWith('பேன்') || word.endsWith('வேன்') || word.endsWith('ேன்')) return '1st_sg';
  if (word.endsWith('றோம்') || word.endsWith('தோம்') || word.endsWith('னோம்') || word.endsWith('போம்') || word.endsWith('ோம்')) return '1st_pl';
  if (word.endsWith('றீர்கள்') || word.endsWith('தீர்கள்') || word.endsWith('னீர்கள்') || word.endsWith('பீர்கள்') || word.endsWith('வீர்கள்') || word.endsWith('ீர்கள்')) return '2nd_pl';
  if (word.endsWith('றாய்') || word.endsWith('தாய்') || word.endsWith('னாய்') || word.endsWith('பாய்') || word.endsWith('வாய்') || word.endsWith('ாய்')) return '2nd_sg';
  if (word.endsWith('றான்') || word.endsWith('தான்') || word.endsWith('னான்') || word.endsWith('பான்') || word.endsWith('வான்') || word.endsWith('ான்')) return 'male';
  if (word.endsWith('றாள்') || word.endsWith('தாள்') || word.endsWith('னாள்') || word.endsWith('பாள்') || word.endsWith('வாள்') || word.endsWith('ாள்')) return 'female';
  if (
    word.endsWith('றார்கள்') || word.endsWith('தார்கள்') || word.endsWith('னார்கள்') ||
    word.endsWith('பார்கள்') || word.endsWith('வார்கள்') || word.endsWith('ார்கள்') ||
    word.endsWith('ந்தனர்') || word.endsWith('னர்')
  ) return 'honorific_pl';
  if (word.endsWith('றார்') || word.endsWith('தார்') || word.endsWith('னார்') || word.endsWith('பார்') || word.endsWith('வார்') || word.endsWith('ார்')) return 'honorific_sg';
  if (word.endsWith('றது') || word.endsWith('தது') || word.endsWith('னது') || word.endsWith('பது') || word.endsWith('வது') || word.endsWith('ந்தது') || word.endsWith('யது')) return 'neuter_sg';
  if (word.endsWith('றன') || word.endsWith('தன') || word.endsWith('னன') || word.endsWith('பன') || word.endsWith('வன') || word.endsWith('ந்தன')) return 'neuter_pl';
  return null;
}

function correctVerbEnding(verb: string, targetType: GenderNumberPerson): string {
  const suffixes = [
    { suffix: 'கிறார்கள்', len: 9 },
    { suffix: 'கின்றன', len: 6 },
    { suffix: 'க்கிறது', len: 7 },
    { suffix: 'கிறது', len: 5 },
    { suffix: 'ார்கள்', len: 6 },
    { suffix: 'ீர்கள்', len: 6 },
    { suffix: 'ந்தது', len: 5 },
    { suffix: 'ந்தன', len: 4 },
    { suffix: 'யது', len: 3 },
    { suffix: 'ான்', len: 3 },
    { suffix: 'ாள்', len: 3 },
    { suffix: 'ார்', len: 3 },
    { suffix: 'து', len: 2 },
    { suffix: 'ேன்', len: 3 },
    { suffix: 'ோம்', len: 3 },
    { suffix: 'ாய்', len: 3 },
  ];

  const matched = suffixes.find(s => verb.endsWith(s.suffix));
  if (!matched) return verb;

  const base = verb.slice(0, -matched.len);
  const suffix = matched.suffix;

  if (suffix.startsWith('கி')) {
    const k = suffix.includes('க்க') ? 'க்க' : 'க';
    const map: Record<GenderNumberPerson, string> = {
      male: `${k}ிறான்`,
      female: `${k}ிறாள்`,
      honorific_sg: `${k}ிறார்`,
      honorific_pl: `${k}ிறார்கள்`,
      neuter_sg: `${k}ிறது`,
      neuter_pl: `${k}ின்றன`,
      '1st_sg': `${k}ிறேன்`,
      '1st_pl': `${k}ிறோம்`,
      '2nd_sg': `${k}ிறாய்`,
      '2nd_pl': `${k}ிறீர்கள்`,
    };
    return base + map[targetType];
  }

  if (suffix.includes('ந்த')) {
    const map: Record<GenderNumberPerson, string> = {
      male: 'ந்தான்',
      female: 'ந்தாள்',
      honorific_sg: 'ந்தார்',
      honorific_pl: 'ந்தனர்',
      neuter_sg: 'ந்தது',
      neuter_pl: 'ந்தன',
      '1st_sg': 'ந்தேன்',
      '1st_pl': 'ந்தோம்',
      '2nd_sg': 'ந்தாய்',
      '2nd_pl': 'ந்தீர்கள்',
    };
    return base + map[targetType];
  }

  if (suffix === 'யது') {
    const map: Record<GenderNumberPerson, string> = {
      male: 'னான்',
      female: 'னாள்',
      honorific_sg: 'னார்',
      honorific_pl: 'னர்',
      neuter_sg: 'யது',
      neuter_pl: 'ன',
      '1st_sg': 'னேன்',
      '1st_pl': 'னோம்',
      '2nd_sg': 'னாய்',
      '2nd_pl': 'னீர்கள்',
    };
    return base + map[targetType];
  }

  const map: Record<GenderNumberPerson, string> = {
    male: 'ான்',
    female: 'ாள்',
    honorific_sg: 'ார்',
    honorific_pl: 'ார்கள்',
    neuter_sg: 'து',
    neuter_pl: 'ன',
    '1st_sg': 'ேன்',
    '1st_pl': 'ோம்',
    '2nd_sg': 'ாய்',
    '2nd_pl': 'ீர்கள்',
  };
  return base + map[targetType];
}

const GNP_REASON_LABELS: Record<GenderNumberPerson, string> = {
  male: 'ஆண்பால் ஒருமை',
  female: 'பெண்பால் ஒருமை',
  honorific_sg: 'மதிப்புக்குரிய ஒருமை',
  honorific_pl: 'பலர்பால் / மதிப்புக்குரிய பன்மை',
  neuter_sg: 'ஒன்றன்பால் (அஃறிணை ஒருமை)',
  neuter_pl: 'பலவின்பால் (அஃறிணை பன்மை)',
  '1st_sg': 'தன்மை ஒருமை',
  '1st_pl': 'தன்மை பன்மை',
  '2nd_sg': 'முன்னிலை ஒருமை',
  '2nd_pl': 'முன்னிலை பன்மை',
};

// ============================================================================
// 5. Main Check Engine Runner
// ============================================================================

export function runTamilGrammarCheck(text: string, config?: any): WordAnalysis[] {
  if (!text || !text.trim()) return [];

  const rawWords = text.trim().split(/\s+/);
  const cleanWords = rawWords.map(w => getCleanTamilWord(w));

  if (config && config.globalEnabled === false) {
    return rawWords.map((original, i) => ({
      index: i,
      original,
      cleaned: cleanWords[i],
      status: 'correct',
      reasons: [],
      detailedReasons: [],
      sandhiDecision: 'none',
    }));
  }

  // Detect line breaks & punctuation boundaries between adjacent tokens
  let lastIndex = 0;
  const wordNewlines = new Array<boolean>(rawWords.length).fill(false);
  for (let i = 0; i < rawWords.length; i++) {
    const word = rawWords[i];
    const wordIdx = text.indexOf(word, lastIndex);
    if (i > 0 && wordIdx !== -1) {
      const betweenText = text.substring(lastIndex, wordIdx);
      if (betweenText.includes('\n') || betweenText.includes('\r')) {
        wordNewlines[i - 1] = true;
      }
    }
    if (wordIdx !== -1) {
      lastIndex = wordIdx + word.length;
    }
  }

  const hasPunctuationEnd = /[0-9.,?!;:""''“’‘()\[\]{}=+\-*%#@$&~\/]+$/;
  const hasPunctuationStart = /^[0-9.,?!;:""''“’‘()\[\]{}=+\-*%#@$&~\/]+/;
  const isBoundary = new Array<boolean>(rawWords.length).fill(false);
  for (let i = 0; i < rawWords.length - 1; i++) {
    if (
      wordNewlines[i] ||
      hasPunctuationEnd.test(rawWords[i]) ||
      hasPunctuationStart.test(rawWords[i + 1])
    ) {
      isBoundary[i] = true;
    }
  }

  // Contextual morphological analysis
  const morphList = analyzeSentenceMorphology(rawWords, isBoundary);
  const customSandhiRules: CustomSandhiRule[] | undefined = config?.customSandhiRules;

  const results: WordAnalysis[] = rawWords.map((original, i) => {
    const curr = morphList[i];
    const next = morphList[i + 1];

    const posInfo: WordPosInfo = {
      word: curr.cleaned,
      baseWord: curr.baseWord,
      pos: curr.pos,
      posLabelTamil: curr.posLabelTamil,
      subType: curr.subType,
      subTypeTamil: curr.subTypeTamil,
      nextWord: next?.baseWord,
      nextPos: next?.pos,
      nextPosLabelTamil: next?.posLabelTamil,
      caseNumber: curr.caseNumber,
      caseOrCompound: curr.subTypeTamil,
      ugaramType: curr.ugaram?.tamilLabel,
      morphReason: curr.morphReason,
    };

    const item: WordAnalysis = {
      index: i,
      original,
      cleaned: cleanWords[i],
      status: 'correct',
      reasons: [],
      detailedReasons: [],
      posInfo,
      sandhiDecision: 'none',
    };

    if (!next) return item;

    // 0.5. துணைவினை ('கொள்') இணைப்பு விதி:
    // வினையெச்சம் + கொள்ள / கொள்ளவும் / கொள்கிறேன் / கொண்டேன் ... -> சேர்ந்து ஒரே சொல்லாக வர வேண்டும்
    // (வன்தொடர்/இகர ஈறு -> 'க்' மிகும்; மென்தொடர்/இடைத்தொடர் -> 'க்' மிகாமல் சேரும்)
    if (
      !isBoundary[i] &&
      curr.pos === 'verb_vinaiyecham' &&
      curr.baseWord !== 'கொண்டு' &&
      next.baseWord &&
      THUNAI_VINAI_KOL_FORMS.has(next.baseWord) &&
      isGrammarRuleActive('thunai_vinai_join', 'none', config)
    ) {
      const shouldDoubleK =
        curr.ugaram?.type === 'van_thodar' ||
        curr.subType === 'ikara_eetru' ||
        curr.subType === 'yakara_eetru' ||
        curr.subType === 'akara_eetru';
      const joinSandhi = shouldDoubleK ? 'க்' : '';
      const mergedWord = `${curr.baseWord}${joinSandhi}${next.cleaned}`;
      const exp: GrammarExplanation = {
        ruleId: 'thunai_vinai_join',
        ruleTitle: shouldDoubleK
          ? 'துணைவினைப் புணர்ச்சி (சேர்ந்து வரும் + வல்லினம் மிகும்)'
          : 'துணைவினைப் புணர்ச்சி (சேர்ந்து வரும் + வல்லினம் மிகாது)',
        category: 'புணர்ச்சி',
        explanation: shouldDoubleK
          ? `'${curr.baseWord}' (${curr.subTypeTamil || 'வினையெச்சம்'}) + '${next.baseWord}' ('கொள்' துணைவினை) ஆகிய இரண்டும் பிரிந்து நில்லாமல் ஒரே கூட்டுவினைச் சொல்லாகச் சேர்ந்து வர வேண்டும். நிலைமொழி ${curr.subTypeTamil || 'வன்தொடர்/இகர ஈற்று வினையெச்சம்'} என்பதால் இணையும்போது இடையில் 'க்' ஒற்று மிகும் → '${mergedWord}'.`
          : `'${curr.baseWord}' (${curr.subTypeTamil || 'வினையெச்சம்'}) + '${next.baseWord}' ('கொள்' துணைவினை) ஆகிய இரண்டும் பிரிந்து நில்லாமல் ஒரே கூட்டுவினைச் சொல்லாகச் சேர்ந்து வர வேண்டும். நிலைமொழி ${curr.subTypeTamil || 'மென்தொடர்/இடைத்தொடர் வினையெச்சம்'} என்பதால் இடையில் வல்லினம் மிகாமல் இணையும் → '${mergedWord}'.`,
        example: 'தெரிவித்துக்கொள்கிறேன், படித்துக்கொள்ளவும், புரிந்துகொள்ள, தெரிந்துகொள்ள, அறிந்துகொள்ள',
        word1Pos: curr.subTypeTamil || curr.posLabelTamil,
        word2Pos: 'துணைவினை (கொள்)',
        confidence: 'certain',
      };

      item.status = 'grammar-error';
      item.suggestion = mergedWord;
      item.mergeWithNext = true;
      item.ruleId = 'thunai_vinai_join';
      item.sandhiDecision = shouldDoubleK ? 'migum' : 'migathu';
      item.detailedReasons!.push(exp);
      item.reasons.push(exp.explanation);
      return item;
    }

    // 1. Evaluate Sandhi (ஒற்றுப்பிழை)
    const sandhiEval = evaluateSandhiPair(curr, next, isBoundary[i], customSandhiRules);
    if (sandhiEval && isGrammarRuleActive(sandhiEval.explanation.ruleId, sandhiEval.decision, config)) {
      item.sandhiDecision = sandhiEval.decision;
      item.ruleId = sandhiEval.explanation.ruleId;

      const sandhiChar = getInitialSandhiConsonant(next.baseWord);

      if (sandhiEval.decision === 'migum') {
        if (!curr.hasAttachedSandhi && sandhiChar) {
          item.status = 'grammar-add';
          item.suggestion = original + sandhiChar + '\u0BCD';
          item.detailedReasons!.push(sandhiEval.explanation);
          item.reasons.push(sandhiEval.explanation.explanation);
        } else {
          // Already has the right sandhi; record explanation for inspection
          item.detailedReasons!.push(sandhiEval.explanation);
        }
      } else if (sandhiEval.decision === 'migathu') {
        if (curr.hasAttachedSandhi) {
          item.status = 'grammar-del';
          item.suggestion = original.slice(0, -2);
          item.detailedReasons!.push(sandhiEval.explanation);
          item.reasons.push(sandhiEval.explanation.explanation);
        } else {
          item.detailedReasons!.push(sandhiEval.explanation);
        }
      }
    }

    // 2. Traditional Rules: ஓர் / ஒரு, ஈர் / இரு, அஃது / அது
    if (
      item.status === 'correct' &&
      !isBoundary[i] &&
      next.baseWord &&
      isGrammarRuleActive('uyir_sandhi', 'none', config)
    ) {
      const nextFirst = next.baseWord[0];
      for (const pair of TRADITIONAL_UYIRMEY_PAIRS) {
        if (curr.baseWord === pair.beforeVowel && MEY_SET.has(nextFirst)) {
          const exp = makeExplanation(
            'uyir_sandhi',
            'உயிர்-மெய் மரபு விதி',
            'எழுத்து',
            `மெய்யெழுத்துச் சொல்லுக்கு ('${next.baseWord}') முன் '${pair.beforeConsonant}' என்பதே வர வேண்டும்.`,
            curr,
            next,
            `${pair.beforeConsonant} ${next.baseWord}`
          );
          item.status = 'grammar-error';
          item.suggestion = pair.beforeConsonant;
          item.ruleId = 'uyir_sandhi';
          item.detailedReasons!.push(exp);
          item.reasons.push(exp.explanation);
          break;
        }
        if (curr.baseWord === pair.beforeConsonant && UYIR_SET.has(nextFirst)) {
          const exp = makeExplanation(
            'uyir_sandhi',
            'உயிர்-மெய் மரபு விதி',
            'எழுத்து',
            `உயிரெழுத்துச் சொல்லுக்கு ('${next.baseWord}') முன் '${pair.beforeVowel}' வருவதே மரபு.`,
            curr,
            next,
            `${pair.beforeVowel} ${next.baseWord}`
          );
          item.status = 'grammar-error';
          item.suggestion = pair.beforeVowel;
          item.ruleId = 'uyir_sandhi';
          item.detailedReasons!.push(exp);
          item.reasons.push(exp.explanation);
          break;
        }
      }
    }

    return item;
  });

  // 3. Subject-Verb Agreement (திணை, பால், எண், இட இயைபு) per clause/sentence
  if (isGrammarRuleActive('verb_agreement', 'none', config)) {
    let clauseStart = 0;
    for (let i = 0; i < rawWords.length; i++) {
      const atEnd = i === rawWords.length - 1 || isBoundary[i];
      if (!atEnd) continue;

      const clauseIndices: number[] = [];
      for (let k = clauseStart; k <= i; k++) {
        if (morphList[k].pos !== 'punctuation') {
          clauseIndices.push(k);
        }
      }
      clauseStart = i + 1;

      if (clauseIndices.length < 2) continue;

      const verbIdx = clauseIndices[clauseIndices.length - 1];
      const verbMorph = morphList[verbIdx];
      if (verbMorph.pos !== 'verb_finite' || results[verbIdx].status !== 'correct') continue;

      const verbGnp = inferVerbGnp(verbMorph.baseWord);
      if (!verbGnp) continue;

      // Find the closest unambiguous subject candidate in the clause
      let subjectIdx = -1;
      let subjectGnp: GenderNumberPerson | null = null;
      for (const idx of clauseIndices) {
        if (idx === verbIdx) continue;
        const gnp = inferSubjectGnp(morphList[idx]);
        if (gnp) {
          subjectIdx = idx;
          subjectGnp = gnp;
          break;
        }
      }

      if (subjectIdx !== -1 && subjectGnp && subjectGnp !== verbGnp) {
        const corrected = correctVerbEnding(verbMorph.baseWord, subjectGnp);
        if (corrected !== verbMorph.baseWord) {
          const reasonText = `${GNP_REASON_LABELS[subjectGnp]} எழுவாய்க்குப் பின் (${morphList[subjectIdx].baseWord}) வினைமுற்று '${corrected}' என முடிய வேண்டும்.`;
          const exp: GrammarExplanation = {
            ruleId: 'verb_agreement',
            ruleTitle: 'திணை, பால், எண், இட இயைபு',
            category: 'தொடர்',
            explanation: reasonText,
            example: `${morphList[subjectIdx].baseWord} ${corrected}`,
            word1Pos: morphList[subjectIdx].posLabelTamil,
            word2Pos: verbMorph.posLabelTamil,
            confidence: 'contextual',
          };
          results[verbIdx].status = 'grammar-error';
          results[verbIdx].suggestion = corrected;
          results[verbIdx].ruleId = 'verb_agreement';
          results[verbIdx].detailedReasons!.push(exp);
          results[verbIdx].reasons.push(reasonText);
        }
      }
    }
  }

  return results;
}

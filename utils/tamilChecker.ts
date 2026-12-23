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
import { ensureWasmTamilReady, evaluateSandhiPairWasm } from './wasmTamilEngine';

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
  marabu_vazhuu: { dbCategory: 'general', dbRuleCode: 'marabu_vazhuu' },
  mayangoli_dannagaram: { dbCategory: 'general', dbRuleCode: 'mayangoli_dannagaram' },
  literary_author_skip: { dbCategory: 'general', dbRuleCode: 'literary_author_skip' },
  verb_agreement: { dbCategory: 'finite_verb', dbRuleCode: 'verb_agreement' },
  subject_predicate: { dbCategory: 'singular_plural', dbRuleCode: 'subject_predicate' },
  GR_AGREE_01: { dbCategory: 'singular_plural', dbRuleCode: 'GR_AGREE_01' },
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
  'இனி', 'தனி', 'மற்ற', 'மற்றை', 'மற்று', 'பொது', 'நடு', 'முழு', 'திரு', 'புது',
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
  'மனைவி', 'கணவன்', 'சகோதரி', 'சகோதரன்', 'தோழி', 'நண்பன்',
  'பாட்டி', 'தாத்தா', 'மாமா', 'அத்தை', 'மாணவி', 'தலைவி', 'அரசி', 'அரசன்',
  'ஆசிரியர்', 'தலைவர்', 'அமைச்சர்', 'மாணவர்', 'நண்பர்', 'தக்கோர்',
  'கவிமணி', 'மகாகவி', 'பாவேந்தர்', 'புரட்சிக்கவி', 'கலைஞர்', 'பேரறிஞர்', 'மூதறிஞர்',
  'கண்ணகி', 'காளி', 'வள்ளி', 'கூனி', 'முருகன்', 'சிவன்',
]);

const MAKARAM_KETTA_WORDS = new Set([
  'மர', 'வட்ட', 'பழ', 'குள', 'நில', 'இலக்கிய', 'வாக்கிய', 'முக்கிய',
  'ஐக்கிய', 'ஆரோக்கிய', 'பாக்கிய', 'எல்லா', 'பண', 'குண', 'தள', 'கால', 'மன',
  'மத', 'சமூக', 'நகர', 'வணிக', 'அழக', 'பயண', 'தங்க', 'வண்ண',
  'புத்தக', 'பாட', 'நாடக', 'சிற்ப', 'ஓவிய', 'காவிய', 'கணித', 'சரித்திர',
  'விஞ்ஞான', 'தர்ம', 'அற', 'ஞான', 'வேத', 'தேச', 'குடும்ப', 'சங்க',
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
  'கீழே', 'மேலே', 'உள்ளே', 'வெளியே', 'முன்னே', 'பின்னே', 'அருகே', 'எதிரே', 'நடுவே',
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

// 'குறித்து', 'பற்றி', 'தொடர்பாக', 'காண்க' போன்ற சொல்லுருபுகளுக்கு முன் பெயர்ச்சொற்கள் வரும்போது வல்லினம் மிகாது
const NEXT_SOLLURUPU_MIGAATHU_WORDS = new Set([
  'பற்றி', 'குறித்து', 'தொடர்பாக', 'காண்க',
]);

// எழுவாய்த் தொடரில் பயனிலையாக வரும் குறிப்பு வினைமுற்றுகள் (கூற்று தவறு, கூற்று சரி)
const PREDICATE_MIGAATHU_WORDS = new Set([
  'தவறு', 'சரி',
]);

// ஆட்பெயர்கள் / பிறமொழிப் பெயர்கள் (முதல் பெயர் + குடும்பப் பெயர்)
const COMMON_PERSON_NAME_WORDS = new Set([
  'ஜெசி', 'தாமஸ்', 'மேரி', 'பெர்னாண்டஸ்', 'ரவி', 'சந்திரன்',
  'ஜான்', 'பீட்டர்', 'பால்', 'டேவிட்', 'மைக்கேல்', 'சார்லஸ்', 'வில்லியம்',
  'ராபர்ட்', 'ரிச்சர்ட்', 'எட்வர்ட்', 'ஜார்ஜ்', 'ஆல்பர்ட்', 'ஜேம்ஸ்',
  'கிறிஸ்டோபர்', 'அலெக்சாண்டர்', 'விக்டர்', 'ஹென்றி', 'லூயிஸ்', 'ஃபிரான்சிஸ்',
  'மரியா', 'சோபியா', 'எலிசபெத்', 'ஆனி', 'நியூட்டன்', 'ஐன்ஸ்டீன்', 'எடிசன்',
  'டார்வின்', 'கலீலியோ', 'சேக்ஸ்பியர்',
]);

function isForeignOrPersonNameWord(word: string): boolean {
  if (!word) return false;
  if (COMMON_PERSON_NAME_WORDS.has(word) || TAMIL_PERSONAL_NAMES.has(word)) return true;
  if (TAMIL_PERSON_NAME_SUFFIXES.some((s) => word.length > s.length + 1 && word.endsWith(s))) return true;
  // Grantha letters (ஜ, ஷ, ஸ, ஹ) or foreign transliteration endings (-ஸ், -ட்ஸ், -ன்ஸ், -க்ஸ்)
  if (/[ஜஷஸஹ]|க்ஷ/.test(word) && word.length >= 2) return true;
  if (/(?:ஸ்|ன்ஸ்|ட்ஸ்|க்ஸ்)$/.test(word) && word.length > 3) return true;
  return false;
}

const PROFESSION_TITLE_REGEX = /(?:பொறியாளர்|மருத்துவர்|வழக்கறிஞர்|ஆசிரியர்|பேராசிரியர்|விரிவுரையாளர்|ஆய்வாளர்|அறிவியலாளர்|விஞ்ஞானி|அதிகாரி|மேலாளர்|இயக்குநர்|செயலாளர்|பொருளாளர்|தலைவர்|அமைச்சர்|முதல்வர்|எழுத்தாளர்|படைப்பாளர்|ஓவியர்|கவிஞர்|பாடகர்|நடிகர்|வீரர்|தொழிலாளர்|பணியாளர்|உதவியாளர்|ஆலோசகர்|நிபுணர்|வல்லுநர்|ஆளர்|ாளர்)$/;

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

function isClauseSubjectBeforePassivePredicate(
  morphList: MorphAnalysis[],
  index: number,
  isBoundary: boolean[]
): boolean {
  const curr = morphList[index];
  if (!curr || curr.caseNumber || curr.baseWord.endsWith('ம்')) return false;
  if (
    MAKARAM_KETTA_WORDS.has(curr.baseWord) ||
    curr.subType === 'makaram_ketta' ||
    curr.baseWord.endsWith('லய')
  ) {
    return false;
  }
  if (!(curr.pos === 'noun' || curr.isNounLike || curr.isSubjectCandidate)) return false;

  let sawInstrumentalAgent = false;
  for (let j = index + 1; j < morphList.length && j <= index + 6; j++) {
    const tok = morphList[j];
    const base = tok.baseWord;
    if (
      tok.caseNumber === 3 ||
      /(?:ஆல்|த்தால்|ரால்)$/.test(base)
    ) {
      sawInstrumentalAgent = true;
    }
    if (
      sawInstrumentalAgent &&
      /(?:ப்பட்டது|பட்டது|பட்டன|பட்டார்|பட்டார்|பட்டாள்)$/.test(base)
    ) {
      return true;
    }
    if (isBoundary[j]) break;
  }
  return false;
}

function evaluateSandhiPair(
  curr: MorphAnalysis,
  next: MorphAnalysis,
  isBoundary: boolean,
  customSandhiRules?: CustomSandhiRule[],
  isClauseEluvai = false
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

  // 1. Custom Sandhi Rules (Admin/User overrides) & WASM fast-path
  const wasmFast = evaluateSandhiPairWasm(curr.original || prevBase, nextBase, customSandhiRules);
  if (wasmFast && (wasmFast.decision === 'migum' || wasmFast.decision === 'migathu') && wasmFast.ruleId === 'custom_sandhi') {
    const isDouble = wasmFast.decision === 'migum';
    return {
      decision: wasmFast.decision,
      explanation: makeExplanation(
        wasmFast.ruleId,
        wasmFast.ruleTitle,
        isDouble ? 'மிகும்' : 'மிகா',
        wasmFast.explanation,
        curr,
        next,
        wasmFast.example
      ),
    };
  }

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

  // 3a-2. நூல் / பொருள் பெயரை அடுத்து 'போன்றவை', 'போல', 'போலிருக்கும்', 'போல்', 'முதலியவை' போன்ற உவம உருபுகள் வரும்போது வல்லினம் மிகாது
  if (
    NEXT_IDAICHOL_MIGAATHU_WORDS.has(nextBase) ||
    /^(?:போன்ற|முதலிய|ஆகிய)(?:வை|ன|வற்றை|வற்றின்|வற்றிற்கு|வற்றுக்கு|வற்றால்|வற்றில்|வர்கள்|வர்களை)?$/.test(nextBase) ||
    /^(?:போல|போல்|போலி(?:ருக்கும்|ருந்த|ருந்தது|ருந்தன|ருக்கின்ற)|போலு(?:ள்ள|ம்)|போலா(?:ன|க))(?:வே|வும்)?$/.test(nextBase)
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'next_idaichol_migaathu',
        `'${nextBase}' உவம உருபு / இடைச்சொல் தொடர் (வல்லினம் மிகா இடம்)`,
        'மிகா',
        `'${prevBase}' என்ற பெயர்ச்சொல்லைத் தொடர்ந்து '${nextBase}' என்ற உவம உருபு/இடைச்சொல் வரும்போது வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'மலை போலிருக்கும், பாவை விளக்கு போன்றவை, திருக்குறள் போன்ற'
      ),
    };
  }

  // 3a-3. 'பற்றி', 'குறித்து', 'தொடர்பாக', 'காண்க' போன்ற சொல்லுருபுகளுக்கு முன் பெயர்ச்சொற்கள் வரும்போது வல்லினம் மிகாது
  if (
    NEXT_SOLLURUPU_MIGAATHU_WORDS.has(nextBase) &&
    !(curr.pos === 'case_inflected' && (curr.caseNumber === 2 || curr.caseNumber === 4))
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'next_sollurupu_migaathu',
        `'${nextBase}' சொல்லுருபுத் தொடர் (வல்லினம் மிகா இடம்)`,
        'மிகா',
        `'குறித்து', 'பற்றி', 'தொடர்பாக', 'காண்க' போன்ற சொல்லுருபுகளுக்கு முன் பெயர்ச்சொல் ('${prevBase}') வரும்போது வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'கல்வி பற்றிப் பேசினார், தமிழ் பற்றி எழுதினார், படம் பற்றி விவாதித்தனர், கூத்து பற்றி எழுதுக'
      ),
    };
  }

  // 3a-4. ஆட்பெயர்கள் (முதல் பெயர் + தந்தை/குடும்பப் பெயர்) இணையும்போது வல்லினம் மிகாது
  if (
    curr.pos === 'noun' &&
    !curr.caseNumber &&
    next.pos === 'noun' &&
    isForeignOrPersonNameWord(prevBase) &&
    isForeignOrPersonNameWord(nextBase)
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'person_name_migaathu',
        'ஆட்பெயர் / முழுப் பெயர் தொடர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `ஆட்பெயர்கள் / பிறமொழி முழுப் பெயர்கள் ('${prevBase} ${nextBase}') இணையும்போது வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'ரவி சந்திரன், மேரி பெர்னாண்டஸ், ஜெசி தாமஸ்'
      ),
    };
  }

  // 3a-5. இடப்பெயர் + பதவி/தொழில் பெயர் (எ.கா: விண்வெளி பொறியாளர்) — வல்லினம் மிகாது
  if (
    curr.pos === 'noun' &&
    !curr.caseNumber &&
    !MAKARAM_KETTA_WORDS.has(prevBase) &&
    curr.subType !== 'makaram_ketta' &&
    curr.ugaram?.type !== 'van_thodar' &&
    next.pos === 'noun' &&
    PROFESSION_TITLE_REGEX.test(nextBase)
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'place_profession_migaathu',
        'இடப்பெயர் + பதவி/தொழில் பெயர் (வல்லினம் மிகா இடம்)',
        'மிகா',
        `'${prevBase}' என்ற இடப்பெயரைத் தொடர்ந்து '${nextBase}' என்ற பதவி/தொழில் பெயர் வரும்போது இடையில் வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'விண்வெளி பொறியாளர்'
      ),
    };
  }

  // 3a-6. உயர்திணை 'ர்' ஈற்றுப் பெயர் + பெயர்ச்சொல் (ஆறாம் வேற்றுமைத் தொகை: முதியோர் தினத்தில், தமிழர் திருநாள், கபிலர் பாட்டு)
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

  // 3a-7. ரகர ஈற்றுச் சொல் ('ர்') — நவீனத் தமிழ் இலக்கணப் பொதுவிதிப்படி வல்லினம் மிகாது (எ.கா: பேரிடர் காலங்களில், மலர் கூடை, தமிழர் பண்பாடு, போர் கருவி)
  if (
    curr.pos === 'noun' &&
    !curr.caseNumber &&
    prevBase.endsWith('ர்') &&
    prevBase !== 'தண்ணீர்' &&
    (next.pos === 'noun' || next.pos === 'case_inflected')
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'rakara_eetru_migaathu',
        "ரகர ஈற்றுச் சொல் ('ர்' — வல்லினம் மிகா இடம்)",
        'மிகா',
        `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase} ${nextBase}.\n• ரகர ஈற்று விதி: நிலைமொழியின் இறுதி எழுத்து 'ர்' (இடையின மெய்) ஆக நிற்கும்போது, நவீனத் தமிழ் இலக்கணப் பொதுவிதிப்படியும் பாடநூல் நெறிமுறையின்படியும் ரகர ஈற்றுச் சொற்களின் பின் வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'பேரிடர் காலங்களில், மலர் கூடை, தமிழர் பண்பாடு, போர் கருவி'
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
  const isPredicateEluvai =
    !curr.caseNumber &&
    (curr.isSubjectCandidate || curr.pos === 'noun' || curr.isNounLike) &&
    !isOrezhuthuOruMozhi(prevBase) &&
    PREDICATE_MIGAATHU_WORDS.has(nextBase);
  const isNounSubject =
    curr.isSubjectCandidate &&
    !isOrezhuthuOruMozhi(prevBase) &&
    curr.ugaram?.type !== 'van_thodar' &&
    (next.pos === 'verb_finite' || next.pos === 'verb_viyangol');
  if (
    isClauseEluvai ||
    (isPronounSubject
      ? next.isVerbLike || next.pos === 'adjective_kurippu' || next.pos === 'noun'
      : (isNounSubject || isPredicateEluvai))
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

  // 3g. இரண்டாம் வேற்றுமைத் தொகை ('ஐ' உருபு மறைந்து வரும்போது வல்லினம் மிகாது)
  // எ.கா: அறிவிப்பு தயார் செய்க, அட்டவணை தயாரிக்க, கட்டுரை படைக்க, கடிதம் எழுது
  if (
    curr.pos === 'noun' &&
    !curr.caseNumber &&
    !isOrezhuthuOruMozhi(prevBase) &&
    !MAKARAM_KETTA_WORDS.has(prevBase) &&
    curr.subType !== 'makaram_ketta' &&
    !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase) &&
    (next.isVerbLike || nextBase === 'தயார்')
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'case_2_thogai_migaathu',
        "இரண்டாம் வேற்றுமைத் தொகை ('ஐ' மறைந்து வருவது — வல்லினம் மிகாது)",
        'மிகா',
        `• சொல் பிரிப்பு: ${prevBase} + ${nextBase} = ${prevBase} ${nextBase}.\n• இரண்டாம் வேற்றுமைத் தொகை: '${prevBase}' என்பது செயப்படுபொருளாக ('${prevBase}' + ஐ மறைந்து) வந்துள்ளது. தமிழ் இலக்கண விதிப்படி, இரண்டாம் வேற்றுமைத் தொகையில் (உருபு மறைந்து வரும்போது) வல்லின ஒற்று (${sandhiConsonant}்) மிகாது.`,
        curr,
        next,
        'கடிதம் எழுது, கட்டுரை படைக்க, அறிவிப்பு தயார் செய்க, அட்டவணை தயாரிக்க'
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

  // 3m-2. உயர்திணை 'ர்' ஈற்றுப் பெயர் + பெயர்ச்சொல் — moved above rakara_eetru_migaathu (3a-6) for priority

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

  const isEeOoClitic =
    prevBase.length > 2 &&
    (prevBase.endsWith('ோ') || prevBase.endsWith('ே')) &&
    (curr.pos === 'pronoun' || curr.pos === 'particle') &&
    !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase);

  const isUmConcessive =
    prevBase.length > 3 &&
    (prevBase.endsWith('ாலும்') || prevBase.endsWith('எனினும்') || prevBase.endsWith('ஆயினும்') ||
     prevBase.endsWith('போதிலும்') || prevBase.endsWith('ஆகிலும்') ||
     (curr.pos === 'verb_vinaiyecham' && prevBase.endsWith('ும்')));

  if (
    IDAICHOL_MIGAATHU_WORDS.has(prevBase) ||
    curr.subType === 'uri_migaathu' ||
    curr.subType === 'idaichol_migaathu' ||
    curr.subType === 'uvamai_migaathu' ||
    isAaQuestion ||
    isEeOoClitic ||
    isUmConcessive ||
    (curr.pos === 'particle' && curr.subType !== 'idaichol_migum' && !SPECIAL_MIGUM_PREFIX_WORDS.has(prevBase))
  ) {
    return {
      decision: 'migathu',
      explanation: makeExplanation(
        'idaichol_migaathu',
        curr.subType === 'uri_migaathu'
          ? 'உரிச்சொல் (நனி, கடி, மா — வல்லினம் மிகாது)'
          : isAaQuestion || isEeOoClitic
            ? 'வினா / தேற்ற இடைச்சொல் (ஆ, ஏ, ஓ — வல்லினம் மிகாது)'
            : isUmConcessive
              ? 'உம்மை ஈற்று எச்சம் (வந்தும், சொன்னாலும் — வல்லினம் மிகாது)'
              : 'இடைச்சொல் (வல்லினம் மிகா இடம்)',
        'மிகா',
        curr.subType === 'uri_migaathu'
          ? `'${prevBase}' என்ற உரிச்சொல்லின் பின் வல்லினம் மிகாது.`
          : isAaQuestion || isEeOoClitic
            ? `'${prevBase}' என வினா/தேற்ற இடைச்சொல்லில் (ஆ, ஏ, ஓ) முடியும் சொல்லின் பின் வல்லினம் மிகாது.`
            : isUmConcessive
              ? `'${prevBase}' என்ற 'உம்' ஈற்று எச்சம்/இடைச்சொல்லின் பின் வல்லினம் மிகாது.`
              : `'${prevBase}' என்ற இடைச்சொல்லின் பின் வல்லினம் மிகாது.`,
        curr,
        next,
        curr.subType === 'uri_migaathu'
          ? 'நனி சிறந்தது, கடி நகர், மா பெரிய'
          : isAaQuestion || isEeOoClitic
            ? 'அவனா சொன்னான், அவனோ பேசினான், அவனே தந்தான்'
            : isUmConcessive
              ? 'வந்தும் பேசவில்லை, சொன்னாலும் கேட்கவில்லை'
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
          'தேடிப் பார்த்தான், எழுதிப் பழகினான், அகரவரிசைப்படுத்திப் பொருள் தருக, ஓடிப் போனான்'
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
    (prevBase.endsWith('ய்') || prevBase.endsWith('ழ்')) &&
    !isHumanTitleR &&
    !HUMAN_OR_DEITY_NOUNS.has(prevBase);

  if (
    curr.pos === 'noun' &&
    (next.pos === 'noun' || next.pos === 'case_inflected') &&
    !HUMAN_OR_DEITY_NOUNS.has(prevBase) &&
    !NOUN_COMPOUND_MIGAATHU_WORDS.has(prevBase) &&
    !NOUN_COMPOUND_MIGAATHU_WORDS.has(nextBase) &&
    (prevBase.endsWith('ை') || prevBase.endsWith('ி') || isYRZhEndingNoun || prevBase === 'தண்ணீர்')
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
const INANIMATE_N_ENDINGS = new Set(['சூரியன்', 'சந்திரன்', 'புதன்', 'வியாழன்', 'இறைவன்']);
// In inferSubjectGnp: check INANIMATE_N_ENDINGS before male -ன் heuristic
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
  if (w.endsWith('கள்')) return 'neuter_pl';
  if (INANIMATE_N_ENDINGS.has(w)) return 'neuter_sg';
  if (MALE_WORDS.has(w) || (w.endsWith('ன்') && m.pos === 'noun')) return 'male';
  if (FEMALE_WORDS.has(w) || (w.endsWith('ள்') && m.pos === 'noun')) return 'female';
  if (w.endsWith('ர்') && m.pos === 'noun') return 'honorific_sg';
  if (m.isSubjectCandidate) return 'neuter_sg';

  return null;
}

function inferVerbGnp(word: string): GenderNumberPerson | null {
  if (!word) return null;
  // எதிர்மறை வினைமுற்று (எ.கா: தெரிவதில்லை, வருவதில்லை) ஒருமை-பன்மைக்குப் பொதுவானது
  if (word.endsWith('இல்லை') || word.endsWith('தில்லை') || word.endsWith('வதில்லை')) return null;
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
  if (word.length > 3 && (word.endsWith('றார்') || word.endsWith('தார்') || word.endsWith('னார்') || word.endsWith('பார்') || word.endsWith('வார்') || word.endsWith('ார்'))) return 'honorific_sg';
  if (word.endsWith('றது') || word.endsWith('தது') || word.endsWith('னது') || word.endsWith('பது') || word.endsWith('வது') || word.endsWith('ந்தது') || word.endsWith('யது')) return 'neuter_sg';
  if (word.endsWith('றன') || word.endsWith('தன') || word.endsWith('னன') || word.endsWith('பன') || word.endsWith('வன') || word.endsWith('ந்தன')) return 'neuter_pl';
  return null;
}

function correctVerbEnding(verb: string, targetType: GenderNumberPerson): string {
  const suffixes = [
    'க்கிறார்கள்',
    'கிறார்கள்',
    'க்கின்றன',
    'கின்றன',
    'க்கின்றது',
    'கின்றது',
    'க்கிறது',
    'கிறது',
    'ார்கள்',
    'ீர்கள்',
    'ந்தது',
    'ந்தன',
    'யது',
    'ான்',
    'ாள்',
    'ார்',
    'து',
    'ேன்',
    'ோம்',
    'ாய்',
  ];

  const suffix = suffixes.find(s => verb.endsWith(s));
  if (!suffix) return verb;

  const base = verb.slice(0, -suffix.length);

  if (suffix.startsWith('கி') || suffix.startsWith('க்கி')) {
    const k = suffix.includes('க்க') ? 'க்க' : 'க';
    const sgEnding = suffix.includes('ன்ற') ? `${k}ின்றது` : `${k}ிறது`;
    const map: Record<GenderNumberPerson, string> = {
      male: `${k}ிறான்`,
      female: `${k}ிறாள்`,
      honorific_sg: `${k}ிறார்`,
      honorific_pl: `${k}ிறார்கள்`,
      neuter_sg: sgEnding,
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

// டகர வர்க்க எழுத்துக்கள் (ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ) முன் 'ண்' மட்டுமே வரும்; 'ன்' வராது.
const DANNAGARAM_VIOLATION_RE = /ன்(ட(?:\u0BC6\u0BBE|\u0BC7\u0BBE|\u0BC6\u0BD7|[\u0BBE-\u0BC2\u0BC6-\u0BC8\u0BCA-\u0BCC])?)/g;
const DANNAGARAM_LOANWORD_EXCEPTIONS = new Set([
  'இன்டர்நெட்', 'இன்டர்வியூ', 'பிரின்டர்', 'சென்டர்', 'கமென்ட்', 'கன்டெய்னர்',
  'கன்டென்ட்', 'சிலின்டர்', 'பென்டிரைவ்', 'டென்ட்', 'என்டர்', 'இன்டர்நேஷனல்',
  'அண்டர்', 'கேலன்டர்', 'கவுன்டர்', 'பவுன்டரி',
]);

const MARABU_VAZHUU_MAP: Record<string, { suggestion: string; reason: string; example: string }> = {
  'சுவற்றில்': {
    suggestion: 'சுவரில்',
    reason: "'சுவர் + இல்' என்பது 'சுவரில்' எனப் புணரும்; 'சுவற்றில்' என்பது வழூஉச்சொல்.",
    example: 'சுவரில் எழுதாதே',
  },
  'முயர்ச்சி': {
    suggestion: 'முயற்சி',
    reason: "'முயற்சி' என்பதே இலக்கணச் சரியான வடிவம்; 'முயர்ச்சி' என்பது பிழை.",
    example: 'விடாமுயற்சி வெற்றி தரும்',
  },
  'விடாமுயர்ச்சி': {
    suggestion: 'விடாமுயற்சி',
    reason: "'விடாமுயற்சி' என்பதே இலக்கணச் சரியான வடிவம்; 'விடாமுயர்ச்சி' என்பது பிழை.",
    example: 'விடாமுயற்சி வெற்றி தரும்',
  },
  'பதட்டம்': {
    suggestion: 'பதற்றம்',
    reason: "'பதற்றம்' என்பதே சரியான தமிழ் வடிவம்; 'பதட்டம்' என்பது வழூஉச்சொல்.",
    example: 'பதற்றம் வேண்டாம்',
  },
  'உத்திரவு': {
    suggestion: 'உத்தரவு',
    reason: "'உத்தரவு' என்பதே சரியான எழுத்து வடிவம்.",
    example: 'அரசு உத்தரவு',
  },
  'சிலவு': {
    suggestion: 'செலவு',
    reason: "'செலவு' என்பதே சரியான இலக்கண வடிவம்; 'சிலவு' என்பது பேச்சு வழக்கு.",
    example: 'வரவு செலவு',
  },
  'அருகாமையில்': {
    suggestion: 'அருகில்',
    reason: "'அருகாமை' என்றால் 'அருகில் இல்லாமை' (எதிர்ச்சொல்); 'அருகில்' என்பதே சரியான சொல்.",
    example: 'பள்ளியின் அருகில்',
  },
  'அருகாமை': {
    suggestion: 'அருகு',
    reason: "'அருகாமை' என்றால் 'அருகில் இல்லாமை'; 'அருகு / அருகில்' என்பதே சரி.",
    example: 'வீட்டின் அருகு',
  },
  'கோடாலி': {
    suggestion: 'கோடரி',
    reason: "'கோடரி' என்பதே இலக்கணச் சரியான சொல்.",
    example: 'கோடரி கொண்டு வெட்டினான்',
  },
  'தலகாணி': {
    suggestion: 'தலையணை',
    reason: "'தலையணை' என்பதே சரியான தமிழ் வடிவம்.",
    example: 'பஞ்சுத் தலையணை',
  },
  'கத்திரிக்காய்': {
    suggestion: 'கத்தரிக்காய்',
    reason: "'கத்தரிக்காய்' என்பதே சரியான எழுத்து வடிவம்.",
    example: 'கத்தரிக்காய் கூட்டு',
  },
  'வாழக்காய்': {
    suggestion: 'வாழைக்காய்',
    reason: "'வாழைக்காய்' என்பதே சரியான எழுத்து வடிவம்.",
    example: 'வாழைக்காய் வறுவல்',
  },
  'நஞ்சை': {
    suggestion: 'நன்செய்',
    reason: "'நன்செய்' என்பதே இலக்கணச் சரியான வடிவம்.",
    example: 'நன்செய் நிலம்',
  },
  'புஞ்சை': {
    suggestion: 'புன்செய்',
    reason: "'புன்செய்' என்பதே இலக்கணச் சரியான வடிவம்.",
    example: 'புன்செய் பயிர்',
  },
  'தாவாரம்': {
    suggestion: 'தாழ்வாரம்',
    reason: "'தாழ்வாரம்' என்பதே சரியான தமிழ் வடிவம்.",
    example: 'வீட்டுத் தாழ்வாரம்',
  },
};

const LITERARY_INTRO_WORDS = new Set([
  'நூல்', 'கவிதை', 'கதை', 'சிறுகதை', 'பாடல்', 'புதினம்',
  'ஆசிரியர்', 'கவிஞர்', 'புலவர்', 'எழுத்தாளர்', 'இயற்றியவர்', 'எழுதியவர்', 'நூலாசிரியர்',
]);

const LITERARY_WORK_NOUNS = new Set([
  'நூல்', 'கவிதை', 'கதை', 'சிறுகதை', 'பாடல்', 'புதினம்',
]);

const LITERARY_AUTHORS_AND_CLASSICS = new Set([
  'பாரதியார்', 'பாரதிதாசன்', 'திருவள்ளுவர்', 'வள்ளுவர்', 'இளங்கோவடிகள்', 'கம்பர்',
  'ஔவையார்', 'கண்ணதாசன்', 'வைரமுத்து', 'ஜெயகாந்தன்', 'புதுமைப்பித்தன்', 'சுஜாதா', 'கல்கி',
  'திருக்குறள்', 'சிலப்பதிகாரம்', 'மணிமேகலை', 'பத்துப்பாட்டு', 'எட்டுத்தொகை',
  'புறநானூறு', 'அகநானூறு', 'குறுந்தொகை',
]);

const LITERARY_AUTHOR_SUFFIXES = [
  'அடிகள்', 'ஐயர்', 'தாசன்', 'முனிவர்', 'புலவர்', 'கவிஞர்',
];

const TAMIL_PERSONAL_NAMES = new Set([
  'சண்முகம்', 'முருகன்', 'கண்ணன்', 'குமார்', 'ராஜா', 'ராஜன்', 'ராமன்', 'சுந்தரம்',
  'நடராஜன்', 'செல்வம்', 'செல்வி', 'லட்சுமி', 'மீனாட்சி', 'கவிதா', 'பிரியா', 'கார்த்திக்',
  'அருண்', 'விக்ரம்', 'பாலாஜி', 'வெங்கடேசன்', 'சுப்பிரமணியன்', 'நாராயணன்', 'பழனிசாமி',
  'சிதம்பரம்', 'தங்கவேல்', 'மணிவண்ணன்', 'இளங்கோ', 'கலைவை', 'பிரகாஷ்', 'முத்து', 'சிவா',
  'கிருஷ்ணன்', 'பெருமாள்', 'மகேஷ்', 'சுரேஷ்', 'ரமேஷ்', 'தினேஷ்', 'சந்திரன்', 'சேகர்',
  'பாபு', 'மணி',
]);

const TAMIL_PERSON_NAME_SUFFIXES = [
  'குமார்', 'ராஜ்', 'ராஜன்', 'சாமி', 'வேல்', 'நாதன்', 'மூர்த்தி', 'சுந்தரம்',
  'செல்வன்', 'செல்வி', 'அழகன்', 'அம்மாள்', 'தேவி', 'நாயகம்', 'லிங்கம்', 'பாண்டியன்',
  'ராமன்', 'கிருஷ்ணன்', 'பெருமாள்', 'பாலன்', 'சண்முகம்',
];

const TAMIL_INITIAL_NAME_RE = /^([\u0B80-\u0BFF]{1,3}\.){1,4}[\u0B80-\u0BFF]{0,4}$/;
const OPENING_TITLE_QUOTE_RE = /^["'“‘(\[«]/;
const CLOSING_TITLE_QUOTE_RE = /["'”’)\]»][.,;:!?]*$/;

function isLiteraryToken(raw: string | undefined, morph: MorphAnalysis | undefined): boolean {
  if (!raw || !morph) return false;
  if (OPENING_TITLE_QUOTE_RE.test(raw) || CLOSING_TITLE_QUOTE_RE.test(raw)) return true;

  const strippedRaw = raw.replace(/^[.,;:!?]+|[.,;:!?]+$/g, '');
  if (TAMIL_INITIAL_NAME_RE.test(strippedRaw)) return true;

  const candidates = [morph.baseWord, morph.cleaned].filter(Boolean);
  for (const cand of candidates) {
    if (
      LITERARY_INTRO_WORDS.has(cand) ||
      LITERARY_AUTHORS_AND_CLASSICS.has(cand) ||
      TAMIL_PERSONAL_NAMES.has(cand)
    ) {
      return true;
    }
    if (
      LITERARY_AUTHOR_SUFFIXES.some((suffix) => cand.length > suffix.length + 1 && cand.endsWith(suffix)) ||
      TAMIL_PERSON_NAME_SUFFIXES.some((suffix) => cand.length > suffix.length + 1 && cand.endsWith(suffix))
    ) {
      return true;
    }
  }
  return false;
}

function isInsideQuotedTitle(rawWords: string[], index: number): boolean {
  const quotePairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ['“', '”'],
    ['‘', '’'],
    ['(', ')'],
    ['[', ']'],
    ['«', '»'],
  ];
  for (const [open, close] of quotePairs) {
    let depth = 0;
    for (let k = 0; k <= index; k++) {
      const tok = rawWords[k] || '';
      if (open === close) {
        for (const ch of tok) {
          if (ch === open) depth = depth === 0 ? 1 : 0;
        }
      } else {
        for (const ch of tok) {
          if (ch === open) depth++;
          else if (ch === close && depth > 0) depth--;
        }
      }
      if (k === index && depth > 0) return true;
    }
  }
  return false;
}

function isLiteraryTitleOrAuthor(rawWords: string[], index: number, morphList: MorphAnalysis[]): boolean {
  const currRaw = rawWords[index];
  const nextRaw = rawWords[index + 1];
  const prevRaw = index > 0 ? rawWords[index - 1] : undefined;
  const curr = morphList[index];
  const next = morphList[index + 1];
  const prev = index > 0 ? morphList[index - 1] : undefined;

  if (isInsideQuotedTitle(rawWords, index) || (nextRaw && isInsideQuotedTitle(rawWords, index + 1))) {
    return true;
  }

  // Name intro phrases (e.g., இயற்பெயர் கண்ணன்) are handled explicitly by name_intro_migaathu
  if (curr && NAME_INTRO_MIGAATHU_WORDS.has(curr.baseWord)) {
    return false;
  }

  // Do not treat generic work nouns as literary skip when they are the following noun (e.g., இந்த கதை, முழு கதை)
  const currIsLiterary = isLiteraryToken(currRaw, curr);
  const prevIsLiterary = prev ? isLiteraryToken(prevRaw, prev) : false;
  const nextIsNonIntroLiterary =
    next &&
    !LITERARY_INTRO_WORDS.has(next.baseWord) &&
    isLiteraryToken(nextRaw, next);

  if (currIsLiterary || prevIsLiterary || nextIsNonIntroLiterary) {
    return true;
  }

  // Following context: "... என்ற/என்னும் நூல்/கவிதை/கதை/பாடல்/புதினம்"
  if (
    next &&
    (next.baseWord === 'என்ற' || next.baseWord === 'என்னும்') &&
    morphList[index + 2] &&
    LITERARY_WORK_NOUNS.has(morphList[index + 2].baseWord)
  ) {
    return true;
  }
  if (
    curr &&
    (curr.baseWord === 'என்ற' || curr.baseWord === 'என்னும்') &&
    next &&
    LITERARY_WORK_NOUNS.has(next.baseWord)
  ) {
    return true;
  }

  return false;
}

export function runTamilGrammarCheck(text: string, config?: any): WordAnalysis[] {
  if (!text || !text.trim()) return [];
  text = text.normalize('NFC');
  ensureWasmTamilReady().catch(() => {});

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
      if (betweenText.includes('\n') || betweenText.includes('\r') || betweenText.includes('\t')) {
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

    // 0. மரபுப் பிழை / வழூஉச்சொல் திருத்தம்
    const marabuEntry = MARABU_VAZHUU_MAP[curr.baseWord];
    if (marabuEntry && isGrammarRuleActive('marabu_vazhuu', 'none', config)) {
      const exp: GrammarExplanation = {
        ruleId: 'marabu_vazhuu',
        ruleTitle: 'மரபுப் பிழை / வழூஉச்சொல் திருத்தம்',
        category: 'எழுத்து',
        explanation: marabuEntry.reason,
        example: marabuEntry.example,
        word1Pos: curr.posLabelTamil,
        word2Pos: '',
        confidence: 'certain',
      };
      item.status = 'grammar-error';
      item.suggestion = marabuEntry.suggestion;
      item.ruleId = 'marabu_vazhuu';
      item.detailedReasons!.push(exp);
      item.reasons.push(exp.explanation);
      return item;
    }

    // 0.1. மயங்கொலி மற்றும் புணர்ச்சி விதி — டண்ணகரம் (ண் + டகர வர்க்கம்)
    // ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ ஆகியவற்றிற்கு முன்னால் எப்போதும் 'ண்' மட்டுமே வரும்; 'ன்' வராது.
    if (
      curr.cleaned &&
      curr.pos !== 'foreign' &&
      !DANNAGARAM_LOANWORD_EXCEPTIONS.has(curr.cleaned) &&
      !DANNAGARAM_LOANWORD_EXCEPTIONS.has(curr.baseWord) &&
      DANNAGARAM_VIOLATION_RE.test(curr.cleaned) &&
      isGrammarRuleActive('mayangoli_dannagaram', 'none', config)
    ) {
      DANNAGARAM_VIOLATION_RE.lastIndex = 0;
      const fixedWord = curr.cleaned.replace(DANNAGARAM_VIOLATION_RE, 'ண்$1');
      if (fixedWord !== curr.cleaned) {
        const exp: GrammarExplanation = {
          ruleId: 'mayangoli_dannagaram',
          ruleTitle: 'மயங்கொலி மற்றும் புணர்ச்சி விதி — டண்ணகரம் (ண் + ட)',
          category: 'எழுத்து',
          explanation: `தமிழ் இலக்கணப் (மயங்கொலி மற்றும் புணர்ச்சி) விதிப்படி, டகர வர்க்க எழுத்துக்களான ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ ஆகியவற்றிற்கு முன்னால் எப்போதும் மூச்சுச் சுழியான டண்ணகரம் (ண்) மட்டுமே வரும்; ரன்னகரம் (ன்) வராது. எனவே '${curr.cleaned}' என்பது '${fixedWord}' எனத் திருத்தப்பட வேண்டும்.`,
          example: 'மாட்டிக்கொண்டேன் (சரி) / மாட்டிக்கொன்டேன் (தவறு), கண்டேன், உண்டேன், நண்டு, வண்டு, தொண்டை',
          word1Pos: curr.posLabelTamil,
          word2Pos: '',
          confidence: 'certain',
        };
        item.status = 'grammar-error';
        item.suggestion = fixedWord;
        item.ruleId = 'mayangoli_dannagaram';
        item.detailedReasons!.push(exp);
        item.reasons.push(exp.explanation);
        return item;
      }
    }
    DANNAGARAM_VIOLATION_RE.lastIndex = 0;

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

    // 0.7. 'ஒவ்வொரு' (each/every) + பன்மைப் பெயர்ச்சொல் பிழை (எ.கா: ஒவ்வொரு விலங்குகளுக்கும் -> ஒவ்வொரு விலங்குக்கும்)
    if (
      !isBoundary[i] &&
      curr.baseWord === 'ஒவ்வொரு' &&
      next &&
      next.baseWord &&
      isRuleEnabled('GR_AGREE_01', config)
    ) {
      const nw = next.baseWord;
      let singularNoun = '';
      if (nw.endsWith('களுக்கும்')) {
        singularNoun = nw.slice(0, -'களுக்கும்'.length) + 'க்கும்';
      } else if (nw.endsWith('களுக்காகவே')) {
        singularNoun = nw.slice(0, -'களுக்காகவே'.length) + 'க்காகவே';
      } else if (nw.endsWith('களுக்காக')) {
        singularNoun = nw.slice(0, -'களுக்காக'.length) + 'க்காக';
      } else if (nw.endsWith('கள்')) {
        singularNoun = nw.slice(0, -'கள்'.length);
      }
      if (singularNoun && singularNoun !== nw && !nw.endsWith('ர்கள்') && !nw.endsWith('மார்கள்')) {
        const exp: GrammarExplanation = {
          ruleId: 'GR_AGREE_01',
          ruleTitle: 'ஒவ்வொரு — ஒருமைப் பெயர்ச்சொல் விதி',
          category: 'தொடர்',
          explanation: `'ஒவ்வொரு' என்பது தனித்தனி ஒன்றைக் குறிக்கும் ஒருமைச் சொல்; எனவே '${nw}' என்பது '${singularNoun}' என ஒருமையில் வர வேண்டும்.`,
          example: `ஒவ்வொரு ${singularNoun}`,
          word1Pos: curr.posLabelTamil,
          word2Pos: next.posLabelTamil,
          confidence: 'certain',
        };
        item.status = 'grammar-error';
        item.suggestion = `${curr.baseWord} ${singularNoun}`;
        item.mergeWithNext = true;
        item.ruleId = 'GR_AGREE_01';
        item.detailedReasons!.push(exp);
        item.reasons.push(exp.explanation);
        return item;
      }
    }

    const skipLiterarySandhi =
      isGrammarRuleActive('literary_author_skip', 'none', config) &&
      isLiteraryTitleOrAuthor(rawWords, i, morphList);

    // 1. Evaluate Sandhi (ஒற்றுப்பிழை)
    const isClauseEluvai = isClauseSubjectBeforePassivePredicate(morphList, i, isBoundary);
    const sandhiEval = skipLiterarySandhi
      ? null
      : evaluateSandhiPair(curr, next, isBoundary[i], customSandhiRules, isClauseEluvai);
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
        } else if (curr.hasAttachedSandhi && sandhiChar && curr.attachedSandhiChar !== (sandhiChar + '\u0BCD')) {
          const correctedWord = original.slice(0, -2) + sandhiChar + '\u0BCD';
          const mismatchExp: GrammarExplanation = {
            ...sandhiEval.explanation,
            explanation: `வருமொழி '${next.baseWord}' '${sandhiChar}' வர்க்க எழுத்தில் தொடங்குவதால் '${curr.attachedSandhiChar || ''}' ஒற்று தவறானது; இனமான '${sandhiChar}்' ஒற்று மட்டுமே மிக வேண்டும் (${original} → ${correctedWord}).\n${sandhiEval.explanation.explanation}`,
          };
          item.status = 'spelling-error';
          item.suggestion = correctedWord;
          item.detailedReasons!.push(mismatchExp);
          item.reasons.push(mismatchExp.explanation);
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
    } else if (
      !skipLiterarySandhi &&
      !isBoundary[i] &&
      curr.hasAttachedSandhi &&
      next.baseWord &&
      !getInitialSandhiConsonant(next.baseWord)
    ) {
      const delExp = makeExplanation(
        'vallinam_migaamai',
        'வல்லினம் அல்லாத எழுத்தின் முன் ஒற்று மிகாது',
        'மிகா',
        `வருமொழி '${next.baseWord}' க, ச, த, ப ஆகிய வல்லின எழுத்துகளில் தொடங்காததால் வல்லின ஒற்று ('${curr.attachedSandhiChar || ''}') மிகக் கூடாது.`,
        curr,
        next,
        'அவ்வோசைக்குச் சான்று இல்லை, அவ்வோசைக்கு இல்லை'
      );
      item.status = 'spelling-error';
      item.suggestion = original.slice(0, -2);
      item.sandhiDecision = 'migathu';
      item.ruleId = 'vallinam_migaamai';
      item.detailedReasons!.push(delExp);
      item.reasons.push(delExp.explanation);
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

  // 3. Subject-Verb Agreement (திணை, பால், எண், இட இயைபு) per sentence (do not split on commas)
  if (isGrammarRuleActive('verb_agreement', 'none', config)) {
    let clauseStart = 0;
    for (let i = 0; i < rawWords.length; i++) {
      const atEnd =
        i === rawWords.length - 1 ||
        wordNewlines[i] ||
        /[.?!;]$/.test(rawWords[i]) ||
        /^[.?!;]/.test(rawWords[i + 1]);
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
      const isFiniteVerbCandidate =
        verbMorph.pos === 'verb_finite' ||
        (verbMorph.pos === 'noun' &&
          !MALE_WORDS.has(verbMorph.baseWord) &&
          !FEMALE_WORDS.has(verbMorph.baseWord) &&
          /(?:றான்|தான்|னான்|பான்|வான்|ன்றான்|ட்டான்|ந்தான்|றாள்|தாள்|னாள்|பாள்|வாள்|ன்றாள்|ட்டாள்|ந்தாள்|றேன்|தேன்|னேன்|பேன்|வேன்|றோம்|தோம்|னோம்|போம்|வோம்|றீர்கள்|தீர்கள்|னீர்கள்|பீர்கள்|வீர்கள்|றார்கள்|தார்கள்|னார்கள்|பார்கள்|வார்கள்|ந்தனர்|கிறது|கின்றது|கின்றன|ந்தது|ந்தன)$/.test(
            verbMorph.baseWord
          ));
      if (!isFiniteVerbCandidate || results[verbIdx].status !== 'correct') continue;

      const verbGnp = inferVerbGnp(verbMorph.baseWord);
      if (!verbGnp) continue;

      const isFirstOrSecondPersonVerb =
        verbGnp === '1st_sg' || verbGnp === '1st_pl' || verbGnp === '2nd_sg' || verbGnp === '2nd_pl';
      const isHumanThirdPersonVerb =
        verbGnp === 'male' || verbGnp === 'female' || verbGnp === 'honorific_sg' || verbGnp === 'honorific_pl';

      // Find the head subject candidate in the clause.
      // - For 1st/2nd person verbs: only match explicit 1st/2nd person pronouns (pro-drop otherwise).
      // - For human 3rd person verbs: only match explicit human/pronoun subjects (not inanimate objects or pro-drop/proper nouns).
      // - For neuter verbs: if a bare inanimate noun directly precedes the verb (head noun of genitive NP like "தமிழர் பண்பாடு சிறந்தது"), prefer it.
      let subjectIdx = -1;
      let subjectGnp: GenderNumberPerson | null = null;
      let hasEarlierNeuterSubject = false;
      const CASE_ENDINGS_RE = /(?:க்காகவே|க்காக|ஆகவே|உக்காக|உடன்|ஓடு|ஒடு|உக்கு|க்கு|யின்|னின்|இல்|ஆல்|உடைய|ஐ)$/;
      for (const idx of clauseIndices) {
        if (idx === verbIdx) continue;
        const tok = morphList[idx];
        if (CASE_ENDINGS_RE.test(tok.baseWord)) continue;
        const gnp = inferSubjectGnp(tok);
        const isFirstOrSecondPronoun =
          gnp === '1st_sg' || gnp === '1st_pl' || gnp === '2nd_sg' || gnp === '2nd_pl';
        const isHumanSubject =
          gnp === 'male' || gnp === 'female' || gnp === 'honorific_sg' || gnp === 'honorific_pl' || isFirstOrSecondPronoun;

        if (isFirstOrSecondPersonVerb) {
          if (isFirstOrSecondPronoun) {
            subjectIdx = idx;
            subjectGnp = gnp;
            break;
          }
        } else if (isHumanThirdPersonVerb) {
          if (isHumanSubject) {
            subjectIdx = idx;
            subjectGnp = gnp;
            break;
          }
        } else {
          // Neuter verb: scan the full clause to find the true nominative subject.
          // Distributive singular ('ஒவ்வொரு') forces neuter_sg; collective plural ('எல்லா', 'அனைத்து') forces neuter_pl.
          // Once a neuter plural subject (e.g., 'மிருகங்கள்', 'விலங்குகள்', 'மரங்கள்', 'நதிகள்') is found,
          // do NOT let a following object/complement noun (e.g., 'சோம்பல்', 'பெருமூச்சு', 'பங்கு') overwrite it.
          if (tok.baseWord === 'ஒவ்வொரு') {
            subjectIdx = idx;
            subjectGnp = 'neuter_sg';
            hasEarlierNeuterSubject = true;
          } else if (tok.baseWord === 'எல்லா' || tok.baseWord === 'அனைத்து' || tok.baseWord === 'அனைத்தும்') {
            subjectIdx = idx;
            subjectGnp = 'neuter_pl';
            hasEarlierNeuterSubject = true;
          } else if (gnp === 'neuter_pl') {
            if (!hasEarlierNeuterSubject || subjectGnp === 'neuter_sg') {
              // Do not override explicit 'ஒவ்வொரு' singular subject
              if (!(subjectIdx !== -1 && morphList[subjectIdx].baseWord === 'ஒவ்வொரு')) {
                subjectIdx = idx;
                subjectGnp = 'neuter_pl';
                hasEarlierNeuterSubject = true;
              }
            }
          } else if (gnp === 'neuter_sg') {
            if (!hasEarlierNeuterSubject) {
              subjectIdx = idx;
              subjectGnp = 'neuter_sg';
              hasEarlierNeuterSubject = true;
            }
          } else if (gnp) {
            if (!hasEarlierNeuterSubject) {
              subjectIdx = idx;
              subjectGnp = gnp;
            }
          } else if (tok.pos === 'noun' && !tok.caseNumber && !tok.isVerbLike) {
            const nounGnp: GenderNumberPerson = tok.baseWord.endsWith('கள்') ? 'neuter_pl' : 'neuter_sg';
            if (!hasEarlierNeuterSubject || (subjectGnp === 'neuter_sg' && nounGnp === 'neuter_pl')) {
              if (!(subjectIdx !== -1 && morphList[subjectIdx].baseWord === 'ஒவ்வொரு')) {
                subjectIdx = idx;
                subjectGnp = nounGnp;
                hasEarlierNeuterSubject = true;
              }
            }
          }
        }
      }

      // Allow honorific plural/singular agreement for singular human subjects (e.g., "ஓர் அரசன் நாட்டை ஆண்டார்")
      const isValidHonorificAgreement =
        (subjectGnp === 'male' || subjectGnp === 'female' || subjectGnp === 'honorific_sg') &&
        (verbGnp === 'honorific_sg' || verbGnp === 'honorific_pl');

      if (subjectIdx !== -1 && subjectGnp && subjectGnp !== verbGnp && !isValidHonorificAgreement) {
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

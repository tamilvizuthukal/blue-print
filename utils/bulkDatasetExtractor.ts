import { CustomSandhiRule, GrammarRule } from '../types';
import { runTamilGrammarCheck, WordAnalysis } from './tamilChecker';
import { getCleanTamilWord, getInitialSandhiConsonant } from './tamilMorphology';

export interface ExtractedSandhiCandidate {
  id: string;
  word1: string; // நிலைமொழி
  word2: string; // வருமொழி
  behavior: 'double' | 'no-double';
  ruleId: string;
  ruleTitle: string;
  nannoolRule: string;
  explanation: string;
  example: string;
  sourceSentence: string;
  isExistingRule: boolean;
  existingReason?: string;
}

export interface ExtractedSentencePair {
  id: string;
  wrongSentence: string;
  correctSentence: string;
  isError: boolean;
  errorTypes: string[];
  ruleIds: string[];
  explanations: string[];
}

export interface BulkDatasetExtractionResult {
  sandhiCandidates: ExtractedSandhiCandidate[];
  newSandhiCount: number;
  existingSandhiSkippedCount: number;
  sentencePairs: ExtractedSentencePair[];
  wrongSentenceCount: number;
  correctSentenceCount: number;
  totalSentences: number;
}

const NANNOOL_RULE_MAP: Record<string, string> = {
  suttu_vina_migum: 'நன்னூல் 164 (சுட்டு, வினா, தனி/இனி முன் வல்லினம் மிகும்)',
  case_2_migum: 'நன்னூல் 244 (இரண்டாம் வேற்றுமை விரி -ஐ முன் வல்லினம் மிகும்)',
  case_4_migum: 'நன்னூல் 245 (நான்காம் வேற்றுமை விரி -கு முன் வல்லினம் மிகும்)',
  van_thodar_migum: 'நன்னூல் 183 (வன்தொடர்க் குற்றியலுகரம் முன் வல்லினம் மிகும்)',
  vinaiyecham_migum: 'நன்னூல் 343 (அகர, இகர ஈற்று வினையெச்சம் முன் வல்லினம் மிகும்)',
  eeruketta_migum: 'நன்னூல் 340 (ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம் முன் வல்லினம் மிகும்)',
  orezhuthu_migum: 'நன்னூல் 164 (ஓரெழுத்து ஒருமொழி முன் வல்லினம் மிகும்)',
  uri_idaichol_migum: 'நன்னூல் 442 (உரிச்சொல் / இடைச்சொல் முன் வல்லினம் மிகும்)',
  makaram_ketta_migum: 'நன்னூல் 219 (மகர ஈறு கெட்டு வல்லினம் மிகும்)',
  thogai_migum: 'நன்னூல் 364 (இருபெயரொட்டுப் பண்புத்தொகை / உவமைத்தொகை)',
  en_migum: 'நன்னூல் 188 (எட்டு, பத்து எண்ணுப்பெயர் முன் வல்லினம் மிகும்)',
  thunai_vinai_join: 'நன்னூல் 343 (துணைவினைப் புணர்ச்சி)',
  eluvai_migaathu: 'நன்னூல் 244 (எழுவாய்த் தொடரில் வல்லினம் மிகாது)',
  viyangol_migaathu: 'நன்னூல் 338 (வியங்கோள் வினைமுற்று முன் வல்லினம் மிகாது)',
  vinaimutru_migaathu: 'நன்னூல் 324 (வினைமுற்றுத் தொடரில் வல்லினம் மிகாது)',
  peyarecham_migaathu: 'நன்னூல் 340 (பெயரெச்சம் முன் வல்லினம் மிகாது)',
  vinai_thogai_migaathu: 'நன்னூல் 363 (வினைத்தொகையில் வல்லினம் மிகாது)',
  ummai_thogai_migaathu: 'நன்னூல் 366 (உம்மைத்தொகையில் வல்லினம் மிகாது)',
  adukku_irattai_migaathu: 'நன்னூல் 395 (அடுக்குத்தொடர் / இரட்டைக்கிளவி மிகாது)',
  case_3_migaathu: 'நன்னூல் 244 (3-ஆம் வேற்றுமை முன் வல்லினம் மிகாது)',
  case_6_migaathu: 'நன்னூல் 244 (6-ஆம் வேற்றுமை முன் வல்லினம் மிகாது)',
  men_thodar_migaathu: 'நன்னூல் 183 (மென்தொடர்க் குற்றியலுகரம் மிகாது)',
  en_migaathu: 'நன்னூல் 188 (பிற எண்ணுப்பெயர் முன் வல்லினம் மிகாது)',
  idaichol_migaathu: 'நன்னூல் 420 (இடைச்சொல் முன் வல்லினம் மிகாது)',
  mayangoli_dannagaram: 'நன்னூல் 110 (மயங்கொலி & புணர்ச்சி: டகர வர்க்கம் முன் டண்ணகரம் ண்)',
  marabu_vazhuu: 'தொல்காப்பியம் மரபியல் (வழூஉச்சொல் / மரபுத் திருத்தம்)',
  verb_agreement: 'நன்னூல் 324–330 (திணை, பால், எண், இட இயைபு)',
  subject_predicate: 'நன்னூல் 324–330 (எழுவாய் - பயனிலை இயைபு)',
};

export function getNannoolReference(ruleId?: string): string {
  if (!ruleId) return 'நன்னூல் பொதுப் புணர்ச்சி விதி';
  return NANNOOL_RULE_MAP[ruleId] || 'நன்னூல் பொதுப் புணர்ச்சி விதி';
}

function applyCorrectionsToSentence(tokens: WordAnalysis[]): string {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.status !== 'correct' && t.suggestion) {
      // Preserve trailing punctuation from original if suggestion doesn't include it
      const punctMatch = t.original.match(/([.,;:!?'"“”‘’()[\]{}]+)$/);
      const trail = punctMatch ? punctMatch[1] : '';
      const hasTrail = trail && t.suggestion.endsWith(trail);
      out.push(hasTrail ? t.suggestion : `${t.suggestion}${trail}`);
      if (t.mergeWithNext && i + 1 < tokens.length) {
        i += 1; // skip merged next token
      }
    } else {
      out.push(t.original);
    }
  }
  return out.join(' ').trim();
}

function splitIntoSentences(text: string): string[] {
  const norm = String(text || '').normalize('NFC').trim();
  if (!norm) return [];
  const rawLines = norm.split(/\r?\n+/);
  const sentences: string[] = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Check explicit pair formats (e.g., தவறு -> சரி or tab-separated)
    if (trimmed.includes('\t') || trimmed.includes('->') || trimmed.includes('→')) {
      sentences.push(trimmed);
      continue;
    }
    const parts = trimmed.split(/(?<=[.!?।])\s+/);
    for (const p of parts) {
      const s = p.trim();
      if (s && /[\u0B80-\u0BFF]/.test(s)) {
        sentences.push(s);
      }
    }
  }
  return sentences;
}

function parseExplicitPair(line: string): { wrong: string; correct: string } | null {
  if (line.includes('\t')) {
    const cols = line.split('\t').map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 2 && /[\u0B80-\u0BFF]/.test(cols[0]) && /[\u0B80-\u0BFF]/.test(cols[1])) {
      return { wrong: cols[0], correct: cols[1] };
    }
  }
  const arrowMatch = line.match(/^(.+?)\s*(?:->|→)\s*(.+)$/);
  if (arrowMatch) {
    const left = arrowMatch[1].replace(/^(?:தவறு|wrong)\s*:\s*/i, '').trim();
    const right = arrowMatch[2].replace(/^(?:சரி|correct)\s*:\s*/i, '').trim();
    if (left && right && /[\u0B80-\u0BFF]/.test(left) && /[\u0B80-\u0BFF]/.test(right)) {
      return { wrong: left, correct: right };
    }
  }
  return null;
}

/**
 * Extracts all dataset dimensions from bulk Tamil text:
 * 1. நிலைமொழி + வருமொழி Sandhi pairs with Nannool rules & deduplication against existing rules.
 * 2. Wrong/Correct sentence pairs + clean valid corpus sentences.
 */
export function extractBulkDatasets(
  text: string,
  existingCustomSandhiRules: CustomSandhiRule[] = [],
  existingGrammarRules: GrammarRule[] = []
): BulkDatasetExtractionResult {
  const sentences = splitIntoSentences(text);

  const existingSandhiPairKeys = new Set(
    existingCustomSandhiRules.map(
      (r) => `${String(r.precedingWord || '').trim()}::${String(r.succeedingWord || '').trim()}`
    )
  );
  const existingGrammarRuleCodes = new Set(
    existingGrammarRules.map((r) => String(r.ruleCode || '').trim()).filter(Boolean)
  );

  const sandhiCandidates: ExtractedSandhiCandidate[] = [];
  const seenCandidateKeys = new Set<string>();
  const sentencePairs: ExtractedSentencePair[] = [];
  const seenSentenceKeys = new Set<string>();

  let newSandhiCount = 0;
  let existingSandhiSkippedCount = 0;
  let wrongSentenceCount = 0;
  let correctSentenceCount = 0;

  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const rawLine = sentences[sIdx];
    const explicit = parseExplicitPair(rawLine);

    if (explicit) {
      const pairKey = `${explicit.wrong}::${explicit.correct}`;
      if (!seenSentenceKeys.has(pairKey)) {
        seenSentenceKeys.add(pairKey);
        const analysis = runTamilGrammarCheck(explicit.wrong);
        const ruleIds = Array.from(new Set(analysis.map((a) => a.ruleId).filter(Boolean) as string[]));
        const explanations = Array.from(new Set(analysis.flatMap((a) => a.reasons || [])));
        const isDiff = explicit.wrong !== explicit.correct;
        if (isDiff) wrongSentenceCount++;
        else correctSentenceCount++;

        sentencePairs.push({
          id: `sent_${sIdx}_${sentencePairs.length}`,
          wrongSentence: explicit.wrong,
          correctSentence: explicit.correct,
          isError: isDiff,
          errorTypes: ruleIds.length > 0 ? ruleIds : [isDiff ? 'dataset_pair' : 'valid_sentence'],
          ruleIds,
          explanations:
            explanations.length > 0
              ? explanations
              : [isDiff ? 'பயனர் வழங்கிய தவறு → சரி வாக்கிய இணை.' : 'இலக்கணப் பிழையற்ற சரியான வாக்கியம்.'],
        });
      }
      continue;
    }

    const analysis = runTamilGrammarCheck(rawLine);
    if (analysis.length === 0) continue;

    // 1. Extract Sandhi (நிலைமொழி + வருமொழி) pairs
    for (let i = 0; i < analysis.length - 1; i++) {
      const curr = analysis[i];
      const next = analysis[i + 1];
      const w2 = getCleanTamilWord(next.cleaned || next.original);
      if (!w2 || !getInitialSandhiConsonant(w2)) continue;

      const w1Raw = getCleanTamilWord(curr.cleaned || curr.original);
      if (!w1Raw || w1Raw.length < 2) continue;

      // Normalize நிலைமொழி base word (strip trailing vallinam mei if present so rule stores clean pair)
      const sandhiMei = `${getInitialSandhiConsonant(w2)}்`;
      const w1Base = w1Raw.endsWith(sandhiMei) && w1Raw.length > sandhiMei.length + 1
        ? w1Raw.slice(0, -sandhiMei.length)
        : w1Raw;

      const behavior: 'double' | 'no-double' =
        curr.sandhiDecision === 'migum'
          ? 'double'
          : curr.sandhiDecision === 'migathu'
          ? 'no-double'
          : curr.status === 'grammar-add'
          ? 'double'
          : curr.status === 'grammar-del'
          ? 'no-double'
          : w1Raw.endsWith(sandhiMei)
          ? 'double'
          : 'no-double';

      const pairKey = `${w1Base}::${w2}`;
      if (seenCandidateKeys.has(pairKey)) continue;
      seenCandidateKeys.add(pairKey);

      const firstDetail = curr.detailedReasons?.[0];
      const ruleId = curr.ruleId || firstDetail?.ruleId || (behavior === 'double' ? 'vallinam_miguthal' : 'vallinam_migaamai');
      const nannoolRule = getNannoolReference(ruleId);
      const isCustomExisting = existingSandhiPairKeys.has(pairKey);
      const isBuiltinHandled =
        curr.status === 'correct' &&
        (existingGrammarRuleCodes.has(ruleId) || Boolean(NANNOOL_RULE_MAP[ruleId]));

      const isExistingRule = isCustomExisting || isBuiltinHandled;
      if (isExistingRule) existingSandhiSkippedCount++;
      else newSandhiCount++;

      const exampleForm =
        behavior === 'double' ? `${w1Base}${sandhiMei} ${w2}` : `${w1Base} ${w2}`;

      sandhiCandidates.push({
        id: `sandhi_${sIdx}_${i}`,
        word1: w1Base,
        word2: w2,
        behavior,
        ruleId,
        ruleTitle:
          firstDetail?.ruleTitle ||
          (behavior === 'double' ? 'வல்லினம் மிகும் புணர்ச்சி' : 'வல்லினம் மிகாப் புணர்ச்சி'),
        nannoolRule,
        explanation:
          firstDetail?.explanation ||
          `${w1Base} + ${w2} புணரும்போது ${behavior === 'double' ? 'வல்லினம் மிகும்' : 'வல்லினம் மிகாது'} (${nannoolRule}).`,
        example: firstDetail?.example || exampleForm,
        sourceSentence: rawLine,
        isExistingRule,
        existingReason: isCustomExisting
          ? 'தனிப்பயன் சந்தி விதியில் ஏற்கனவே உள்ளது (Custom Rule)'
          : isBuiltinHandled
          ? 'நன்னூல்/அமைப்பு விதியில் ஏற்கனவே உள்ளது (Built-in Rule)'
          : undefined,
      });
    }

    // 2. Extract Sentence Error/Correction or Valid Sentence
    const errors = analysis.filter((a) => a.status !== 'correct');
    const corrected = errors.length > 0 ? applyCorrectionsToSentence(analysis) : rawLine;
    const isError = errors.length > 0 && corrected !== rawLine;
    const sentKey = `${rawLine}::${corrected}`;
    if (!seenSentenceKeys.has(sentKey)) {
      seenSentenceKeys.add(sentKey);
      if (isError) wrongSentenceCount++;
      else correctSentenceCount++;

      sentencePairs.push({
        id: `sent_${sIdx}_${sentencePairs.length}`,
        wrongSentence: rawLine,
        correctSentence: corrected,
        isError,
        errorTypes: Array.from(
          new Set(errors.map((e) => e.ruleId || e.status).filter(Boolean))
        ),
        ruleIds: Array.from(new Set(errors.map((e) => e.ruleId).filter(Boolean) as string[])),
        explanations: Array.from(new Set(errors.flatMap((e) => e.reasons || []))),
      });
    }
  }

  return {
    sandhiCandidates,
    newSandhiCount,
    existingSandhiSkippedCount,
    sentencePairs,
    wrongSentenceCount,
    correctSentenceCount,
    totalSentences: sentences.length,
  };
}

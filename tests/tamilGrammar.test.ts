import test from 'node:test';
import assert from 'node:assert/strict';
import { runTamilGrammarCheck } from '../utils/tamilChecker';
import {
  analyzeSentenceMorphology,
  analyzeWordMorphology,
  classifyUgaramEnding,
  getCleanTamilWord,
  getInitialSandhiConsonant,
  isOrezhuthuOruMozhi,
} from '../utils/tamilMorphology';

// ============================================================================
// Helper assertions
// ============================================================================

function checkFirstWord(text: string, config?: any) {
  const results = runTamilGrammarCheck(text, config);
  assert.ok(results.length >= 1, `Expected at least 1 word for "${text}"`);
  return results[0];
}

function assertMigum(text: string, expectedSuggestion: string, expectedRuleId?: string) {
  const first = checkFirstWord(text);
  assert.equal(
    first.status,
    'grammar-add',
    `Expected grammar-add for "${text}", got ${first.status} (ruleId=${first.ruleId}, suggestion=${first.suggestion})`
  );
  assert.equal(
    first.suggestion,
    expectedSuggestion,
    `Expected suggestion "${expectedSuggestion}" for "${text}", got "${first.suggestion}"`
  );
  assert.equal(first.sandhiDecision, 'migum', `Expected sandhiDecision='migum' for "${text}"`);
  assert.ok(
    first.detailedReasons && first.detailedReasons.length > 0,
    `Expected detailedReasons for "${text}"`
  );
  assert.equal(first.detailedReasons[0].category, 'மிகும்');
  assert.ok(
    first.detailedReasons[0].explanation.length > 5,
    `Expected non-empty Tamil explanation for "${text}"`
  );
  if (expectedRuleId) {
    assert.equal(
      first.ruleId,
      expectedRuleId,
      `Expected ruleId "${expectedRuleId}" for "${text}", got "${first.ruleId}"`
    );
  }

  // Also verify that when the sandhi consonant is already present, status is 'correct'
  const fixedText = text.replace(first.original, expectedSuggestion);
  const fixedFirst = checkFirstWord(fixedText);
  assert.equal(
    fixedFirst.status,
    'correct',
    `Expected 'correct' when sandhi is already present in "${fixedText}", got ${fixedFirst.status} (${fixedFirst.suggestion})`
  );
}

function assertMigaathu(cleanText: string, wrongWithSandhiText: string, expectedCleanWord: string) {
  // 1. Clean text must NOT trigger false-positive ஒற்று insertion
  const cleanFirst = checkFirstWord(cleanText);
  assert.equal(
    cleanFirst.status,
    'correct',
    `False positive on "${cleanText}": got status=${cleanFirst.status}, suggestion=${cleanFirst.suggestion}, ruleId=${cleanFirst.ruleId}`
  );

  // 2. Erroneous ஒற்று present must trigger grammar-del and suggest clean word
  const wrongFirst = checkFirstWord(wrongWithSandhiText);
  assert.equal(
    wrongFirst.status,
    'grammar-del',
    `Expected grammar-del for erroneous sandhi in "${wrongWithSandhiText}", got ${wrongFirst.status} (ruleId=${wrongFirst.ruleId})`
  );
  assert.equal(
    wrongFirst.suggestion,
    expectedCleanWord,
    `Expected deletion suggestion "${expectedCleanWord}" for "${wrongWithSandhiText}", got "${wrongFirst.suggestion}"`
  );
  assert.equal(wrongFirst.sandhiDecision, 'migathu');
  assert.ok(
    wrongFirst.detailedReasons && wrongFirst.detailedReasons.length > 0,
    `Expected detailedReasons for "${wrongWithSandhiText}"`
  );
  assert.equal(wrongFirst.detailedReasons[0].category, 'மிகா');
}

// ============================================================================
// 1. Morphology & Phonology Unit Tests
// ============================================================================

test('Morphology: phonology helpers & Kurriyalugaram classification', () => {
  assert.equal(getCleanTamilWord('அந்த,'), 'அந்த');
  assert.equal(getCleanTamilWord('123பையன்!'), 'பையன்');
  assert.equal(getInitialSandhiConsonant('பையன்'), 'ப');
  assert.equal(getInitialSandhiConsonant('கதை'), 'க');
  assert.equal(getInitialSandhiConsonant('சட்டை'), 'ச');
  assert.equal(getInitialSandhiConsonant('தம்பி'), 'த');
  assert.equal(getInitialSandhiConsonant('மரம்'), null);
  assert.equal(isOrezhuthuOruMozhi('தீ'), true);
  assert.equal(isOrezhuthuOruMozhi('பூ'), true);
  assert.equal(isOrezhuthuOruMozhi('மரம்'), false);

  assert.equal(classifyUgaramEnding('பட்டு').type, 'van_thodar');
  assert.equal(classifyUgaramEnding('கிழக்கு').type, 'van_thodar');
  assert.equal(classifyUgaramEnding('பங்கு').type, 'men_thodar');
  assert.equal(classifyUgaramEnding('அது').type, 'mutriyalugaram');
});

// ============================================================================
// 2. Contextual POS Disambiguation Tests
// ============================================================================

test('Contextual POS disambiguation: same word in different grammatical roles', () => {
  // 'படி' after பெயரெச்சம் -> particle / padi_migaathu
  const padiAfterPeyarecham = runTamilGrammarCheck('படித்த படி நடந்தான்');
  assert.equal(padiAfterPeyarecham[0].status, 'correct');
  assert.equal(padiAfterPeyarecham[0].posInfo?.pos, 'verb_peyarecham');

  // 'படி' as noun in 2nd case -> case_2_migum
  const padiAsObject = runTamilGrammarCheck('படியை கடந்தான்');
  assert.equal(padiAsObject[0].status, 'grammar-add');
  assert.equal(padiAsObject[0].suggestion, 'படியைக்');
  assert.equal(padiAsObject[0].posInfo?.caseNumber, 2);

  // 'குடி' in வினைத்தொகை (குடி நீர்) -> மிகா; 'சுடு சொல்' -> sandhiDecision='migathu'
  const kudiVinaiThogai = runTamilGrammarCheck('குடி நீர்');
  assert.equal(kudiVinaiThogai[0].status, 'correct');

  const suduVinaiThogai = runTamilGrammarCheck('சுடு சொல்');
  assert.equal(suduVinaiThogai[0].status, 'correct');
  assert.equal(suduVinaiThogai[0].sandhiDecision, 'migathu');

  // 'ஓடு' as 3rd case suffix vs standalone
  const morphCase3 = analyzeSentenceMorphology(['அவனோடு', 'பேசினான்']);
  assert.equal(morphCase3[0].caseNumber, 3);
  const morphStandalone = analyzeWordMorphology('ஓடு', 0, 'உடைந்தது');
  assert.notEqual(morphStandalone.caseNumber, 3);
});

// ============================================================================
// 3. வல்லினம் மிகும் இடங்கள் (100% accuracy + reasons)
// ============================================================================

test('வல்லினம் மிகும்: சுட்டு & வினா (அந்த/இந்த/எந்த, அப்படி/இப்படி/எப்படி, அங்கு/இங்கு/எங்கு)', () => {
  assertMigum('அந்த பையன்', 'அந்தப்', 'suttu_vina_migum');
  assertMigum('இந்த கதை', 'இந்தக்', 'suttu_vina_migum');
  assertMigum('எந்த சட்டை', 'எந்தச்', 'suttu_vina_migum');
  assertMigum('அப்படி சொல்', 'அப்படிச்', 'suttu_vina_migum');
  assertMigum('இப்படி பேசு', 'இப்படிப்', 'suttu_vina_migum');
  assertMigum('எப்படி செய்தாய்', 'எப்படிச்', 'suttu_vina_migum');
  assertMigum('அங்கு செல்', 'அங்குச்', 'suttu_vina_migum');
  assertMigum('இங்கு பார்', 'இங்குப்', 'suttu_vina_migum');
  assertMigum('எங்கு சென்றாய்', 'எங்குச்', 'suttu_vina_migum');
});

test('வல்லினம் மிகும்: 2ம் & 4ம் வேற்றுமை விரி (ஐ, கு)', () => {
  assertMigum('புத்தகத்தை படி', 'புத்தகத்தைப்', 'case_2_migum');
  assertMigum('பழத்தை சாப்பிடு', 'பழத்தைச்', 'case_2_migum');
  assertMigum('கதையை கேள்', 'கதையைக்', 'case_2_migum');
  assertMigum('மண்ணுயிரை காப்போம்', 'மண்ணுயிரைக்', 'case_2_migum');
  assertMigum('உயிரை காப்போம்', 'உயிரைக்', 'case_2_migum');
  assertMigum('அவனுக்கு கொடு', 'அவனுக்குக்', 'case_4_migum');
  assertMigum('பள்ளிக்கு செல்', 'பள்ளிக்குச்', 'case_4_migum');
  assertMigum('தம்பிக்கு தா', 'தம்பிக்குத்', 'case_4_migum');
});

test('மண்ணுயிரைக் காப்போம்: ஐ-விரி ஒற்று விதி & விளக்கம்', () => {
  const clean = checkFirstWord('மண்ணுயிரை காப்போம்');
  assert.equal(clean.ruleId, 'case_2_migum');
  assert.ok(
    clean.detailedReasons![0].explanation.includes('மண்ணுயிர் + ஐ = மண்ணுயிரை'),
    `Expected word-split explanation, got: ${clean.detailedReasons![0].explanation}`
  );
  assert.ok(clean.detailedReasons![0].explanation.includes('க்'));

  const fixed = runTamilGrammarCheck('மண்ணுயிரைக் காப்போம்');
  assert.equal(fixed[0].status, 'correct');
  assert.equal(fixed[0].sandhiDecision, 'migum');
  assert.equal(fixed[0].ruleId, 'case_2_migum');
  assert.ok(
    fixed.every(r => r.status === 'correct'),
    `Whole phrase should be correct, got: ${JSON.stringify(fixed.map(r => ({ word: r.original, status: r.status, ruleId: r.ruleId })))}`
  );

  // Bare nominative nouns ending in 'ரை' must NOT be misread as 2nd case.
  assert.equal(checkFirstWord('சித்திரை திருவிழா').suggestion, 'சித்திரைத்');
  assert.equal(checkFirstWord('சாரை பாம்பு').suggestion, 'சாரைப்');
});

test('வல்லினம் மிகும்: வன்தொடர்க் குற்றியலுகரம் & எண்ணுப்பெயர்', () => {
  assertMigum('பட்டு சேலை', 'பட்டுச்', 'van_thodar_migum');
  assertMigum('கிழக்கு பக்கம்', 'கிழக்குப்', 'van_thodar_migum');
  assertMigum('எட்டு தொகை', 'எட்டுத்');
  assertMigum('பத்து பாட்டு', 'பத்துப்');
});

test('வல்லினம் மிகும்: வினையெச்சம் & ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம்', () => {
  assertMigum('தேடி பார்த்தான்', 'தேடிப்', 'vinaiyecham_migum');
  assertMigum('போய் சொல்', 'போய்ச்', 'vinaiyecham_migum');
  assertMigum('படித்து பார்', 'படித்துப்');
  assertMigum('செய்ய சொன்னான்', 'செய்யச்', 'vinaiyecham_migum');
  assertMigum('படிக்க சென்றான்', 'படிக்கச்', 'vinaiyecham_migum');
  assertMigum('சொல்லாது போனான்', 'சொல்லாதுப்', 'vinaiyecham_migum');

  // ஈறுகெட்ட எதிர்மறைப் பெயரெச்சம்
  assertMigum('ஓடா குதிரை', 'ஓடாக்', 'eeruketta_migum');
  assertMigum('வாடா பூ', 'வாடாப்', 'eeruketta_migum');
  assertMigum('பொய்யா சொல்', 'பொய்யாச்', 'eeruketta_migum');
});

test('வல்லினம் மிகும்: ஓரெழுத்து ஒருமொழி & உரிச்சொல்/இடைச்சொல்', () => {
  assertMigum('தீ பிடித்தது', 'தீப்', 'orezhuthu_migum');
  assertMigum('பூ பறித்தாள்', 'பூப்', 'orezhuthu_migum');
  assertMigum('கை தட்டினான்', 'கைத்', 'orezhuthu_migum');

  assertMigum('மற்ற பையன்', 'மற்றப்', 'uri_idaichol_migum');
  assertMigum('இனி செய்', 'இனிச்', 'uri_idaichol_migum');
  assertMigum('தனி தமிழ்', 'தனித்', 'uri_idaichol_migum');
  assertMigum('புது சட்டை', 'புதுச்', 'uri_idaichol_migum');
  assertMigum('பொது கூட்டம்', 'பொதுக்', 'uri_idaichol_migum');
  assertMigum('நடு தெரு', 'நடுத்', 'uri_idaichol_migum');
  assertMigum('முழு கதை', 'முழுக்', 'uri_idaichol_migum');
  assertMigum('திரு கோவில்', 'திருக்', 'uri_idaichol_migum');
  assertMigum('மிக பெரிய', 'மிகப்', 'uri_idaichol_migum');
});

// ============================================================================
// 4. வல்லினம் மிகா இடங்கள் (no false positives + deletion of erroneous ஒற்று)
// ============================================================================

test('வல்லினம் மிகா: பெயரெச்சம், வியங்கோள், வினைமுற்று', () => {
  assertMigaathu('படித்த பையன்', 'படித்தப் பையன்', 'படித்த');
  assertMigaathu('நல்ல கதை', 'நல்லக் கதை', 'நல்ல');
  assertMigaathu('பெரிய கோவில்', 'பெரியக் கோவில்', 'பெரிய');
  assertMigaathu('வாழ்க தமிழ்', 'வாழ்கத் தமிழ்', 'வாழ்க');
  assertMigaathu('வந்தான் குமரன்', 'வந்தான்க் குமரன்', 'வந்தான்');
});

test('வல்லினம் மிகா: வினைத்தொகை, உம்மைத்தொகை, அடுக்குத்தொடர், இரட்டைக்கிளவி', () => {
  assertMigaathu('சுடு சொல்', 'சுடுச் சொல்', 'சுடு');
  assert.equal(checkFirstWord('குடி நீர்').status, 'correct');
  assertMigaathu('வளர் பிறை', 'வளர்ப் பிறை', 'வளர்');
  assertMigaathu('இரவு பகல்', 'இரவுப் பகல்', 'இரவு');
  assertMigaathu('தாய் தந்தை', 'தாய்த் தந்தை', 'தாய்');
  assertMigaathu('பட பட', 'படப் பட', 'பட');
  assertMigaathu('சல சல', 'சலச் சல', 'சல');
});

test('வல்லினம் மிகா: 3/6ம் வேற்றுமை, சுட்டுப் பெயர்கள், எண்ணுப்பெயர்கள், படி', () => {
  assertMigaathu('அவனோடு போனான்', 'அவனோடுப் போனான்', 'அவனோடு');
  assertMigaathu('அவனுடைய புத்தகம்', 'அவனுடையப் புத்தகம்', 'அவனுடைய');
  assertMigaathu('அது பெரியது', 'அதுப் பெரியது', 'அது');
  assertMigaathu('இது சிறியது', 'இதுச் சிறியது', 'இது');
  assertMigaathu('அவை பறந்தன', 'அவைப் பறந்தன', 'அவை');
  assertMigaathu('மூன்று புத்தகம்', 'மூன்றுப் புத்தகம்', 'மூன்று');
  assertMigaathu('ஐந்து கதை', 'ஐந்துக் கதை', 'ஐந்து');
});

// ============================================================================
// 5. Traditional & Agreement Rules
// ============================================================================

test('உயிர்-மெய் மரபு: ஓர்/ஒரு, அஃது/அது', () => {
  const orConsonant = checkFirstWord('ஓர் புத்தகம்');
  assert.equal(orConsonant.status, 'grammar-error');
  assert.equal(orConsonant.suggestion, 'ஒரு');
  assert.equal(orConsonant.ruleId, 'uyir_sandhi');

  const oruVowel = checkFirstWord('ஒரு அரசன்');
  assert.equal(oruVowel.status, 'grammar-error');
  assert.equal(oruVowel.suggestion, 'ஓர்');
  assert.equal(oruVowel.ruleId, 'uyir_sandhi');

  const akthuConsonant = checkFirstWord('அஃது பெரியது');
  assert.equal(akthuConsonant.status, 'grammar-error');
  assert.equal(akthuConsonant.suggestion, 'அது');
});

// ============================================================================
// 6. Edge Cases: Punctuation, Numbers, Mixed English, Newlines, Config Toggles
// ============================================================================

test('Edge cases: punctuation, numbers, mixed English, newlines, empty text', () => {
  assert.deepEqual(runTamilGrammarCheck(''), []);
  assert.deepEqual(runTamilGrammarCheck('   \n  '), []);

  // Punctuation boundary must prevent sandhi
  const punct = checkFirstWord('அந்த, பையன்');
  assert.equal(punct.status, 'correct');

  // Newline boundary must prevent sandhi
  const newline = checkFirstWord('அந்த\nபையன்');
  assert.equal(newline.status, 'correct');

  // Numbers & English words must not trigger false sandhi
  const numNext = checkFirstWord('அந்த 10 பையன்');
  assert.equal(numNext.status, 'correct');

  const engNext = checkFirstWord('இந்த book நன்றாக உள்ளது');
  assert.equal(engNext.status, 'correct');

  // Multi-sentence text evaluates each sentence independently
  const multi = runTamilGrammarCheck('அந்த பையன் வந்தான். நல்ல கதை படித்தான்.');
  assert.equal(multi[0].status, 'grammar-add');
  assert.equal(multi[0].suggestion, 'அந்தப்');
  assert.equal(multi[3].status, 'correct'); // நல்ல கதை -> மிகா
});

test('Config toggles & customSandhiRules', () => {
  // globalEnabled: false disables all checks
  const disabledAll = runTamilGrammarCheck('அந்த பையன்', { globalEnabled: false });
  assert.equal(disabledAll[0].status, 'correct');

  // ruleStates toggle disables specific rule
  const disabledRule = runTamilGrammarCheck('அந்த பையன்', {
    ruleStates: { vallinam_miguthal: false },
  });
  assert.equal(disabledRule[0].status, 'correct');

  // customSandhiRules overrides behavior
  const customDouble = runTamilGrammarCheck('மழை காலம்', {
    customSandhiRules: [
      {
        _id: 'c1',
        precedingWord: 'மழை',
        succeedingWord: 'காலம்',
        behavior: 'double',
        reason: 'பண்புத்தொகை / தனிப்பயன் விதி',
      },
    ],
  });
  assert.equal(customDouble[0].status, 'grammar-add');
  assert.equal(customDouble[0].suggestion, 'மழைக்');
});

test('இருபெயரொட்டுப் பண்புத்தொகை: பள்ளிப் பாடநூல், சாரைப் பாம்பு, மல்லிகைப் பூ & பனை மரம்', () => {
  const palli = checkFirstWord('பள்ளி பாடநூல்');
  assert.equal(palli.status, 'grammar-add');
  assert.equal(palli.suggestion, 'பள்ளிப்');
  assert.equal(palli.ruleId, 'thogai_migum');
  assert.ok(palli.detailedReasons?.[0]?.explanation.includes('இருபெயரொட்டுப் பண்புத்தொகை'));
  assert.ok(palli.detailedReasons?.[0]?.explanation.includes('நான்காம் வேற்றுமை உருபும் பயனும் உடன்தொக்க தொகை'));
  assert.ok(palli.detailedReasons?.[0]?.explanation.includes('பள்ளி + பாடநூல் = பள்ளிப் பாடநூல்'));

  assert.equal(checkFirstWord('பள்ளிப் பாடநூல்').status, 'correct');

  const saarai = checkFirstWord('சாரை பாம்பு');
  assert.equal(saarai.status, 'grammar-add');
  assert.equal(saarai.suggestion, 'சாரைப்');
  assert.equal(saarai.ruleId, 'thogai_migum');

  const malligai = checkFirstWord('மல்லிகை பூ');
  assert.equal(malligai.status, 'grammar-add');
  assert.equal(malligai.suggestion, 'மல்லிகைப்');
  assert.equal(malligai.ruleId, 'thogai_migum');

  // மகர வருமொழி (பனை மரம்) -> வல்லினம் மிகாது
  assert.equal(checkFirstWord('பனை மரம்').status, 'correct');
});

test('துணைவினை இணைப்பு: தெரிவித்துக்கொள்கிறேன், புரிந்துகொள்ள, தெரிந்துகொள்ள, அறிந்துகொள்ள', () => {
  const cases: Array<[string, string, 'migum' | 'migathu']> = [
    ['தெரிவித்து கொள்கிறேன்', 'தெரிவித்துக்கொள்கிறேன்', 'migum'],
    ['தெரிவித்துக் கொள்கிறேன்', 'தெரிவித்துக்கொள்கிறேன்', 'migum'],
    ['புரிந்து கொள்ள', 'புரிந்துகொள்ள', 'migathu'],
    ['தெரிந்து கொள்ள', 'தெரிந்துகொள்ள', 'migathu'],
    ['அறிந்து கொள்ள', 'அறிந்துகொள்ள', 'migathu'],
    ['படித்து கொள்ளவும்', 'படித்துக்கொள்ளவும்', 'migum'],
    ['எழுதி கொள்ளவும்', 'எழுதிக்கொள்ளவும்', 'migum'],
    ['செய்து கொள்ள', 'செய்துகொள்ள', 'migathu'],
    ['கேட்டு கொள்கிறேன்', 'கேட்டுக்கொள்கிறேன்', 'migum'],
  ];

  for (const [input, expected, expectedDecision] of cases) {
    const res = checkFirstWord(input);
    assert.equal(res.status, 'grammar-error', `Expected grammar-error for "${input}"`);
    assert.equal(res.suggestion, expected, `Expected "${expected}" for "${input}"`);
    assert.equal(res.mergeWithNext, true, `Expected mergeWithNext=true for "${input}"`);
    assert.equal(res.ruleId, 'thunai_vinai_join', `Expected thunai_vinai_join for "${input}"`);
    assert.equal(res.sandhiDecision, expectedDecision, `Expected sandhiDecision=${expectedDecision} for "${input}"`);
    assert.ok((res.detailedReasons?.length ?? 0) > 0);
  }
});

test('மென்தொடர் vs வன்தொடர்க் குற்றியலுகர வினையெச்சம்: தெரிந்து கொண்டார் (மிகாது) vs படித்துக் கொண்டார் (மிகும்)', () => {
  // தெரிந்து கொண்டார் -> சரியானது (ஒற்று மிகாது, சேர்ந்து வராது)
  const therinthuOk = checkFirstWord('தெரிந்து கொண்டார்');
  assert.equal(therinthuOk.status, 'correct');
  assert.equal(therinthuOk.sandhiDecision, 'migathu');
  assert.equal(therinthuOk.ruleId, 'men_thodar_migaathu');

  // தெரிந்துக் கொண்டார் -> தவறான ஒற்று நீக்கப்பட வேண்டும்
  const therinthuErr = checkFirstWord('தெரிந்துக் கொண்டார்');
  assert.equal(therinthuErr.status, 'grammar-del');
  assert.equal(therinthuErr.suggestion, 'தெரிந்து');
  assert.equal(therinthuErr.ruleId, 'men_thodar_migaathu');
  assert.ok(therinthuErr.detailedReasons?.[0]?.explanation.includes('மென்தொடர்க் குற்றியலுகரம்'));

  // படித்துக் கொண்டார் -> சரியானது (வன்தொடர் ஒற்று மிகும்)
  assert.equal(checkFirstWord('படித்துக் கொண்டார்').status, 'correct');

  // படித்து கொண்டார் -> ஒற்று (க்) மிக வேண்டும்
  const padiththuErr = checkFirstWord('படித்து கொண்டார்');
  assert.equal(padiththuErr.status, 'grammar-add');
  assert.equal(padiththuErr.suggestion, 'படித்துக்');
  assert.equal(padiththuErr.ruleId, 'van_thodar_migum');

  // தண்ணீர்க் குடம், பள்ளிக் கூடம், எடுத்துச் சென்றான், எழுந்து சென்றான்
  const thanneer = checkFirstWord('தண்ணீர் குடம்');
  assert.equal(thanneer.status, 'grammar-add');
  assert.equal(thanneer.suggestion, 'தண்ணீர்க்');
  assert.equal(thanneer.ruleId, 'thogai_migum');
  assert.equal(checkFirstWord('தண்ணீர்க் குடம்').status, 'correct');

  const palliKoodam = checkFirstWord('பள்ளி கூடம்');
  assert.equal(palliKoodam.status, 'grammar-add');
  assert.equal(palliKoodam.suggestion, 'பள்ளிக்');

  const eduththu = checkFirstWord('எடுத்து சென்றான்');
  assert.equal(eduththu.status, 'grammar-add');
  assert.equal(eduththu.suggestion, 'எடுத்துச்');
  assert.equal(eduththu.ruleId, 'van_thodar_migum');

  assert.equal(checkFirstWord('எழுந்து சென்றான்').status, 'correct');
  const ezhunthuErr = checkFirstWord('எழுந்துச் சென்றான்');
  assert.equal(ezhunthuErr.status, 'grammar-del');
  assert.equal(ezhunthuErr.suggestion, 'எழுந்து');
});

test('முழுமையான ஒற்று மிகும் & மிகா விதிகள்: போல, முன்னர், சித்திரை, ய்/ர்/ழ் vs நனி/கடி/மா, உயர்திணை, ஆ-வினா', () => {
  // மிகும்: போல, முன்னர், சித்திரை, கடு, இரா, தாய் பாசம், வேலி கம்பி, புலமை சிறப்பு
  assert.equal(checkFirstWord('போல சீறினான்').suggestion, 'போலச்');
  assert.equal(checkFirstWord('முன்னர் பார்த்தோம்').suggestion, 'முன்னர்ப்');
  assert.equal(checkFirstWord('சித்திரை திருவிழா').suggestion, 'சித்திரைத்');
  assert.equal(checkFirstWord('கடு சிறிது').suggestion, 'கடுச்');
  assert.equal(checkFirstWord('இரா பகல்').suggestion, 'இராப்');
  assert.equal(checkFirstWord('தாய் பாசம்').suggestion, 'தாய்ப்');
  assert.equal(checkFirstWord('வேலி கம்பி').suggestion, 'வேலிக்');
  assert.equal(checkFirstWord('புலமை சிறப்பு').suggestion, 'புலமைச்');

  // மிகா: நனி, கடி, மா, ஒவ்வொரு, அவ்வாறு, யாது, உயர்திணை (தங்கை பெண், காளி கோயில்), ஆ-வினா (அவனா சொன்னான்)
  assert.equal(checkFirstWord('நனி சிறந்தது').status, 'correct');
  assert.equal(checkFirstWord('கடி நகர்').status, 'correct');
  assert.equal(checkFirstWord('மா பெரிய').status, 'correct');
  assert.equal(checkFirstWord('ஒவ்வொரு பையன்').status, 'correct');
  assert.equal(checkFirstWord('அவ்வாறு செய்தான்').status, 'correct');
  assert.equal(checkFirstWord('தங்கை பெண்').status, 'correct');
  assert.equal(checkFirstWord('காளி கோயில்').status, 'correct');
  assert.equal(checkFirstWord('அவனா சொன்னான்').status, 'correct');
  assert.equal(checkFirstWord('சிறு குழந்தை').status, 'correct');

  // எழுவாய்த் தொடர் & 'ர்' ஈறு: நாலடியார் கூறும் (மிகாது)
  const naladiyarOk = checkFirstWord('நாலடியார் கூறும்');
  assert.equal(naladiyarOk.status, 'correct');
  assert.equal(naladiyarOk.ruleId, 'eluvai_migaathu');

  const naladiyarErr = checkFirstWord('நாலடியார்க் கூறும்');
  assert.equal(naladiyarErr.status, 'grammar-del');
  assert.equal(naladiyarErr.suggestion, 'நாலடியார்');
  assert.equal(naladiyarErr.ruleId, 'eluvai_migaathu');

  // 'ர்' மெய்யீற்று விதி & ஆறாம் வேற்றுமைத் தொகை: முதியோர் தினத்தில், தமிழர் திருநாள், கபிலர் பாட்டு
  const muthiyorOk = checkFirstWord('முதியோர் தினத்தில்');
  assert.equal(muthiyorOk.status, 'correct');
  assert.equal(muthiyorOk.ruleId, 'case_6_migaathu');

  const muthiyorErr = checkFirstWord('முதியோர்த் தினத்தில்');
  assert.equal(muthiyorErr.status, 'grammar-del');
  assert.equal(muthiyorErr.suggestion, 'முதியோர்');
  assert.equal(muthiyorErr.ruleId, 'case_6_migaathu');

  assert.equal(checkFirstWord('தமிழர் திருநாள்').status, 'correct');
  assert.equal(checkFirstWord('கபிலர் பாட்டு').status, 'correct');
});

test('வல்லினம் மிகா: இயற்பெயர் + பெயர் மற்றும் நூல் பெயர் + போன்றவை', () => {
  const nameIntro = runTamilGrammarCheck('இயற்பெயர் பி.வி அகிலாண்டம்');
  assert.equal(nameIntro[0].status, 'correct');
  assert.equal(nameIntro[0].ruleId, 'name_intro_migaathu');

  const nameIntro2 = checkFirstWord('இயற்பெயர் கண்ணன்');
  assert.equal(nameIntro2.status, 'correct');
  assert.equal(nameIntro2.ruleId, 'name_intro_migaathu');

  const nameIntroErr = checkFirstWord('இயற்பெயர்க் கண்ணன்');
  assert.equal(nameIntroErr.status, 'grammar-del');
  assert.equal(nameIntroErr.suggestion, 'இயற்பெயர்');

  const bookLike = runTamilGrammarCheck('பாவை விளக்கு போன்றவை.');
  assert.equal(bookLike[0].status, 'correct');
  assert.equal(bookLike[1].status, 'correct');
  assert.equal(bookLike[1].ruleId, 'next_idaichol_migaathu');

  const bookLikeErr = runTamilGrammarCheck('பாவை விளக்குப் போன்றவை.');
  assert.equal(bookLikeErr[1].status, 'grammar-del');
  assert.equal(bookLikeErr[1].suggestion, 'விளக்கு');
});

test('அஃறிணை எழுவாய் + உட்பொதிந்த தன்மைப் பெயர் + வினையாலணையும் பெயர் (வளர்த்தது) தவறாகத் திருத்தப்படாது', () => {
  const res = runTamilGrammarCheck('இந்தச் செவ்வாழை நம்மக் கொல்லையிலே நாம் உழைத்து வளர்த்தது.');
  assert.ok(
    res.every((r) => r.status === 'correct'),
    `Expected no errors, got: ${JSON.stringify(res.filter((r) => r.status !== 'correct'))}`
  );
});

test('பட்டம்/உறவுப் பெயர் + இயற்பெயர் (மிகாது) மற்றும் சென்னைப் பச்சையப்பன் / குழந்தைகளைப் பார்த்தான் (மிகும்)', () => {
  const kavimani = runTamilGrammarCheck('கவிமணி தேசிக விநாயகம் பிள்ளை');
  assert.ok(kavimani.every((r) => r.status === 'correct'));

  const kuppi = runTamilGrammarCheck('செங்கோடனின் மனைவி குப்பிக்கு ஏற்பட்டது');
  assert.ok(kuppi.every((r) => r.status === 'correct'));

  assertMigum('சென்னை பச்சையப்பன் கல்லூரியில்', 'சென்னைப்');
  assertMigum('குழந்தைகளை பார்த்தான்', 'குழந்தைகளைப்', 'case_2_migum');
});

test('உவம உருபு போல/போலிருக்கும் முன் வல்லினம் மிகாது: தோற்றத்தில் மலை போலிருக்கும் யானைகளாக', () => {
  const valid = runTamilGrammarCheck('தோற்றத்தில் மலை போலிருக்கும் யானைகளாக');
  assert.ok(
    valid.every((r) => r.status === 'correct'),
    `Expected no errors, got: ${JSON.stringify(valid.filter((r) => r.status !== 'correct'))}`
  );

  const invalid = runTamilGrammarCheck('தோற்றத்தில் மலைப் போலிருக்கும் யானைகளாக');
  assert.equal(invalid[1].status, 'grammar-del');
  assert.equal(invalid[1].suggestion, 'மலை');
});

test('நன்னூல் வினையெச்சம் (-ஆக, இகர ஈறு, செய வாய்பாடு) மற்றும் விடுதலைக் கீதங்களுக்கு', () => {
  const validPhrases = [
    'கொஞ்சம் விளக்கமாகச் சொல்.',
    'நன்றாகப் புரிந்தது.',
    'ஏற்றிக் கூறியிருப்பார்.',
    'காணப் பொறுக்காத கதிரவன்',
    'அடிமைப்பட்டவர்களின் விடுதலைக் கீதங்களுக்கு',
  ];
  for (const p of validPhrases) {
    const res = runTamilGrammarCheck(p).filter((r) => r.status !== 'correct');
    assert.equal(res.length, 0, `Expected no errors for: ${p}, got: ${JSON.stringify(res)}`);
  }

  const vRes = runTamilGrammarCheck('கொஞ்சம் விளக்கமாக சொல்.');
  assert.equal(vRes[1].status, 'grammar-add');
  assert.equal(vRes[1].suggestion, 'விளக்கமாகச்');
  assertMigum('நன்றாக புரிந்தது.', 'நன்றாகப்');
  assertMigum('ஏற்றி கூறியிருப்பார்.', 'ஏற்றிக்');
  assertMigum('காண பொறுக்காத கதிரவன்', 'காணப்');
  const gRes = runTamilGrammarCheck('அடிமைப்பட்டவர்களின் விடுதலை கீதங்களுக்கு');
  assert.equal(gRes[1].status, 'grammar-add');
  assert.equal(gRes[1].suggestion, 'விடுதலைக்');
});

test('டண்ணகர விதி (ண் + டகர வர்க்கம் ட..டௌ): ன் வராது, ண் மட்டுமே வரும்', () => {
  const validWords = [
    'மாட்டிக்கொண்டேன்',
    'கண்டேன்',
    'உண்டேன்',
    'நண்டு',
    'வண்டு',
    'தொண்டை',
    'இன்டர்நெட்',
  ];
  for (const w of validWords) {
    const res = runTamilGrammarCheck(w).filter((r) => r.status !== 'correct');
    assert.equal(res.length, 0, `Expected no errors for valid word: ${w}, got: ${JSON.stringify(res)}`);
  }

  const invalidPairs: Array<[string, string]> = [
    ['மாட்டிக்கொன்டேன்', 'மாட்டிக்கொண்டேன்'],
    ['கன்டேன்', 'கண்டேன்'],
    ['உன்டேன்', 'உண்டேன்'],
    ['நன்டு', 'நண்டு'],
    ['வன்டு', 'வண்டு'],
    ['தொன்டை', 'தொண்டை'],
    // All 12 டகர வர்க்க forms: ட, டா, டி, டீ, டு, டூ, டெ, டே, டை, டொ, டோ, டௌ
    ['கொன்ட', 'கொண்ட'],
    ['கொன்டா', 'கொண்டா'],
    ['மன்டி', 'மண்டி'],
    ['தூன்டீ', 'தூண்டீ'],
    ['தூன்டு', 'தூண்டு'],
    ['கொன்டூ', 'கொண்டூ'],
    ['கொன்டெ', 'கொண்டெ'],
    ['உன்டே', 'உண்டே'],
    ['சன்டை', 'சண்டை'],
    ['கொன்டொ', 'கொண்டொ'],
    ['கொன்டோ', 'கொண்டோ'],
    ['கொன்டௌ', 'கொண்டௌ'],
  ];

  for (const [wrong, expected] of invalidPairs) {
    const res = runTamilGrammarCheck(wrong);
    assert.equal(res[0].status, 'grammar-error', `Expected grammar-error for ${wrong}`);
    assert.equal(res[0].suggestion, expected, `Expected ${expected} for ${wrong}`);
    assert.equal(res[0].ruleId, 'mayangoli_dannagaram');
  }
});

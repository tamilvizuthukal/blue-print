import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { runTamilGrammarCheck } from '../../utils/tamilChecker';

const require = createRequire(import.meta.url);
const { classifyOovEntity, shouldProtectOovWord } = require(path.join(process.cwd(), 'server/oovProtection.js'));

const catalogPath = path.join(process.cwd(), 'tests/linguistic/rules-catalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

test('Phase 10 Rule Audit: all 59 grammar rules are cataloged with unique canonical IDs and exceptions', () => {
  assert.equal(catalog.rules.length, 59, 'Expected exactly 59 cataloged grammar rules');
  const seen = new Set<string>();
  for (const rule of catalog.rules) {
    assert.ok(rule.canonicalId, 'Rule must have canonicalId');
    assert.ok(!seen.has(rule.canonicalId), `Duplicate canonicalId: ${rule.canonicalId}`);
    seen.add(rule.canonicalId);
    assert.ok(rule.category, `Rule ${rule.canonicalId} missing category`);
    assert.ok(Array.isArray(rule.exceptions), `Rule ${rule.canonicalId} missing exceptions array`);
  }
});

test('Phase 10 Positive, Negative, and Boundary Grammar Cases (JS Engine)', () => {
  const cases: Array<{
    id: string;
    input: string;
    shouldFlag: boolean;
    expectedRuleId?: string;
    type: 'positive' | 'negative' | 'boundary';
  }> = [
    // Positive cases (errors that must be caught)
    { id: 'P10-POS-01', input: 'அந்த பையன் வந்தான்.', shouldFlag: true, expectedRuleId: 'suttu_vina_migum', type: 'positive' },
    { id: 'P10-POS-02', input: 'இந்த கதை நன்றாக உள்ளது.', shouldFlag: true, expectedRuleId: 'suttu_vina_migum', type: 'positive' },
    { id: 'P10-POS-03', input: 'முழு கதை படித்தேன்.', shouldFlag: true, expectedRuleId: 'uri_idaichol_migum', type: 'positive' },
    { id: 'P10-POS-04', input: 'படித்து கொண்டார்.', shouldFlag: true, expectedRuleId: 'van_thodar_migum', type: 'positive' },
    { id: 'P10-POS-05', input: 'நல்லக் கதை எழுதினான்.', shouldFlag: true, expectedRuleId: 'peyarecham_migaathu', type: 'positive' },
    { id: 'P10-POS-06', input: 'ஐந்துக் கதை படித்தேன்.', shouldFlag: true, expectedRuleId: 'en_migaathu', type: 'positive' },
    { id: 'P10-POS-07', input: 'விடாமுயர்ச்சி வெற்றி தரும்.', shouldFlag: true, expectedRuleId: 'marabu_vazhuu', type: 'positive' },
    { id: 'P10-POS-08', input: 'நாங்கள் பள்ளிக்குச் சென்றேன்.', shouldFlag: true, expectedRuleId: 'verb_agreement', type: 'positive' },
    { id: 'P10-POS-09', input: 'அவர்கள் பள்ளிக்குச் சென்றான்.', shouldFlag: true, expectedRuleId: 'verb_agreement', type: 'positive' },
    { id: 'P10-POS-10', input: 'ஒரு அரசன் நாட்டை ஆண்டான்.', shouldFlag: true, expectedRuleId: 'uyir_sandhi', type: 'positive' },

    // Negative / No-Op cases (valid Tamil sentences that must NOT be altered)
    { id: 'P10-NEG-01', input: 'அது கண்டேன்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-02', input: 'தமிழர் பண்பாடு சிறந்தது.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-03', input: 'ஓர் அரசன் நாட்டை ஆண்டார்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-04', input: 'பறவை படபட என்று பறந்தது.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-05', input: 'பாரதியார் கவிதை சிறந்தது.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-06', input: 'உணவு பொருள்கள் வாங்கினோம்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-07', input: 'அதிக பலம் தேவை.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-08', input: 'நான் நேற்று பள்ளிக்குச் செல்லவில்லை.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-09', input: 'அவள் பாடம் படித்துக் கொண்டாள்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-10', input: 'குழந்தைகள் மகிழ்ச்சியாக விளையாடினார்கள்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-11', input: 'டாக்டர் அப்துல் கலாம் உரையாற்றினார்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-12', input: 'இரவு பகல் பாராமல் உழைத்தான்.', shouldFlag: false, type: 'negative' },
    { id: 'P10-NEG-13', input: 'பல்வேறு நீர்நிலைகள் குறித்துத் தமிழ் இலக்கியங்கள் குறிப்பிடுகின்றன.', shouldFlag: false, type: 'negative' },

    // Boundary cases (punctuation, quotes, initials, honorifics, compound boundaries)
    { id: 'P10-BND-01', input: 'அந்த, பையன் வந்தான்.', shouldFlag: false, type: 'boundary' },
    { id: 'P10-BND-02', input: 'இயற்பெயர் பி.வி. அகிலாண்டம்.', shouldFlag: false, type: 'boundary' },
    { id: 'P10-BND-03', input: 'பாவை விளக்கு போன்றவை உள்ளன.', shouldFlag: false, type: 'boundary' },
    { id: 'P10-BND-04', input: 'முதியோர் தினத்தில் வாழ்த்துகள்.', shouldFlag: false, type: 'boundary' },
    { id: 'P10-BND-05', input: 'பள்ளி கூடம் சென்றான்.', shouldFlag: true, expectedRuleId: 'thogai_migum', type: 'boundary' },
  ];

  for (const c of cases) {
    const res = runTamilGrammarCheck(c.input);
    const flagged = res.filter((r) => r.status !== 'correct');
    if (c.shouldFlag) {
      assert.ok(flagged.length > 0, `${c.id} (${c.type}): Expected flag for "${c.input}"`);
      if (c.expectedRuleId) {
        assert.ok(
          flagged.some((f) => f.ruleId === c.expectedRuleId),
          `${c.id}: Expected ruleId ${c.expectedRuleId}, got ${flagged.map((f) => f.ruleId).join(', ')}`
        );
      }
    } else {
      assert.equal(
        flagged.length,
        0,
        `${c.id} (${c.type}): False positive on "${c.input}": ${flagged.map((f) => `${f.original}->${f.suggestion}(${f.ruleId})`).join(', ')}`
      );
    }
  }
});

test('Phase 10 OOV & Entity Protection protects proper nouns, place names, school names, and technical terms', () => {
  // Proper nouns
  assert.equal(classifyOovEntity('ரவிக்குமார்', 'திரு.', 'வந்தார்').protected, true);
  assert.equal(classifyOovEntity('பி.வி.', 'இயற்பெயர்', 'அகிலாண்டம்').protected, true);

  // Place names
  assert.equal(classifyOovEntity('பாலக்காடு', 'நான்', 'சென்றேன்').protected, true);
  assert.equal(classifyOovEntity('திருநெல்வேலி', '', 'மாவட்டம்').protected, true);
  assert.equal(classifyOovEntity('சிவகாசிபுரம்', '', '').protected, true);

  // School & institution names
  assert.equal(classifyOovEntity('வித்யாநிகேதன்', 'அரசு', 'பள்ளி').protected, true);
  assert.equal(classifyOovEntity('பாரதிதாசன்', '', 'பல்கலைக்கழகம்').protected, true);

  // Technical terms
  assert.equal(classifyOovEntity('அல்காரிதம்', '', '').protected, true);
  assert.equal(classifyOovEntity('டெக்னாலஜி', '', '').protected, true);
  assert.equal(classifyOovEntity('கம்ப்யூட்டர்', '', '').protected, true);

  // Conservative OOV: unknown ordinary words are not blindly flagged unless strictDictionaryMode=true
  assert.equal(shouldProtectOovWord('புதியசொல்', '', '', {}).protected, true);
  assert.equal(shouldProtectOovWord('புதியசொல்', '', '', { strictDictionaryMode: true }).protected, false);

  // Invalid Tamil cluster (double vowel sign) is NOT protected
  assert.equal(shouldProtectOovWord('தமிழாா', '', '', {}).protected, false);
});

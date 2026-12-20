import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PHENOMENA_CATALOG, checkContextualGrammar } = require(
  path.join(process.cwd(), 'server/contextualGrammarEngine.js')
);

test('Phase 14 Contextual Grammar Engine covers all 20 required Tamil linguistic phenomena', () => {
  assert.equal(PHENOMENA_CATALOG.length, 20);
  const expected = [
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
  for (const item of expected) {
    assert.ok(PHENOMENA_CATALOG.includes(item), `Missing phenomenon: ${item}`);
  }
});

test('Phase 14 detects real-word contextual errors (வலி->வழி, மலை->மழை) without breaking valid No-Op sentences', () => {
  const err1 = checkContextualGrammar('தாய் தன் குழந்தையை அன்புடன் வலி நடத்தினாள்.');
  assert.ok(err1.issues.some((i: any) => i.rule_id === 'contextual_real_word_error' && i.suggestion === 'வழி'));

  const err2 = checkContextualGrammar('இன்று காலை மலை பெய்தது.');
  assert.ok(err2.issues.some((i: any) => i.rule_id === 'contextual_real_word_error' && i.suggestion === 'மழை'));

  const valid = checkContextualGrammar('மலை மீது கோயில் உள்ளது.');
  assert.equal(valid.issues.length, 0);
});

test('Phase 14 tracks multi-sentence pronoun/subject context across paragraphs', () => {
  const mismatch = checkContextualGrammar('கண்ணன் பள்ளிக்குச் சென்றான். பாடம் படித்தாள்.');
  assert.ok(
    mismatch.issues.some((i: any) => i.rule_id === 'cross_sentence_pronoun_mismatch'),
    'Expected cross-sentence pronoun mismatch'
  );

  const valid = checkContextualGrammar('கண்ணன் பள்ளிக்குச் சென்றான். பாடம் படித்தான்.');
  assert.equal(valid.issues.length, 0);
});

test('Phase 14 checks tense cues, question formation, postpositions, and colloquial style safely', () => {
  const tense = checkContextualGrammar('நேற்று அவன் பள்ளிக்கு வருவான்.');
  assert.ok(tense.issues.some((i: any) => i.rule_id === 'contextual_tense_mismatch'));

  const question = checkContextualGrammar('நீங்கள் எங்கே சென்றீர்கள்.');
  assert.ok(question.issues.some((i: any) => i.rule_id === 'question_mark_expected' && i.suggestion.endsWith('?')));

  const postpos = checkContextualGrammar('அவன் வீட்டுக்கு இருந்து வந்தான்.');
  assert.ok(postpos.issues.some((i: any) => i.rule_id === 'postposition_case_mismatch'));

  const colloquial = checkContextualGrammar('நேற்று மழை வந்துச்சு.');
  assert.ok(colloquial.issues.some((i: any) => i.rule_id === 'colloquial_style_advisory'));
});

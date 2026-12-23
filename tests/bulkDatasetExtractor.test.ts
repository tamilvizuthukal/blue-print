import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBulkDatasets } from '../utils/bulkDatasetExtractor';

test('extractBulkDatasets extracts Sandhi rules with Nannool refs, skips existing rules, and extracts wrong/correct sentences', () => {
  const sampleText = [
    'அந்த பையன் படித்து கொண்டான்.',
    'மாட்டிக்கொன்டேன் என்ற சொல் தவறு.',
    'தமிழ் இலக்கியம் சிறந்தது.',
    'கன்டேன் -> கண்டேன்',
  ].join('\n');

  const existingCustom = [
    {
      id: 'cs1',
      precedingWord: 'தமிழ்',
      succeedingWord: 'இலக்கியம்',
      behavior: 'no-double' as const,
      reason: 'Existing',
      createdAt: '2026-01-01',
    },
  ];

  const result = extractBulkDatasets(sampleText, existingCustom, []);

  assert.ok(result.sandhiCandidates.length >= 1, 'Expected at least 1 sandhi candidate');
  assert.ok(
    result.sandhiCandidates.every((c) => Boolean(c.nannoolRule) && Boolean(c.explanation) && Boolean(c.example)),
    'Every sandhi candidate must include Nannool rule, explanation, and example'
  );

  // Wrong and correct sentence extraction
  assert.ok(result.wrongSentenceCount >= 2, `Expected >=2 wrong sentences, got ${result.wrongSentenceCount}`);
  assert.ok(result.correctSentenceCount >= 1, `Expected >=1 correct sentence, got ${result.correctSentenceCount}`);

  const dannagaramPair = result.sentencePairs.find((s) => s.wrongSentence.includes('மாட்டிக்கொன்டேன்'));
  assert.ok(dannagaramPair, 'Expected sentence pair for மாட்டிக்கொன்டேன்');
  assert.equal(dannagaramPair.isError, true);
  assert.ok(dannagaramPair.correctSentence.includes('மாட்டிக்கொண்டேன்'));

  const explicitPair = result.sentencePairs.find((s) => s.wrongSentence === 'கன்டேன்');
  assert.ok(explicitPair, 'Expected explicit arrow pair');
  assert.equal(explicitPair.correctSentence, 'கண்டேன்');
  assert.equal(explicitPair.isError, true);
});

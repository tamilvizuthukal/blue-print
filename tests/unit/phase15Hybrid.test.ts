import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { proofreadText } = require(path.join(process.cwd(), 'server/hybridProofreader.js'));

test('Phase 15 Hybrid Engine calibrates confidence and preserves valid No-Op sentences', async () => {
  const res = await proofreadText('மாணவர்கள் பள்ளிக்குச் சென்றார்கள்.', { use_ai: false });
  assert.equal(res.status, 'completed');
  assert.equal(res.corrected_text, 'மாணவர்கள் பள்ளிக்குச் சென்றார்கள்.');
  assert.equal(res.changes.length, 0);
  assert.equal(res.semantic_preserved, true);
});

test('Phase 15 Hybrid Engine catches contextual real-word errors and sets auto_apply=false', async () => {
  const res = await proofreadText('தாய் தன் குழந்தையை அன்புடன் வலி நடத்தினாள்.', { use_ai: false });
  assert.equal(res.status, 'completed');
  assert.ok(res.changes.length >= 1);
  const realWord = res.changes.find((c: any) => c.suggestion === 'வழி');
  assert.ok(realWord, 'Expected contextual real-word suggestion வழி');
  assert.equal(realWord.auto_apply, false);
  assert.ok(realWord.confidence_tier === 'high' || realWord.confidence_tier === 'medium');
});

test('Phase 15 Hybrid Engine holds low-confidence colloquial style suggestions for human review without forcing replacement', async () => {
  const res = await proofreadText('நேற்று மழை வந்துச்சு.', { use_ai: false });
  assert.equal(res.status, 'completed');
  const styleChange = res.changes.find((c: any) => c.rule_id === 'colloquial_style_advisory');
  assert.ok(styleChange, 'Expected colloquial style advisory');
  assert.equal(styleChange.confidence_tier, 'medium');
  assert.equal(styleChange.needs_human_review, true);
  assert.equal(styleChange.auto_apply, false);
  // Because confidence < 0.85, it must NOT be force-applied into corrected_text
  assert.equal(res.corrected_text, 'நேற்று மழை வந்துச்சு.');
});

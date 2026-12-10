import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSubUnitBalance, partitionMarks } from '../utils/subUnitBalancer';

const tokensIn = (marks: number[], currentLoads: number[]) => {
  const tokens: { marks: number; bin: number }[] = [];
  marks.forEach(mark => {
    const bin = currentLoads.findIndex(load => load >= mark);
    if (bin >= 0) {
      currentLoads[bin] -= mark;
      tokens.push({ marks: mark, bin });
    } else {
      tokens.push({ marks: mark, bin: 0 });
    }
  });
  return tokens;
};

test('partitionMarks finds optimal whole-mark distributions for common unit totals', () => {
  const cases: { marks: number[]; bins: number; max: number; spread: number }[] = [
    { marks: [6, 1, 1], bins: 3, max: 6, spread: 5 },
    { marks: [5, 3], bins: 3, max: 5, spread: 5 },
    { marks: [3, 3, 2], bins: 3, max: 3, spread: 1 },
    { marks: [5, 2, 1], bins: 3, max: 5, spread: 4 },
    { marks: [6, 2], bins: 3, max: 6, spread: 6 },
    { marks: [5, 5, 6], bins: 3, max: 6, spread: 1 },
    { marks: [4, 4], bins: 3, max: 4, spread: 4 },
  ];

  for (const entry of cases) {
    const plan = partitionMarks(entry.marks, entry.bins, { randomize: false });
    assert.equal(plan.maxLoad, entry.max, `max for ${entry.marks.join('+')}`);
    assert.equal(plan.spread, entry.spread, `spread for ${entry.marks.join('+')}`);
    assert.equal(plan.loads.reduce((sum, load) => sum + load, 0), entry.marks.reduce((sum, mark) => sum + mark, 0));
  }
});

test('unavoidable whole-mark combinations such as 6+1+1 are treated as balanced', () => {
  const analysis = analyzeSubUnitBalance(tokensIn([6, 1, 1], [6, 1, 1]), 3);
  assert.equal(analysis.balanced, true);
  assert.deepEqual(analysis.overfullBins, []);
  assert.deepEqual(analysis.bestLoads, [6, 1, 1]);
});

test('front-loaded units such as 5+2+1 are not reported as unbalanced', () => {
  const analysis = analyzeSubUnitBalance(tokensIn([5, 2, 1], [5, 2, 1]), 3);
  assert.equal(analysis.balanced, true);
  assert.deepEqual(analysis.overfullBins, []);
});

test('fewer questions than sub-units (5+3 across 3) is balanced', () => {
  const analysis = analyzeSubUnitBalance(tokensIn([5, 3], [5, 3, 0]), 3);
  assert.equal(analysis.balanced, true);
  assert.equal(analysis.bestMaxLoad, 5);
});

test('stacking all unit questions in one sub-unit is flagged with concrete moves', () => {
  const analysis = analyzeSubUnitBalance(tokensIn([5, 5, 6], [16, 0, 0]), 3);
  assert.equal(analysis.balanced, false);
  assert.deepEqual(analysis.overfullBins, [0]);
  assert.equal(analysis.bestMaxLoad, 6);
  assert.deepEqual(analysis.bestLoads, [6, 5, 5]);
  assert.equal(analysis.moves.length, 2);
});

test('an 8M unit placed as 8+0+0 is rebalanced to 3+3+2', () => {
  const analysis = analyzeSubUnitBalance(tokensIn([3, 3, 2], [8, 0, 0]), 3);
  assert.equal(analysis.balanced, false);
  assert.deepEqual(analysis.bestLoads, [3, 3, 2]);
  assert.equal(analysis.bestMaxLoad, 3);
  assert.ok(analysis.moves.length >= 2);
});

test('every random whole-mark combination has an achievable optimal maximum', () => {
  const markPool = [1, 2, 3, 4, 5, 6];
  for (let run = 0; run < 200; run += 1) {
    const count = 2 + Math.floor(Math.random() * 7);
    const marks = Array.from({ length: count }, () => markPool[Math.floor(Math.random() * markPool.length)]);
    const bins = 2 + Math.floor(Math.random() * 3);
    const currentBins = Array.from({ length: count }, () => Math.floor(Math.random() * bins));
    const analysis = analyzeSubUnitBalance(
      marks.map((mark, index) => ({ marks: mark, bin: currentBins[index] })),
      bins
    );
    assert.ok(analysis.bestMaxLoad >= Math.ceil(marks.reduce((sum, mark) => sum + mark, 0) / bins) - 1e-9);
    assert.ok(analysis.bestLoads.reduce((sum, load) => sum + load, 0) === marks.reduce((sum, mark) => sum + mark, 0));
    for (const bin of analysis.overfullBins) {
      assert.ok(analysis.currentLoads[bin] > analysis.bestMaxLoad);
    }
  }
});

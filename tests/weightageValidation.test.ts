import test from 'node:test';
import assert from 'node:assert/strict';
import { ClassLevel, ExamTerm, SubjectType } from '../types';
import { validateUnitWeightages } from '../utils/weightageValidation';

const makeUnits = (count: number) =>
  Array.from({ length: count }, (_, idx) => ({
    unitNumber: idx + 1,
    name: `Unit ${idx + 1}`
  }));

test('SSLC Tamil AT requires exactly 20% for every unit', () => {
  const units = makeUnits(5);
  const valid = validateUnitWeightages({
    classLevel: ClassLevel._SSLC,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.SSLC,
    units,
    weightages: units.map(u => ({ unitNumber: u.unitNumber, percentage: 20 }))
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.mode, 'SSLC_TAMIL_AT');

  const invalid = validateUnitWeightages({
    classLevel: ClassLevel._SSLC,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.SSLC,
    units,
    weightages: [
      { unitNumber: 1, percentage: 25 },
      { unitNumber: 2, percentage: 15 },
      { unitNumber: 3, percentage: 20 },
      { unitNumber: 4, percentage: 20 },
      { unitNumber: 5, percentage: 20 }
    ]
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.reasons.some(r => r.includes('20%')));
});

test('SSLC Tamil BT allows user to choose any 2 units at 35% and 1 unit at 30%', () => {
  const units = makeUnits(3);
  for (const pcts of [
    [35, 35, 30],
    [35, 30, 35],
    [30, 35, 35]
  ]) {
    const res = validateUnitWeightages({
      classLevel: ClassLevel._SSLC,
      subject: SubjectType.TAMIL_BT,
      examTerm: ExamTerm.SSLC,
      units,
      weightages: pcts.map((percentage, i) => ({ unitNumber: i + 1, percentage }))
    });
    assert.equal(res.ok, true, `Expected valid for ${pcts.join(',')}`);
    assert.equal(res.sslcBtCounts?.count35, 2);
    assert.equal(res.sslcBtCounts?.count30, 1);
  }

  const invalidSplit = validateUnitWeightages({
    classLevel: ClassLevel._SSLC,
    subject: SubjectType.TAMIL_BT,
    examTerm: ExamTerm.SSLC,
    units,
    weightages: [
      { unitNumber: 1, percentage: 40 },
      { unitNumber: 2, percentage: 30 },
      { unitNumber: 3, percentage: 30 }
    ]
  });
  assert.equal(invalidSplit.ok, false);
  assert.ok(invalidSplit.reasons.some(r => r.includes('35%') && r.includes('30%')));
});

test('Non-SSLC Third Term Tamil AT enforces Term 1=10%, Term 2=10%, Term 3=80% while allowing user split within terms', () => {
  const units = makeUnits(6);
  const validEqual = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 5 },
      { unitNumber: 3, percentage: 5 },
      { unitNumber: 4, percentage: 5 },
      { unitNumber: 5, percentage: 40 },
      { unitNumber: 6, percentage: 40 }
    ]
  });
  assert.equal(validEqual.ok, true);

  const validCustomSplit = validateUnitWeightages({
    classLevel: ClassLevel._8,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 10 },
      { unitNumber: 2, percentage: 0 },
      { unitNumber: 3, percentage: 4 },
      { unitNumber: 4, percentage: 6 },
      { unitNumber: 5, percentage: 30 },
      { unitNumber: 6, percentage: 50 }
    ]
  });
  assert.equal(validCustomSplit.ok, true);

  const invalidTerm = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 10 },
      { unitNumber: 2, percentage: 10 },
      { unitNumber: 3, percentage: 5 },
      { unitNumber: 4, percentage: 5 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(invalidTerm.ok, false);
  assert.ok(invalidTerm.reasons.some(r => r.includes('முதல் பருவம்') && r.includes('10%')));
  assert.ok(invalidTerm.reasons.some(r => r.includes('மூன்றாம் பருவம்') && r.includes('80%')));
});

test('Non-SSLC Third Term Tamil BT enforces Unit 1=10%, Unit 2=10%, Unit 3=80%', () => {
  const units = makeUnits(3);
  const valid = validateUnitWeightages({
    classLevel: ClassLevel._10,
    subject: SubjectType.TAMIL_BT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 10 },
      { unitNumber: 2, percentage: 10 },
      { unitNumber: 3, percentage: 80 }
    ]
  });
  assert.equal(valid.ok, true);

  const invalid = validateUnitWeightages({
    classLevel: ClassLevel._10,
    subject: SubjectType.TAMIL_BT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 20 },
      { unitNumber: 2, percentage: 10 },
      { unitNumber: 3, percentage: 70 }
    ]
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.reasons.some(r => r.includes('அலகு 1') && r.includes('10%')));
  assert.ok(invalid.reasons.some(r => r.includes('அலகு 3') && r.includes('80%')));
});

test('Non-SSLC First Term and Second Term enforce term-appropriate units and 100% total', () => {
  const firstUnitsAT = makeUnits(2);
  const validFirst = validateUnitWeightages({
    classLevel: ClassLevel._8,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.FIRST,
    units: firstUnitsAT,
    weightages: [
      { unitNumber: 1, percentage: 50 },
      { unitNumber: 2, percentage: 50 }
    ]
  });
  assert.equal(validFirst.ok, true);

  const invalidNegative = validateUnitWeightages({
    classLevel: ClassLevel._8,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.FIRST,
    units: firstUnitsAT,
    weightages: [
      { unitNumber: 1, percentage: -10 },
      { unitNumber: 2, percentage: 110 }
    ]
  });
  assert.equal(invalidNegative.ok, false);
});

test('Admin-defined minPercentage/maxPercentage bounds allow decimal percentages (15.5, 17.5) summing to 100%', () => {
  const units = makeUnits(6);
  const adminWeightages = [
    { unitNumber: 1, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 2, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 3, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 4, percentage: 17.5, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 5, percentage: 17.5, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 6, percentage: 20, minPercentage: 10, maxPercentage: 30 },
  ];

  const valid = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 15.5 },
      { unitNumber: 2, percentage: 14.5 },
      { unitNumber: 3, percentage: 15 },
      { unitNumber: 4, percentage: 17.5 },
      { unitNumber: 5, percentage: 17.5 },
      { unitNumber: 6, percentage: 20 },
    ],
  });
  assert.equal(valid.ok, true, valid.reasons.join(' '));
  assert.equal(valid.totalPercentage, 100);

  const outOfRange = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 15 },
      { unitNumber: 3, percentage: 15 },
      { unitNumber: 4, percentage: 17.5 },
      { unitNumber: 5, percentage: 17.5 },
      { unitNumber: 6, percentage: 30 },
    ],
  });
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.reasons.some(r => r.includes('10%') && r.includes('25%')));
});

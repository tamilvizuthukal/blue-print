import test from 'node:test';
import assert from 'node:assert/strict';
import { ClassLevel, ExamTerm, SubjectType } from '../types';
import { validateUnitWeightages } from '../utils/weightageValidation';

const makeUnits = (count: number) =>
  Array.from({ length: count }, (_, idx) => ({
    unitNumber: idx + 1,
    name: `Unit ${idx + 1}`
  }));

test('Admin fixed weightages (no min/max range) require exact match with Admin percentages', () => {
  const units = makeUnits(6);
  const adminWeightages = [
    { unitNumber: 1, percentage: 5 },
    { unitNumber: 2, percentage: 5 },
    { unitNumber: 3, percentage: 10 },
    { unitNumber: 4, percentage: 10 },
    { unitNumber: 5, percentage: 35 },
    { unitNumber: 6, percentage: 35 }
  ];

  const valid = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 5 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(valid.ok, true, valid.reasons.join(' '));
  assert.equal(valid.mode, 'ADMIN_CONFIGURED');

  const invalidChanged = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 10 },
      { unitNumber: 2, percentage: 0 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(invalidChanged.ok, false);
  assert.ok(invalidChanged.reasons.some(r => r.includes('கட்டாயம் 5%')));
});

test('Admin weightages with min === max have no flexibility and require exact match', () => {
  const units = makeUnits(5);
  const adminWeightages = units.map(u => ({
    unitNumber: u.unitNumber,
    percentage: 20,
    minPercentage: 20,
    maxPercentage: 20
  }));

  const valid = validateUnitWeightages({
    classLevel: ClassLevel._SSLC,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.SSLC,
    units,
    adminWeightages,
    weightages: units.map(u => ({ unitNumber: u.unitNumber, percentage: 20 }))
  });
  assert.equal(valid.ok, true);

  const invalid = validateUnitWeightages({
    classLevel: ClassLevel._SSLC,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.SSLC,
    units,
    adminWeightages,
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

test('Admin ranges (0-10, 0-20, 0-35) allow teacher flexibility within bounds summing to 100%', () => {
  const units = makeUnits(6);
  const adminWeightages = [
    { unitNumber: 1, percentage: 5, minPercentage: 0, maxPercentage: 10 },
    { unitNumber: 2, percentage: 5, minPercentage: 0, maxPercentage: 10 },
    { unitNumber: 3, percentage: 10, minPercentage: 0, maxPercentage: 20 },
    { unitNumber: 4, percentage: 10, minPercentage: 0, maxPercentage: 20 },
    { unitNumber: 5, percentage: 35, minPercentage: 0, maxPercentage: 35 },
    { unitNumber: 6, percentage: 35, minPercentage: 0, maxPercentage: 35 }
  ];

  const validExactAdmin = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 5 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(validExactAdmin.ok, true, validExactAdmin.reasons.join(' '));

  const validFlexible = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 0 },
      { unitNumber: 2, percentage: 10 },
      { unitNumber: 3, percentage: 20 },
      { unitNumber: 4, percentage: 0 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(validFlexible.ok, true, validFlexible.reasons.join(' '));

  const outOfRange = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    adminWeightages,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 5 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 40 },
      { unitNumber: 6, percentage: 30 }
    ]
  });
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.reasons.some(r => r.includes('அலகு 5') && r.includes('35%')));
});

test('Admin-defined minPercentage/maxPercentage bounds allow decimal percentages (15.5, 17.5) summing to 100%', () => {
  const units = makeUnits(6);
  const adminWeightages = [
    { unitNumber: 1, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 2, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 3, percentage: 15, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 4, percentage: 17.5, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 5, percentage: 17.5, minPercentage: 10, maxPercentage: 25 },
    { unitNumber: 6, percentage: 20, minPercentage: 10, maxPercentage: 30 }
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
      { unitNumber: 6, percentage: 20 }
    ]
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
      { unitNumber: 6, percentage: 30 }
    ]
  });
  assert.equal(outOfRange.ok, false);
  assert.ok(outOfRange.reasons.some(r => r.includes('10%') && r.includes('25%')));
});

test('Without Admin config, no static term/SSLC rules block valid 100% split', () => {
  const units = makeUnits(6);
  const valid = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 5 },
      { unitNumber: 2, percentage: 5 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 35 },
      { unitNumber: 6, percentage: 35 }
    ]
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.mode, 'GENERAL');

  const invalidSum = validateUnitWeightages({
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    examTerm: ExamTerm.THIRD,
    units,
    weightages: [
      { unitNumber: 1, percentage: 10 },
      { unitNumber: 2, percentage: 10 },
      { unitNumber: 3, percentage: 10 },
      { unitNumber: 4, percentage: 10 },
      { unitNumber: 5, percentage: 20 },
      { unitNumber: 6, percentage: 20 }
    ]
  });
  assert.equal(invalidSum.ok, false);
  assert.ok(invalidSum.reasons.some(r => r.includes('100%')));
});

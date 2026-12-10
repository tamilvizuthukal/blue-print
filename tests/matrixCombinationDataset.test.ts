import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Blueprint,
  BlueprintItem,
  ClassLevel,
  CognitiveProcess,
  Curriculum,
  DB,
  ExamTerm,
  ItemFormat,
  KnowledgeLevel,
  QuestionPaperType,
  QuestionType,
  SubjectType,
} from '../types';
import { generateBlueprintTemplate, isBlueprintExamActive } from '../services/db';
import { validateBlueprint } from '../components/BlueprintMatrix';
import {
  allocateWithRoundedFallback,
  computeRoundedUnitTargets,
  resetAllocationHistory,
} from '../utils/exactWeightageAllocator';
import { detectSubUnitOverConcentration, MATRIX_STRATEGY_DATASET } from '../utils/matrixAdvisorDataset';
import { validateUnitWeightages } from '../utils/weightageValidation';

const makeCurriculum = (classLevel: ClassLevel, subject: SubjectType, unitCount: number, subUnitsPerUnit = 3): Curriculum => ({
  id: `cur-${classLevel}-${subject}-${unitCount}`,
  name: `${classLevel} ${subject}`,
  classLevel,
  subject,
  units: Array.from({ length: unitCount }, (_, idx) => ({
    id: `u${idx + 1}`,
    unitNumber: idx + 1,
    name: `அலகு ${idx + 1}`,
    subUnits: Array.from({ length: subUnitsPerUnit }, (__, sIdx) => ({
      id: `u${idx + 1}-s${sIdx + 1}`,
      name: `துணைப்பாடம் ${idx + 1}.${sIdx + 1}`,
    })),
  })),
});

const makeDB = (paperType: QuestionPaperType): DB => ({
  users: [],
  curriculums: [],
  questionPaperTypes: [paperType],
  examConfigs: [],
  blueprints: [],
  discourses: [],
  systemSettings: {},
  sharedBlueprints: [],
});

const makeBlueprint = (
  curriculum: Curriculum,
  paperType: QuestionPaperType,
  examTerm: ExamTerm,
  weightages: { unitNumber: number; percentage: number }[],
  items: BlueprintItem[]
): Blueprint => ({
  id: `bp-${paperType.id}-${examTerm}`,
  title: 'Test Blueprint',
  classLevel: curriculum.classLevel,
  subject: curriculum.subject,
  examTerm,
  questionPaperTypeId: paperType.id,
  totalMarks: paperType.totalMarks,
  weightages,
  items,
  isConfirmed: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

// Real-world 40M paper where unit 8M can be formed as 5+3, 6+2, 3+3+2, 5+2+1, 4+4, etc.
const paper40Rich: QuestionPaperType = {
  id: 'pt-40-rich',
  name: '40M Multi-Combo',
  totalMarks: 40,
  sections: [
    { id: 's1', marks: 1, count: 6, optionCount: 0 },
    { id: 's2', marks: 2, count: 4, optionCount: 0 },
    { id: 's3', marks: 3, count: 4, optionCount: 2 },
    { id: 's4', marks: 4, count: 1, optionCount: 0 },
    { id: 's5', marks: 5, count: 2, optionCount: 1 },
  ],
};

// Real-world 40M paper with 6M section included (supports 6+2, 5+3, 3+3+2, 5+2+1)
// 1*5 + 2*6 + 3*4 + 5*1 + 6*1 = 5 + 12 + 12 + 5 + 6 = 40M
const paper40With6M: QuestionPaperType = {
  id: 'pt-40-6m',
  name: '40M With 6M',
  totalMarks: 40,
  sections: [
    { id: 's1', marks: 1, count: 5, optionCount: 0 },
    { id: 's2', marks: 2, count: 6, optionCount: 0 },
    { id: 's3', marks: 3, count: 4, optionCount: 1 },
    { id: 's5', marks: 5, count: 1, optionCount: 0 },
    { id: 's6', marks: 6, count: 1, optionCount: 1 },
  ],
};

// Real-world 50M paper (triggers fractional raw unit targets like 15% = 7.5M, 25% = 12.5M)
const paper50: QuestionPaperType = {
  id: 'pt-50',
  name: '50M Standard',
  totalMarks: 50,
  sections: [
    { id: 's1', marks: 1, count: 5, optionCount: 0 },
    { id: 's2', marks: 2, count: 5, optionCount: 0 },
    { id: 's3', marks: 3, count: 5, optionCount: 1 },
    { id: 's5', marks: 5, count: 4, optionCount: 1 },
  ],
};

test('8M combinations (5+3, 6+2, 3+3+2, 5+2+1) are all valid rounded marks with 0 errors', () => {
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6, 3);
  const weightages = [
    { unitNumber: 1, percentage: 5 },  // 2M
    { unitNumber: 2, percentage: 5 },  // 2M
    { unitNumber: 3, percentage: 5 },  // 2M
    { unitNumber: 4, percentage: 5 },  // 2M
    { unitNumber: 5, percentage: 20 }, // 8M <-- tested with 5+3, 6+2, 3+3+2, 5+2+1
    { unitNumber: 6, percentage: 60 }, // 24M
  ];
  const db = makeDB(paper40With6M);

  const eightMarkCombos: { label: string; marks: number[]; sectionIds: string[] }[] = [
    { label: '5+3', marks: [5, 3], sectionIds: ['s5', 's3'] },
    { label: '6+2', marks: [6, 2], sectionIds: ['s6', 's2'] },
    { label: '3+3+2', marks: [3, 3, 2], sectionIds: ['s3', 's3', 's2'] },
    { label: '5+2+1', marks: [5, 2, 1], sectionIds: ['s5', 's2', 's1'] },
  ];

  for (const combo of eightMarkCombos) {
    // Build a complete 40M blueprint where Unit 5 uses the exact 8M combo under test
    const u5Items: BlueprintItem[] = combo.marks.map((m, idx) => ({
      id: `u5-q${idx}`,
      unitId: 'u5',
      subUnitId: `u5-s${(idx % 3) + 1}`,
      sectionId: combo.sectionIds[idx],
      marksPerQuestion: m,
      totalMarks: m,
      questionCount: 1,
      knowledgeLevel: idx === 0 ? KnowledgeLevel.PROFOUND : KnowledgeLevel.AVERAGE,
      cognitiveProcess: CognitiveProcess.CP1,
      itemFormat: m === 1 ? ItemFormat.SR1 : ItemFormat.CRS2,
      hasInternalChoice: false,
    }));

    // Remaining marks: 40M total = s1(5), s2(6), s3(4), s5(1), s6(1)
    const usedCounts: Record<string, number> = { s1: 0, s2: 0, s3: 0, s5: 0, s6: 0 };
    combo.sectionIds.forEach(sid => { usedCounts[sid] += 1; });

    const remainingTokens: { mark: number; sectionId: string }[] = [];
    paper40With6M.sections.forEach(s => {
      const rem = s.count - (usedCounts[s.id] || 0);
      for (let i = 0; i < rem; i++) remainingTokens.push({ mark: s.marks, sectionId: s.id });
    });

    resetAllocationHistory();
    const restAlloc = allocateWithRoundedFallback(
      remainingTokens,
      [
        { id: 'u1', rawTarget: 2, roundedTarget: 2, minAllowed: 2, maxAllowed: 2, isExactInteger: true },
        { id: 'u2', rawTarget: 2, roundedTarget: 2, minAllowed: 2, maxAllowed: 2, isExactInteger: true },
        { id: 'u3', rawTarget: 2, roundedTarget: 2, minAllowed: 2, maxAllowed: 2, isExactInteger: true },
        { id: 'u4', rawTarget: 2, roundedTarget: 2, minAllowed: 2, maxAllowed: 2, isExactInteger: true },
        { id: 'u6', rawTarget: 24, roundedTarget: 24, minAllowed: 24, maxAllowed: 24, isExactInteger: true },
      ],
      `combo-${combo.label}`
    );
    assert.ok(restAlloc, `Remaining allocation should succeed for 8M combo ${combo.label}`);

    const otherItems: BlueprintItem[] = restAlloc.flatMap((alloc, aIdx) =>
      alloc.tokens.map((t, tIdx) => ({
        id: `rest-${aIdx}-${tIdx}`,
        unitId: alloc.unitId,
        subUnitId: `${alloc.unitId}-s${(tIdx % 3) + 1}`,
        sectionId: t.sectionId,
        marksPerQuestion: t.mark,
        totalMarks: t.mark,
        questionCount: 1,
        knowledgeLevel: KnowledgeLevel.AVERAGE,
        cognitiveProcess: CognitiveProcess.CP2,
        itemFormat: t.mark === 1 ? ItemFormat.CRS1 : ItemFormat.CRS2,
        hasInternalChoice: false,
      }))
    );

    const allItems = [...u5Items, ...otherItems];
    // Assign exact KL (12 Basic, 20 Average, 8 Profound) via backtracking
    const assignKlExact = (idx: number, b: number, a: number, p: number): boolean => {
      if (idx === allItems.length) return b === 0 && a === 0 && p === 0;
      const m = allItems[idx].totalMarks;
      if (p >= m) { allItems[idx].knowledgeLevel = KnowledgeLevel.PROFOUND; if (assignKlExact(idx + 1, b, a, p - m)) return true; }
      if (b >= m) { allItems[idx].knowledgeLevel = KnowledgeLevel.BASIC; if (assignKlExact(idx + 1, b - m, a, p)) return true; }
      if (a >= m) { allItems[idx].knowledgeLevel = KnowledgeLevel.AVERAGE; if (assignKlExact(idx + 1, b, a - m, p)) return true; }
      return false;
    };
    assert.ok(assignKlExact(0, 12, 20, 8), `KL exact partition should succeed for ${combo.label}`);
    // Fix exact SR1 = 4M (10% of 40M)
    let srLeft = 4;
    for (const it of allItems) {
      if (it.marksPerQuestion === 1 && srLeft >= 1) {
        it.itemFormat = ItemFormat.SR1;
        srLeft -= 1;
      } else if (it.marksPerQuestion === 1) {
        it.itemFormat = ItemFormat.CRS1;
      }
    }

    const bp = makeBlueprint(curriculum, paper40With6M, ExamTerm.THIRD, weightages, allItems);
    const result = validateBlueprint(bp, paper40With6M, curriculum, db);
    const errors = result.errors.filter(e => e.type === 'error');
    assert.equal(errors.length, 0, `8M combo ${combo.label} should have 0 errors, got: ${errors.map(e => e.message).join('; ')}`);
  }
});

test('Reset generates diverse combinations and 0 validation errors across 25 resets (including >10% 1M and multi-section OR)', () => {
  resetAllocationHistory();
  const db = makeDB(paper40Rich);
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6, 3);
  const weightages = [
    { unitNumber: 1, percentage: 5 },  // 2M (Term 1 = 10%)
    { unitNumber: 2, percentage: 5 },  // 2M
    { unitNumber: 3, percentage: 5 },  // 2M (Term 2 = 10%)
    { unitNumber: 4, percentage: 5 },  // 2M
    { unitNumber: 5, percentage: 40 }, // 16M (Term 3 = 80%)
    { unitNumber: 6, percentage: 40 }, // 16M
  ];

  // With 3 ORs across 6 units where Units 5 & 6 can hold >=3M, use a 40M paper with 2 ORs (3M:1, 5M:1)
  // and also test SSLC 80M with 4 ORs across 5 units.
  const paper40TwoOR: QuestionPaperType = {
    ...paper40Rich,
    id: 'pt-40-2or',
    sections: paper40Rich.sections.map(s => (s.id === 's3' ? { ...s, optionCount: 1 } : s)),
  };
  const db2 = makeDB(paper40TwoOR);

  const signatures = new Set<string>();
  for (let i = 0; i < 25; i++) {
    const items = generateBlueprintTemplate(db2, curriculum, ExamTerm.THIRD, paper40TwoOR.id, weightages);
    const bp = makeBlueprint(curriculum, paper40TwoOR, ExamTerm.THIRD, weightages, items);
    const validation = validateBlueprint(bp, paper40TwoOR, curriculum, db2);
    const errors = validation.errors.filter(e => e.type === 'error');
    assert.equal(errors.length, 0, `Reset #${i} produced errors: ${errors.map(e => `${e.code}: ${e.message}`).join(' | ')}`);
    const balanceWarnings = validation.errors.filter(e => e.code?.startsWith('SUBUNIT_BALANCE_'));
    assert.equal(balanceWarnings.length, 0, `Reset #${i} produced avoidable sub-unit balance advisories: ${balanceWarnings.map(e => e.message).join(' | ')}`);

    const sig = items.map(it => `${it.unitId}:${it.marksPerQuestion}:${it.knowledgeLevel}:${it.hasInternalChoice ? 'OR' : 'N'}`).join('|');
    signatures.add(sig);
  }
  assert.ok(signatures.size >= 12, `Expected >= 12 distinct combinations across 25 resets, got ${signatures.size}`);
});

test('OR questions in the same unit (even same sub-unit or 2 ORs in 1 unit for AT) are valid with 0 errors', () => {
  resetAllocationHistory();
  const db = makeDB(paper40Rich);
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6, 3);
  const weightages = [
    { unitNumber: 1, percentage: 5 },
    { unitNumber: 2, percentage: 5 },
    { unitNumber: 3, percentage: 5 },
    { unitNumber: 4, percentage: 5 },
    { unitNumber: 5, percentage: 40 },
    { unitNumber: 6, percentage: 40 },
  ];

  // paper40Rich has 3 ORs (2 in 3M, 1 in 5M) while only Units 5 & 6 hold >=3M questions;
  // therefore at least one unit MUST have 2 ORs, and both Option A & B stay inside the same unit.
  for (let i = 0; i < 10; i++) {
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.THIRD, paper40Rich.id, weightages);
    // Force one OR item's Option B into the exact same sub-unit as Option A to verify it is allowed
    const orItem = items.find(it => it.hasInternalChoice);
    if (orItem) orItem.subUnitIdB = orItem.subUnitId;
    const bp = makeBlueprint(curriculum, paper40Rich, ExamTerm.THIRD, weightages, items);
    const validation = validateBlueprint(bp, paper40Rich, curriculum, db);
    const errors = validation.errors.filter(e => e.type === 'error');
    const orWarnings = validation.errors.filter(e => e.type === 'warning' && /OR/.test(e.code));
    assert.equal(errors.length, 0, `Same-unit ORs should have 0 errors, got: ${errors.map(e => e.message).join(' | ')}`);
    assert.equal(orWarnings.length, 0, `Same-unit ORs should have 0 OR warnings, got: ${orWarnings.map(e => e.message).join(' | ')}`);
  }
});

test('Mark rounding handles fractional unit targets (50M with 35%=17.5M, 65%=32.5M) on Reset and Validation', () => {
  resetAllocationHistory();
  const db = makeDB(paper50);
  const curriculum = makeCurriculum(ClassLevel._8, SubjectType.TAMIL_AT, 2, 3);
  const weightages = [
    { unitNumber: 1, percentage: 35 }, // 17.5M -> 17M or 18M
    { unitNumber: 2, percentage: 65 }, // 32.5M -> 32M or 33M
  ];

  const rounded = computeRoundedUnitTargets(50, [
    { id: 'u1', fraction: 0.35 },
    { id: 'u2', fraction: 0.65 },
  ]);
  assert.equal(rounded.reduce((s, u) => s + u.roundedTarget, 0), 50);
  assert.ok(rounded.every(u => Number.isInteger(u.roundedTarget)));

  for (let i = 0; i < 10; i++) {
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.FIRST, paper50.id, weightages);
    const bp = makeBlueprint(curriculum, paper50, ExamTerm.FIRST, weightages, items);
    const validation = validateBlueprint(bp, paper50, curriculum, db);
    const errors = validation.errors.filter(e => e.type === 'error');
    assert.equal(errors.length, 0, `50M fractional reset #${i} produced errors: ${errors.map(e => e.message).join(' | ')}`);
  }
});

test('Sub-unit concentration detector does not false-positive when unit has fewer questions than sub-units (e.g. 5+3 across 3 sub-units)', () => {
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 2, 3);
  const items: BlueprintItem[] = [
    {
      id: 'q1', unitId: 'u1', subUnitId: 'u1-s1', sectionId: 's5',
      marksPerQuestion: 5, totalMarks: 5, questionCount: 1,
      knowledgeLevel: KnowledgeLevel.PROFOUND, cognitiveProcess: CognitiveProcess.CP1,
      itemFormat: ItemFormat.CRL, hasInternalChoice: false,
    },
    {
      id: 'q2', unitId: 'u1', subUnitId: 'u1-s2', sectionId: 's3',
      marksPerQuestion: 3, totalMarks: 3, questionCount: 1,
      knowledgeLevel: KnowledgeLevel.AVERAGE, cognitiveProcess: CognitiveProcess.CP2,
      itemFormat: ItemFormat.CRS2, hasInternalChoice: false,
    },
  ];
  const alerts = detectSubUnitOverConcentration(curriculum, items, 40);
  assert.equal(alerts.length, 0, '2 questions (5+3) across 3 sub-units must not trigger a concentration alert');
});

test('Error dataset provides clear Tamil whyItHappens, howToFix, and strategy for every core error code', () => {
  const requiredCodes = [
    'SECTION_MARK_MISMATCH',
    'SECTION_CAPACITY_EXCEEDED',
    'SECTION_COUNT_SHORTAGE',
    'OR_MISSING',
    'OR_EXCESS',
    'UNIT_OVERWEIGHT',
    'UNIT_UNDERWEIGHT',
    'UNIT_BALANCE',
    'UNIT_COMBO',
    'TOTAL_MISMATCH',
    'AT_OR_UNIT_EXCESS',
    'BT_OR_SUBUNIT_EXCESS',
    'OR_CROSS_UNIT',
    'OPTION_KL_MISMATCH',
    'KL_DEVIATION',
    'KL_MISSING',
    'SR_FORMAT_WEIGHTAGE_10',
  ];
  for (const code of requiredCodes) {
    const entry = MATRIX_STRATEGY_DATASET[code];
    assert.ok(entry, `Missing MATRIX_STRATEGY_DATASET entry for ${code}`);
    assert.ok(entry.whyItHappens.trim().length > 10, `${code}: whyItHappens must be descriptive`);
    assert.ok(entry.howToFix.trim().length > 10, `${code}: howToFix must be actionable`);
    assert.ok(entry.strategy.trim().length > 10, `${code}: strategy must be helpful`);
  }
});

test('Class 8 & 9 Tamil AT (6 units, 40M) Type 1, Type 2, and Type 3 pass validation and 15 resets each with 0 errors', () => {
  const type1: QuestionPaperType = {
    id: 'pt-at-t1',
    name: 'Type 1 (40M)',
    totalMarks: 40,
    sections: [
      { id: 's1', marks: 1, count: 4, optionCount: 0 },
      { id: 's2', marks: 2, count: 4, optionCount: 0 },
      { id: 's3', marks: 3, count: 4, optionCount: 1 },
      { id: 's5', marks: 5, count: 2, optionCount: 1 },
      { id: 's6', marks: 6, count: 1, optionCount: 0 },
    ],
  };
  const type2: QuestionPaperType = {
    id: 'pt-at-t2',
    name: 'Type 2 (40M)',
    totalMarks: 40,
    sections: [
      { id: 's1', marks: 1, count: 2, optionCount: 0 },
      { id: 's2', marks: 2, count: 2, optionCount: 0 },
      { id: 's3', marks: 3, count: 6, optionCount: 1 },
      { id: 's5', marks: 5, count: 2, optionCount: 1 },
      { id: 's6', marks: 6, count: 1, optionCount: 0 },
    ],
  };
  const type3: QuestionPaperType = {
    id: 'pt-at-t3',
    name: 'Type 3 (40M)',
    totalMarks: 40,
    sections: [
      { id: 's1', marks: 1, count: 4, optionCount: 0 },
      { id: 's2', marks: 2, count: 3, optionCount: 0 },
      { id: 's3', marks: 3, count: 3, optionCount: 1 },
      { id: 's5', marks: 5, count: 3, optionCount: 1 },
      { id: 's6', marks: 6, count: 1, optionCount: 0 },
    ],
  };

  const weightageSets = [
    [15, 15, 15, 15, 20, 20],
    [15, 15, 15, 17.5, 17.5, 20],
  ];

  for (const classLevel of [ClassLevel._8, ClassLevel._9]) {
    const curriculum = makeCurriculum(classLevel, SubjectType.TAMIL_AT, 6, 3);
    for (const pcts of weightageSets) {
      const weightages = pcts.map((percentage, idx) => ({ unitNumber: idx + 1, percentage }));
      const wCheck = validateUnitWeightages({
        classLevel,
        subject: SubjectType.TAMIL_AT,
        examTerm: ExamTerm.THIRD,
        units: curriculum.units,
        weightages,
      });
      assert.equal(wCheck.ok, true, `Weightage ${pcts.join(',')} should be valid: ${wCheck.reasons.join(' ')}`);

      for (const pt of [type1, type2, type3]) {
        resetAllocationHistory();
        const db = makeDB(pt);
        for (let r = 0; r < 15; r++) {
          const items = generateBlueprintTemplate(db, curriculum, ExamTerm.THIRD, pt.id, weightages);
          const bp = makeBlueprint(curriculum, pt, ExamTerm.THIRD, weightages, items);
          const validation = validateBlueprint(bp, pt, curriculum, db);
          const errors = validation.errors.filter(e => e.type === 'error');
          assert.equal(
            errors.length,
            0,
            `Class ${classLevel} ${pt.name} [${pcts.join(',')}] reset #${r} errors: ${errors.map(e => `${e.code}:${e.message}`).join(' | ')}`
          );
        }
      }
    }
  }
});

test('User weightages between 0% and 25% per unit (e.g. [10, 15, 15, 20, 20, 20] and [0, 20, 20, 20, 20, 20]) validate, reset, and compute exact KL 12/20/8', () => {
  const pt3: QuestionPaperType = {
    id: 'pt-0-25',
    name: 'Type 3 (40M)',
    totalMarks: 40,
    sections: [
      { id: 's1', marks: 1, count: 4, optionCount: 0 },
      { id: 's2', marks: 2, count: 3, optionCount: 0 },
      { id: 's3', marks: 3, count: 3, optionCount: 1 },
      { id: 's5', marks: 5, count: 3, optionCount: 1 },
      { id: 's6', marks: 6, count: 1, optionCount: 1 },
    ],
  };
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6, 3);
  const db = makeDB(pt3);

  for (const pcts of [
    [10, 15, 15, 20, 20, 20],
    [0, 20, 20, 20, 20, 20],
  ]) {
    resetAllocationHistory();
    const weightages = pcts.map((percentage, idx) => ({ unitNumber: idx + 1, percentage }));
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.THIRD, pt3.id, weightages);
    const bp = makeBlueprint(curriculum, pt3, ExamTerm.THIRD, weightages, items);
    const validation = validateBlueprint(bp, pt3, curriculum, db);
    const errors = validation.errors.filter(e => e.type === 'error');
    assert.equal(errors.length, 0, `[${pcts.join(',')}] errors: ${errors.map(e => e.message).join(' | ')}`);
    assert.deepEqual(validation.klSummary[KnowledgeLevel.BASIC], { marks: 12, target: 12 });
    assert.deepEqual(validation.klSummary[KnowledgeLevel.AVERAGE], { marks: 20, target: 20 });
    assert.deepEqual(validation.klSummary[KnowledgeLevel.PROFOUND], { marks: 8, target: 8 });
    pcts.forEach((pct, idx) => {
      const ut = validation.analytics.unitTargets.find(u => u.unitId === `u${idx + 1}`);
      assert.equal(ut?.pct, pct);
    });
  }
});

test('isBlueprintExamActive filters out hidden academic years and shows only active managed exams', () => {
  const bp2025 = { examTerm: ExamTerm.FIRST, academicYear: '2025-26', isHidden: false };
  const bp2026 = { examTerm: ExamTerm.FIRST, academicYear: '2026-27', isHidden: false };

  // Backward-compatible when no managed exams exist yet
  assert.equal(isBlueprintExamActive(bp2025, []), true);
  assert.equal(isBlueprintExamActive(bp2026, []), true);

  const managed = [
    { id: 'e1', name: 'First Term 2025-26', academicYear: '2025-26', examTerm: ExamTerm.FIRST, isActive: false },
    { id: 'e2', name: 'First Term 2026-27', academicYear: '2026-27', examTerm: ExamTerm.FIRST, isActive: true },
  ];

  assert.equal(isBlueprintExamActive(bp2025, managed), false);
  assert.equal(isBlueprintExamActive(bp2026, managed), true);

  // Re-activating 2025-26 makes it visible again
  managed[0].isActive = true;
  assert.equal(isBlueprintExamActive(bp2025, managed), true);
});

test('0%-weightage unit with placed marks emits UNIT_BALANCE_ and respects classLevel in examConfigs', () => {
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6, 3);
  const weightages = [0, 20, 20, 20, 20, 20].map((percentage, idx) => ({ unitNumber: idx + 1, percentage }));
  const db = makeDB(paper40With6M);
  const items = generateBlueprintTemplate(db, curriculum, ExamTerm.THIRD, paper40With6M.id, weightages);
  // Move a question from unit 2 into the 0%-weightage unit 1
  const movedItems = items.map((item, idx) => (idx === items.findIndex(i => i.unitId === 'u2') ? { ...item, unitId: 'u1', subUnitId: 'u1-s1' } : item));
  const bp = makeBlueprint(curriculum, paper40With6M, ExamTerm.THIRD, weightages, movedItems);
  const validation = validateBlueprint(bp, paper40With6M, curriculum, db);
  assert.ok(
    validation.errors.some(e => e.code === 'UNIT_BALANCE_u1' && e.type === 'error'),
    'Expected UNIT_BALANCE_u1 strict error when marks are placed in a 0% unit'
  );

  // ClassLevel isolation: a 0% weightage in Class 6 must not silence UNIT_WEIGHTAGE_MISSING for Class 9
  const dbWithOtherClassConfig: DB = {
    ...makeDB(paper40With6M),
    examConfigs: [
      {
        id: 'cfg-class6',
        classLevel: ClassLevel._6,
        subject: SubjectType.TAMIL_AT,
        term: ExamTerm.THIRD,
        weightages: [0, 20, 20, 20, 20, 20].map((percentage, idx) => ({ unitNumber: idx + 1, percentage })),
      },
      {
        id: 'cfg-class9',
        classLevel: ClassLevel._9,
        subject: SubjectType.TAMIL_AT,
        term: ExamTerm.THIRD,
        // Unit 1 omitted from Class 9 config
        weightages: [20, 20, 20, 20, 20].map((percentage, idx) => ({ unitNumber: idx + 2, percentage })),
      },
    ],
  };
  const bpNoCustom = makeBlueprint(curriculum, paper40With6M, ExamTerm.THIRD, [], items);
  const class9Validation = validateBlueprint(bpNoCustom, paper40With6M, curriculum, dbWithOtherClassConfig);
  assert.ok(
    class9Validation.errors.some(e => e.code === 'UNIT_WEIGHTAGE_MISSING_u1'),
    'Expected UNIT_WEIGHTAGE_MISSING_u1 when only Class 6 has 0% weightage for unit 1'
  );
});

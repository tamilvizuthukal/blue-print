import test from 'node:test';
import assert from 'node:assert/strict';
import { ClassLevel, CognitiveProcess, Curriculum, DB, ExamTerm, KnowledgeLevel, QuestionPaperType, SubjectType } from '../types';
import { generateBlueprintTemplate } from '../services/db';
import { resetAllocationHistory } from '../utils/exactWeightageAllocator';

const makeCurriculum = (classLevel: ClassLevel, subject: SubjectType, unitCount: number): Curriculum => ({
  id: `cur-${classLevel}-${subject}`,
  name: `${classLevel} ${subject}`,
  classLevel,
  subject,
  units: Array.from({ length: unitCount }, (_, idx) => ({
    id: `u${idx + 1}`,
    unitNumber: idx + 1,
    name: `Unit ${idx + 1}`,
    subUnits: [
      { id: `u${idx + 1}-s1`, name: `Sub ${idx + 1}.1` },
      { id: `u${idx + 1}-s2`, name: `Sub ${idx + 1}.2` },
      { id: `u${idx + 1}-s3`, name: `Sub ${idx + 1}.3` },
    ],
  })),
});

const paper40: QuestionPaperType = {
  id: 'pt-40',
  name: 'Type 1 (40M)',
  totalMarks: 40,
  sections: [
    { id: 's1', marks: 1, count: 4, optionCount: 0 },
    { id: 's2', marks: 2, count: 5, optionCount: 0 },
    { id: 's3', marks: 3, count: 4, optionCount: 1 },
    { id: 's4', marks: 4, count: 1, optionCount: 0 },
    { id: 's5', marks: 5, count: 2, optionCount: 1 },
  ],
};

const paper80: QuestionPaperType = {
  id: 'pt-80',
  name: 'SSLC (80M)',
  totalMarks: 80,
  sections: [
    { id: 's1', marks: 1, count: 8, optionCount: 0 },
    { id: 's2', marks: 2, count: 8, optionCount: 0 },
    { id: 's3', marks: 3, count: 6, optionCount: 2 },
    { id: 's4', marks: 4, count: 5, optionCount: 1 },
    { id: 's5', marks: 6, count: 3, optionCount: 1 },
  ],
};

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

test('40M Non-SSLC Third Term Tamil AT generates exact 12/20/8 KL and diverse combinations across 30 resets', () => {
  resetAllocationHistory();
  const db = makeDB(paper40);
  const curriculum = makeCurriculum(ClassLevel._9, SubjectType.TAMIL_AT, 6);
  const weightages = [
    { unitNumber: 1, percentage: 5 },
    { unitNumber: 2, percentage: 5 },
    { unitNumber: 3, percentage: 5 },
    { unitNumber: 4, percentage: 5 },
    { unitNumber: 5, percentage: 40 },
    { unitNumber: 6, percentage: 40 },
  ];

  const signatures = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.THIRD, paper40.id, weightages);
    const klTotals = {
      [KnowledgeLevel.BASIC]: 0,
      [KnowledgeLevel.AVERAGE]: 0,
      [KnowledgeLevel.PROFOUND]: 0,
    };
    items.forEach(item => {
      klTotals[item.knowledgeLevel] += item.totalMarks;
      assert.notEqual(item.cognitiveProcess, CognitiveProcess.CP3);
    });

    assert.equal(klTotals[KnowledgeLevel.BASIC], 12, `Run ${i}: BASIC must be exactly 12`);
    assert.equal(klTotals[KnowledgeLevel.AVERAGE], 20, `Run ${i}: AVERAGE must be exactly 20`);
    assert.equal(klTotals[KnowledgeLevel.PROFOUND], 8, `Run ${i}: PROFOUND must be exactly 8`);

    const sig = items.map(it => `${it.unitId}:${it.subUnitId}:${it.marksPerQuestion}:${it.knowledgeLevel}:${it.hasInternalChoice ? 'OR' : 'N'}`).join('|');
    signatures.add(sig);
  }

  assert.ok(signatures.size >= 10, `Expected diverse combinations on reset, got ${signatures.size}`);
});

test('80M SSLC Tamil AT (20% each) generates exact 24/40/16 KL across 20 resets', () => {
  resetAllocationHistory();
  const db = makeDB(paper80);
  const curriculum = makeCurriculum(ClassLevel._SSLC, SubjectType.TAMIL_AT, 5);
  const weightages = [1, 2, 3, 4, 5].map(unitNumber => ({ unitNumber, percentage: 20 }));

  const signatures = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.SSLC, paper80.id, weightages);
    const klTotals = {
      [KnowledgeLevel.BASIC]: 0,
      [KnowledgeLevel.AVERAGE]: 0,
      [KnowledgeLevel.PROFOUND]: 0,
    };
    items.forEach(item => { klTotals[item.knowledgeLevel] += item.totalMarks; });

    assert.equal(klTotals[KnowledgeLevel.BASIC], 24, `Run ${i}: BASIC must be 24`);
    assert.equal(klTotals[KnowledgeLevel.AVERAGE], 40, `Run ${i}: AVERAGE must be 40`);
    assert.equal(klTotals[KnowledgeLevel.PROFOUND], 16, `Run ${i}: PROFOUND must be 16`);

    for (const u of curriculum.units) {
      const uMarks = items.filter(it => it.unitId === u.id).reduce((s, it) => s + it.totalMarks, 0);
      assert.equal(uMarks, 16, `Unit ${u.unitNumber} must be 16M`);
    }

    signatures.add(items.map(it => `${it.unitId}:${it.marksPerQuestion}:${it.knowledgeLevel}`).join('|'));
  }

  assert.ok(signatures.size >= 5, `Expected diverse SSLC combinations, got ${signatures.size}`);
});

test('80M SSLC Tamil BT (35/35/30) generates exact 24/40/16 KL and exact 28/28/24 unit marks', () => {
  resetAllocationHistory();
  const db = makeDB(paper80);
  const curriculum = makeCurriculum(ClassLevel._SSLC, SubjectType.TAMIL_BT, 3);
  const weightages = [
    { unitNumber: 1, percentage: 35 },
    { unitNumber: 2, percentage: 30 },
    { unitNumber: 3, percentage: 35 },
  ];

  for (let i = 0; i < 15; i++) {
    const items = generateBlueprintTemplate(db, curriculum, ExamTerm.SSLC, paper80.id, weightages);
    const klTotals = {
      [KnowledgeLevel.BASIC]: 0,
      [KnowledgeLevel.AVERAGE]: 0,
      [KnowledgeLevel.PROFOUND]: 0,
    };
    items.forEach(item => { klTotals[item.knowledgeLevel] += item.totalMarks; });

    assert.equal(klTotals[KnowledgeLevel.BASIC], 24);
    assert.equal(klTotals[KnowledgeLevel.AVERAGE], 40);
    assert.equal(klTotals[KnowledgeLevel.PROFOUND], 16);

    assert.equal(items.filter(it => it.unitId === 'u1').reduce((s, it) => s + it.totalMarks, 0), 28);
    assert.equal(items.filter(it => it.unitId === 'u2').reduce((s, it) => s + it.totalMarks, 0), 24);
    assert.equal(items.filter(it => it.unitId === 'u3').reduce((s, it) => s + it.totalMarks, 0), 28);
  }
});

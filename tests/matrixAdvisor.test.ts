import test from 'node:test';
import assert from 'node:assert/strict';
import { BlueprintItem, CognitiveProcess, Curriculum, ItemFormat, KnowledgeLevel, QuestionPatternSection, ClassLevel, SubjectType } from '../types';
import { detectSubUnitOverConcentration, MATRIX_STRATEGY_DATASET, validateMatrixDrop } from '../utils/matrixAdvisorDataset';

const sections: QuestionPatternSection[] = [
  { id: 's1', marks: 1, count: 2, optionCount: 0 },
  { id: 's3', marks: 3, count: 1, optionCount: 0 },
];

const makeItem = (id: string, unitId: string, subUnitId: string, sectionId: string, marks: number, hasInternalChoice = false): BlueprintItem => ({
  id,
  unitId,
  subUnitId,
  sectionId,
  marksPerQuestion: marks,
  totalMarks: marks,
  questionCount: 1,
  knowledgeLevel: KnowledgeLevel.BASIC,
  cognitiveProcess: CognitiveProcess.CP1,
  itemFormat: ItemFormat.SR1,
  hasInternalChoice,
});

test('validateMatrixDrop blocks cross-section drop and reports full target section capacity', () => {
  const item1M = makeItem('q1', 'u1', 'u1-s1', 's1', 1);
  const item3M = makeItem('q2', 'u1', 'u1-s1', 's3', 3);
  const res = validateMatrixDrop({
    item: item1M,
    isOptionB: false,
    targetUnitId: 'u2',
    targetSectionId: 's3',
    sections,
    allItems: [item1M, item3M],
  });

  assert.equal(res.allowed, false);
  assert.ok(res.title?.includes('3 மதிப்பெண் பிரிவு'));
  assert.ok(res.message?.includes('அதிகபட்ச மதிப்பெண்'));
});

test('validateMatrixDrop allows same-section drop across units', () => {
  const item1M = makeItem('q1', 'u1', 'u1-s1', 's1', 1);
  const res = validateMatrixDrop({
    item: item1M,
    isOptionB: false,
    targetUnitId: 'u2',
    targetSectionId: 's1',
    sections,
    allItems: [item1M],
  });

  assert.equal(res.allowed, true);
});

test('validateMatrixDrop blocks OR cross-unit drop', () => {
  const orItem = makeItem('q3', 'u1', 'u1-s1', 's3', 3, true);
  const res = validateMatrixDrop({
    item: orItem,
    isOptionB: true,
    targetUnitId: 'u2',
    targetSectionId: 's3',
    sections,
    allItems: [orItem],
  });

  assert.equal(res.allowed, false);
  assert.ok(res.title?.includes('யூனிட்'));
});

test('validateMatrixDrop allows Option A cross-unit drop on OR item so both options move together', () => {
  const orItem = makeItem('q3', 'u1', 'u1-s1', 's3', 3, true);
  const res = validateMatrixDrop({
    item: orItem,
    isOptionB: false,
    targetUnitId: 'u2',
    targetSectionId: 's3',
    sections,
    allItems: [orItem],
  });

  assert.equal(res.allowed, true);
});

test('detectSubUnitOverConcentration flags >=60% concentration on high-weightage units and exempts low-weightage units', () => {
  const curriculum: Curriculum = {
    id: 'c1',
    name: 'Test',
    classLevel: ClassLevel._9,
    subject: SubjectType.TAMIL_AT,
    units: [
      {
        id: 'u1',
        unitNumber: 1,
        name: 'Low Weightage Unit (10%)',
        subUnits: [
          { id: 'u1-s1', name: 'Sub 1.1' },
          { id: 'u1-s2', name: 'Sub 1.2' },
        ],
      },
      {
        id: 'u6',
        unitNumber: 6,
        name: 'High Weightage Unit (40%)',
        subUnits: [
          { id: 'u6-s1', name: 'Sub 6.1' },
          { id: 'u6-s2', name: 'Sub 6.2' },
          { id: 'u6-s3', name: 'Sub 6.3' },
        ],
      },
    ],
  };

  const alerts = detectSubUnitOverConcentration(
    curriculum,
    [
      makeItem('q1', 'u1', 'u1-s1', 's3', 3),
      makeItem('q2', 'u1', 'u1-s1', 's1', 1),
      makeItem('q3', 'u6', 'u6-s3', 's5', 5),
      makeItem('q4', 'u6', 'u6-s3', 's5', 5),
      makeItem('q5', 'u6', 'u6-s3', 's6', 6),
    ],
    40
  );

  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].unitId, 'u6');
  assert.equal(alerts[0].sharePct, 100);
  assert.ok(MATRIX_STRATEGY_DATASET.SUBUNIT_OVERCONCENTRATED.howToFix.length > 0);
});

test('detectSubUnitOverConcentration accepts unavoidable whole-mark distributions such as 6+1+1', () => {
  const curriculum: Curriculum = {
    id: 'c2',
    name: 'Test',
    classLevel: ClassLevel._10,
    subject: SubjectType.TAMIL_AT,
    units: [{
      id: 'u1',
      unitNumber: 1,
      name: 'Unit 1',
      subUnits: [
        { id: 'u1-s1', name: 'Sub 1.1' },
        { id: 'u1-s2', name: 'Sub 1.2' },
        { id: 'u1-s3', name: 'Sub 1.3' },
      ],
    }],
  };

  const balancedItems = [
    makeItem('q1', 'u1', 'u1-s1', 's5', 6),
    makeItem('q2', 'u1', 'u1-s2', 's1', 1),
    makeItem('q3', 'u1', 'u1-s3', 's1', 1),
  ];
  assert.equal(detectSubUnitOverConcentration(curriculum, balancedItems, 40).length, 0);

  const stackedItems = [
    makeItem('q1', 'u1', 'u1-s1', 's5', 6),
    makeItem('q2', 'u1', 'u1-s1', 's1', 1),
    makeItem('q3', 'u1', 'u1-s1', 's1', 1),
  ];
  const alerts = detectSubUnitOverConcentration(curriculum, stackedItems, 40);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].bestMaxMarks, 6);
  assert.deepEqual(alerts[0].suggestedDistribution.map(entry => entry.marks), [6, 1, 1]);
  assert.ok(alerts[0].politeMessage.includes('செய்ய வேண்டியது'));
});

test('detectSubUnitOverConcentration accepts 5+2+1 and rejects only the stacked variant', () => {
  const curriculum: Curriculum = {
    id: 'c3',
    name: 'Test',
    classLevel: ClassLevel._10,
    subject: SubjectType.TAMIL_AT,
    units: [{
      id: 'u1',
      unitNumber: 1,
      name: 'Unit 1',
      subUnits: [
        { id: 'u1-s1', name: 'Sub 1.1' },
        { id: 'u1-s2', name: 'Sub 1.2' },
        { id: 'u1-s3', name: 'Sub 1.3' },
      ],
    }],
  };

  const balancedItems = [
    makeItem('q1', 'u1', 'u1-s1', 's5', 5),
    makeItem('q2', 'u1', 'u1-s2', 's2', 2),
    makeItem('q3', 'u1', 'u1-s3', 's1', 1),
  ];
  assert.equal(detectSubUnitOverConcentration(curriculum, balancedItems, 40).length, 0);

  const stackedItems = balancedItems.map(item => ({ ...item, subUnitId: 'u1-s1' }));
  const alerts = detectSubUnitOverConcentration(curriculum, stackedItems, 40);
  assert.ok(alerts.length > 0);
  assert.equal(alerts[0].bestMaxMarks, 5);
  assert.deepEqual(alerts[0].suggestedDistribution.map(entry => entry.marks), [5, 2, 1]);
});

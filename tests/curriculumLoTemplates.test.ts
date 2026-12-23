import test from 'node:test';
import assert from 'node:assert/strict';
import { Discourse, SubjectType } from '../types';
import {
  LO_MARK_LEVELS,
  ONE_MARK_FORMS,
  TWO_MARK_FORMS,
  getFormsForMark,
  generateDefaultMarkBasedLosForUnit,
  mergeMarkBasedLos,
  filterMarkBasedLos,
} from '../utils/curriculumLoTemplates';

const SAMPLE_DISCOURSES: Discourse[] = [
  { id: 'd3_1', subject: SubjectType.TAMIL_AT, marks: 3, name: 'விளக்கக் கட்டுரை', description: '3M', rubrics: [] },
  { id: 'd5_1', subject: SubjectType.TAMIL_AT, marks: 5, name: 'நயம் பாராட்டல்', description: '5M', rubrics: [] },
  { id: 'd6_1', subject: SubjectType.TAMIL_AT, marks: 6, name: 'பொதுக் கட்டுரை', description: '6M', rubrics: [] },
];

test('1M and 2M have exact requested question forms and 3M/5M/6M use configured discourses', () => {
  assert.deepEqual([...LO_MARK_LEVELS], [1, 2, 3, 5, 6]);
  assert.deepEqual(getFormsForMark(1, SAMPLE_DISCOURSES), [...ONE_MARK_FORMS]);
  assert.deepEqual(getFormsForMark(2, SAMPLE_DISCOURSES), [...TWO_MARK_FORMS]);
  assert.deepEqual(getFormsForMark(3, SAMPLE_DISCOURSES), ['விளக்கக் கட்டுரை']);
  assert.deepEqual(getFormsForMark(5, SAMPLE_DISCOURSES), ['நயம் பாராட்டல்']);
  assert.deepEqual(getFormsForMark(6, SAMPLE_DISCOURSES), ['பொதுக் கட்டுரை']);
});

test('generateDefaultMarkBasedLosForUnit and filterMarkBasedLos filter by mark and form', () => {
  const los = generateDefaultMarkBasedLosForUnit('இயல் 1', SAMPLE_DISCOURSES);
  assert.equal(filterMarkBasedLos(los, 1).length, 5);
  assert.equal(filterMarkBasedLos(los, 2).length, 5);
  assert.equal(filterMarkBasedLos(los, 3).length, 1);
  assert.equal(filterMarkBasedLos(los, 5).length, 1);
  assert.equal(filterMarkBasedLos(los, 6).length, 1);

  const filtered2M = filterMarkBasedLos(los, 2, 'சரியான விடை (மல்டிசாய்ஸ்)');
  assert.equal(filtered2M.length, 1);
  assert.equal(filtered2M[0].marks, 2);

  const merged = mergeMarkBasedLos(los, generateDefaultMarkBasedLosForUnit('இயல் 1', SAMPLE_DISCOURSES));
  assert.equal(merged.length, los.length);
});

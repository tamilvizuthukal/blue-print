import { Discourse, SubjectType } from '../types';

const normalizeSubject = (value: unknown): string =>
  String(value ?? '').trim().toLowerCase().replace(/[^a-z]/g, '');

/** Return unique discourses for one blueprint subject, exact mark value, and optional item format. */
export const getDiscoursesForBlueprintItem = (
  discourses: Discourse[],
  subject: SubjectType,
  marks: number,
  itemFormat?: string,
): Discourse[] => {
  const targetSubject = normalizeSubject(subject);
  const fmt = String(itemFormat ?? '').trim().toUpperCase();
  const isOneMark = Number(marks) === 1;
  const isSr1 = fmt.includes('SR1') || fmt.includes('MCI');
  const isSr2 = fmt.includes('SR2') || fmt.includes('MI');

  const unique = new Map<string, Discourse>();
  for (const discourse of discourses) {
    if (normalizeSubject(discourse.subject) !== targetSubject || Number(discourse.marks) !== Number(marks)) continue;
    if (isOneMark && fmt) {
      const desc = String(discourse.description ?? '').toUpperCase();
      const name = String(discourse.name ?? '').trim();
      const isMcqDiscourse = name === 'சரியான விடை' || desc.includes('SR1');
      if (isSr1 && !isMcqDiscourse) continue;
      if ((isSr2 || !isSr1) && isMcqDiscourse) continue;
    }
    unique.set(discourse.id, discourse);
  }
  return [...unique.values()];
};

export const getDiscoursesForSubject = (discourses: Discourse[], subject: SubjectType): Discourse[] => {
  const targetSubject = normalizeSubject(subject);
  const unique = new Map<string, Discourse>();
  for (const discourse of discourses) {
    if (normalizeSubject(discourse.subject) === targetSubject) unique.set(discourse.id, discourse);
  }
  return [...unique.values()];
};

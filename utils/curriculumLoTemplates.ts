import { Discourse, MarkBasedLO } from '../types';

export const LO_MARK_LEVELS = [1, 2, 3, 5, 6] as const;

export const ONE_MARK_FORMS = [
  'சரியான விடை',
  'சரியான கூற்றுகள்',
  'பொருத்தி விடையை தேர்வுசெய்தல்',
  'கூற்று - காரணம் கண்டறிந்து தேர்வுசெய்தல்',
  'இரு கூற்றுகளில் சரியானதை தேர்வு செய்தல்',
] as const;

export const TWO_MARK_FORMS = [
  'சரியான விடை (மல்டிசாய்ஸ்)',
  'சரியான கூற்றுகள்',
  'பொருத்தி விடையை தேர்வுசெய்தல்',
  'கூற்று - காரணம் கண்டறிந்து தேர்வுசெய்தல்',
  'இரு கூற்றுகளில் சரியானதை தேர்வு செய்தல்',
] as const;

export const MULTI_LEVEL_ASSESSMENT_FOCUSES = [
  'அலகின் மையக்கருத்தை மதிப்பிடுதல்',
  'பொதுவான கருத்தை மதிப்பிடல்',
  'கருத்தை விமர்சனம் செய்யவைத்து மதிப்பிடல்',
  'ஒப்பிட்டு மதிப்பிடல்',
  'மொழியோடு கருத்தை விளக்குதல்',
  'இலக்கண அறிவை சோதித்தல்',
] as const;

export const LO_ASSESSMENT_CATEGORIES = [
  ...ONE_MARK_FORMS,
  'சரியான விடை (மல்டிசாய்ஸ்)',
  ...MULTI_LEVEL_ASSESSMENT_FOCUSES,
] as const;

const ONE_MARK_TEMPLATES: Array<{ assessmentType: string; text: string }> = [
  {
    assessmentType: 'சரியான விடை',
    text: 'அலகின் மையக்கருத்து மற்றும் பாடப்பொருள் சார்ந்த வினாக்களுக்குச் சரியான விடையைத் தேர்ந்தெடுத்தல்.',
  },
  {
    assessmentType: 'சரியான கூற்றுகள்',
    text: 'அலகின் பொதுவான கருத்துகளில் சரியான கூற்றுகளை இனங்கண்டு தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'பொருத்தி விடையை தேர்வுசெய்தல்',
    text: 'ஆசிரியர், நூல், இலக்கணக் கூறு மற்றும் கருத்துகளைச் சரியாகப் பொருத்தி விடையைத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'கூற்று - காரணம் கண்டறிந்து தேர்வுசெய்தல்',
    text: 'பாடக் கருத்துகளின் கூற்று மற்றும் காரணத்தை ஆராய்ந்து சரியான தொடர்பைத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'இரு கூற்றுகளில் சரியானதை தேர்வு செய்தல்',
    text: 'கொடுக்கப்பட்ட இரு கூற்றுகளை ஒப்பிட்டுச் சரியான கூற்றைத் தேர்வு செய்தல்.',
  },
];

const TWO_MARK_TEMPLATES: Array<{ assessmentType: string; text: string }> = [
  {
    assessmentType: 'சரியான விடை (மல்டிசாய்ஸ்)',
    text: 'பல்தெரிவு (மல்டிசாய்ஸ்) வினாக்கள் வழியே பாடப்பொருள் மற்றும் இலக்கண அறிவைச் சோதித்துச் சரியான விடையைத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'சரியான கூற்றுகள்',
    text: 'அலகின் மையக்கருத்து மற்றும் பொதுவான கருத்துகள் சார்ந்த சரியான கூற்றுகளைத் தொகுத்துத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'பொருத்தி விடையை தேர்வுசெய்தல்',
    text: 'இருவேறு கருத்துகள், இலக்கணக் கூறுகள் அல்லது பாடப்பகுதிகளைப் பொருத்திச் சரியான இணையைத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'கூற்று - காரணம் கண்டறிந்து தேர்வுசெய்தல்',
    text: 'கருத்துகளின் கூற்று - காரணத்தைக் கண்டறிந்து மொழியோடு பொருத்திச் சரியான விடையைத் தேர்வுசெய்தல்.',
  },
  {
    assessmentType: 'இரு கூற்றுகளில் சரியானதை தேர்வு செய்தல்',
    text: 'இரு கூற்றுகளை ஒப்பிட்டு மதிப்பிட்டுச் சரியானதைத் தேர்வு செய்தல்.',
  },
];

const HIGHER_MARK_FALLBACK_TEMPLATES: Record<number, Array<{ assessmentType: string; text: string }>> = {
  3: [
    {
      assessmentType: 'ஒப்பிட்டு மதிப்பிடல்',
      text: 'இரு பாடப்பகுதிகள் அல்லது கருத்துகளை ஒப்பிட்டு ஒற்றுமை வேற்றுமைகளை விளக்குதல்.',
    },
    {
      assessmentType: 'மொழியோடு கருத்தை விளக்குதல்',
      text: 'மொழிநடை, அணிநயம் மற்றும் சொல்வளத்தோடு பாடக் கருத்தை விளக்குதல்.',
    },
    {
      assessmentType: 'இலக்கண அறிவை சோதித்தல்',
      text: 'இலக்கணப் பயன்பாடு மற்றும் படைப்பாக்கத் திறனைச் சான்றுடன் விளக்குதல்.',
    },
  ],
  5: [
    {
      assessmentType: 'கருத்தை விமர்சனம் செய்யவைத்து மதிப்பிடல்',
      text: 'அலகின் கருத்தைத் திறனாய்வு செய்து தன் பார்வையைத் தர்க்கரீதியாக முன்வைத்தல்.',
    },
    {
      assessmentType: 'மொழியோடு கருத்தை விளக்குதல்',
      text: 'படைப்பாற்றல் மற்றும் பொருத்தமான மொழிநடையுடன் வடிவங்களின் வழியே கருத்தை விளக்குதல்.',
    },
    {
      assessmentType: 'பொதுவான கருத்தை மதிப்பிடல்',
      text: 'சமூக, பண்பாட்டு மற்றும் வாழ்வியல் கருத்துகளைத் தொகுத்து மதிப்பிடுதல்.',
    },
  ],
  6: [
    {
      assessmentType: 'அலகின் மையக்கருத்தை மதிப்பிடுதல்',
      text: 'அலகின் முழு மையக்கருத்தையும் பாடப்பகுதிச் சான்றுகளுடன் கட்டுரை வடிவில் தொகுத்து மதிப்பிடுதல்.',
    },
    {
      assessmentType: 'கருத்தை விமர்சனம் செய்யவைத்து மதிப்பிடல்',
      text: 'அலகின் மைய விழுமியங்களை விமர்சனப் பார்வையோடு ஆழமாக மதிப்பீடு செய்தல்.',
    },
    {
      assessmentType: 'ஒப்பிட்டு மதிப்பிடல்',
      text: 'அலகின் கருத்துகளைப் பிற இலக்கியம் மற்றும் வாழ்வியல் சூழல்களோடு ஒப்பிட்டு முழுமையாக மதிப்பிடுதல்.',
    },
  ],
};

function makeLoId(): string {
  return `mlo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Returns the valid form/discourse names for a given mark level (1, 2, 3, 5, 6 or 'all').
 */
export function getFormsForMark(
  marks: number | 'all',
  subjectDiscourses: Discourse[] = []
): string[] {
  if (marks === 1) return [...ONE_MARK_FORMS];
  if (marks === 2) return [...TWO_MARK_FORMS];
  if (marks === 3 || marks === 5 || marks === 6) {
    const names = Array.from(
      new Set(
        subjectDiscourses
          .filter((d) => Number(d.marks) === marks)
          .map((d) => String(d.name || '').trim())
          .filter(Boolean)
      )
    );
    if (names.length > 0) return names;
    return (HIGHER_MARK_FALLBACK_TEMPLATES[marks] || []).map((t) => t.assessmentType);
  }
  const allNames = [
    ...ONE_MARK_FORMS,
    ...TWO_MARK_FORMS,
    ...subjectDiscourses
      .filter((d) => [3, 5, 6].includes(Number(d.marks)))
      .map((d) => String(d.name || '').trim())
      .filter(Boolean),
    ...MULTI_LEVEL_ASSESSMENT_FOCUSES,
  ];
  return Array.from(new Set(allNames));
}

/**
 * Generates default mark-wise LOs (1M, 2M fixed question forms; 3M, 5M, 6M from configured discourses).
 */
export function generateDefaultMarkBasedLosForUnit(
  unitName?: string,
  subjectDiscourses: Discourse[] = []
): MarkBasedLO[] {
  const cleanUnit = String(unitName || '').trim();
  const unitPrefix = cleanUnit && cleanUnit !== 'New Unit' ? `${cleanUnit}: ` : '';
  const items: MarkBasedLO[] = [];

  for (const tpl of ONE_MARK_TEMPLATES) {
    items.push({
      id: makeLoId(),
      marks: 1,
      assessmentType: tpl.assessmentType,
      text: `${unitPrefix}${tpl.text}`,
    });
  }

  for (const tpl of TWO_MARK_TEMPLATES) {
    items.push({
      id: makeLoId(),
      marks: 2,
      assessmentType: tpl.assessmentType,
      text: `${unitPrefix}${tpl.text}`,
    });
  }

  for (const m of [3, 5, 6] as const) {
    const matchingDiscourses = subjectDiscourses.filter((d) => Number(d.marks) === m);
    if (matchingDiscourses.length > 0) {
      matchingDiscourses.forEach((d, idx) => {
        const focus = MULTI_LEVEL_ASSESSMENT_FOCUSES[idx % MULTI_LEVEL_ASSESSMENT_FOCUSES.length];
        const desc = String(d.description || '').trim();
        items.push({
          id: makeLoId(),
          marks: m,
          assessmentType: d.name,
          text: `${unitPrefix}${d.name} வடிவம் வழியே ${focus}${desc ? ` (${desc})` : ''}.`,
        });
      });
    } else {
      for (const tpl of HIGHER_MARK_FALLBACK_TEMPLATES[m] || []) {
        items.push({
          id: makeLoId(),
          marks: m,
          assessmentType: tpl.assessmentType,
          text: `${unitPrefix}${tpl.text}`,
        });
      }
    }
  }

  return items;
}

/**
 * Merges generated LOs into existing ones without duplicating same mark + assessmentType or exact text.
 */
export function mergeMarkBasedLos(existing: MarkBasedLO[], generated: MarkBasedLO[]): MarkBasedLO[] {
  const result = [...existing];
  const existingKeys = new Set(
    existing.map((lo) => `${lo.marks}::${(lo.assessmentType || '').trim()}::${lo.text.trim()}`)
  );
  const existingTypeKeys = new Set(
    existing
      .filter((lo) => lo.assessmentType)
      .map((lo) => `${lo.marks}::${(lo.assessmentType || '').trim()}`)
  );

  for (const item of generated) {
    const fullKey = `${item.marks}::${(item.assessmentType || '').trim()}::${item.text.trim()}`;
    const typeKey = `${item.marks}::${(item.assessmentType || '').trim()}`;
    if (!existingKeys.has(fullKey) && !(item.assessmentType && existingTypeKeys.has(typeKey))) {
      result.push(item);
      existingKeys.add(fullKey);
      if (item.assessmentType) existingTypeKeys.add(typeKey);
    }
  }
  return result;
}

/**
 * Filters LOs by the selected mark ('all' returns all LOs sorted by marks) and optional form/discourse filter.
 */
export function filterMarkBasedLos(
  los: MarkBasedLO[],
  selectedMark: number | 'all',
  selectedForm: string = 'all'
): MarkBasedLO[] {
  const byMark = selectedMark === 'all' ? los : los.filter((lo) => lo.marks === selectedMark);
  const byForm =
    !selectedForm || selectedForm === 'all'
      ? byMark
      : byMark.filter((lo) => (lo.assessmentType || '').trim() === selectedForm);
  return [...byForm].sort((a, b) => a.marks - b.marks);
}

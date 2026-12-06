import { ClassLevel, ExamTerm, SubjectType, Unit, UnitWeightage } from '../types';

const EPS = 0.01;

export const normalizeWeightagePct = (val: number): number => Math.round(val * 100) / 100;

export type WeightageRuleMode =
  | 'SSLC_TAMIL_AT'
  | 'SSLC_TAMIL_BT'
  | 'NON_SSLC_THIRD_TAMIL_AT'
  | 'NON_SSLC_THIRD_TAMIL_BT'
  | 'NON_SSLC_FIRST'
  | 'NON_SSLC_SECOND'
  | 'GENERAL';

export interface UnitWeightageBound {
  min: number;
  max: number;
  termLabel?: string;
  requiredExact?: number;
}

export interface TermGroupSummary {
  key: string;
  label: string;
  unitNumbers: number[];
  actual: number;
  required: number;
  isValid: boolean;
}

export interface WeightageValidationResult {
  ok: boolean;
  mode: WeightageRuleMode;
  totalPercentage: number;
  summary: string;
  reasons: string[];
  ruleDescription: string;
  unitBounds: Record<number, UnitWeightageBound>;
  termSummaries: TermGroupSummary[];
  sslcBtCounts?: {
    count35: number;
    count30: number;
  };
}

export interface WeightageValidationInput {
  classLevel: ClassLevel | string;
  subject: SubjectType | string;
  examTerm: ExamTerm | string;
  units: Pick<Unit, 'unitNumber' | 'name'>[];
  weightages: UnitWeightage[];
  adminWeightages?: UnitWeightage[];
}

const isApprox = (a: number, b: number) => Math.abs(a - b) <= EPS;

const isSSLCExam = (classLevel: ClassLevel | string, examTerm: ExamTerm | string): boolean => {
  const cls = String(classLevel ?? '').trim().toUpperCase();
  const term = String(examTerm ?? '').trim().toLowerCase();
  return cls === 'SSLC' || term === ExamTerm.SSLC.toLowerCase() || term.includes('sslc');
};

const isTamilATSubject = (subject: SubjectType | string): boolean => {
  const s = String(subject ?? '').trim().toLowerCase();
  return s === SubjectType.TAMIL_AT.toLowerCase() || s.includes('tamil at');
};

const isTamilBTSubject = (subject: SubjectType | string): boolean => {
  const s = String(subject ?? '').trim().toLowerCase();
  return s === SubjectType.TAMIL_BT.toLowerCase() || s.includes('tamil bt');
};

export function resolveWeightageRuleMode(
  classLevel: ClassLevel | string,
  subject: SubjectType | string,
  examTerm: ExamTerm | string,
  units: Pick<Unit, 'unitNumber'>[]
): WeightageRuleMode {
  const isSSLC = isSSLCExam(classLevel, examTerm);
  const isAT = isTamilATSubject(subject);
  const isBT = isTamilBTSubject(subject);

  if (isSSLC) {
    if (isAT) return 'SSLC_TAMIL_AT';
    if (isBT) return 'SSLC_TAMIL_BT';
    return 'GENERAL';
  }

  const termStr = String(examTerm ?? '').trim();
  const unitNums = new Set(units.map(u => Number(u.unitNumber)));

  if (isAT) {
    const hasAllThreeTerms =
      (unitNums.has(1) || unitNums.has(2)) &&
      (unitNums.has(3) || unitNums.has(4)) &&
      (unitNums.has(5) || unitNums.has(6));
    if (termStr === ExamTerm.THIRD || hasAllThreeTerms) {
      return 'NON_SSLC_THIRD_TAMIL_AT';
    }
    if (termStr === ExamTerm.FIRST) return 'NON_SSLC_FIRST';
    if (termStr === ExamTerm.SECOND) return 'NON_SSLC_SECOND';
  }

  if (isBT) {
    const hasAllThreeTerms = unitNums.has(1) && unitNums.has(2) && unitNums.has(3);
    if (termStr === ExamTerm.THIRD || hasAllThreeTerms) {
      return 'NON_SSLC_THIRD_TAMIL_BT';
    }
    if (termStr === ExamTerm.FIRST) return 'NON_SSLC_FIRST';
    if (termStr === ExamTerm.SECOND) return 'NON_SSLC_SECOND';
  }

  return 'GENERAL';
}

export function validateUnitWeightages(input: WeightageValidationInput): WeightageValidationResult {
  const { classLevel, subject, examTerm, units, weightages, adminWeightages } = input;
  const mode = resolveWeightageRuleMode(classLevel, subject, examTerm, units);
  const reasons: string[] = [];
  const unitBounds: Record<number, UnitWeightageBound> = {};
  const termSummaries: TermGroupSummary[] = [];

  const pctByUnit = new Map<number, number>();
  for (const unit of units) {
    const found = weightages.find(w => Number(w.unitNumber) === Number(unit.unitNumber));
    const raw = found ? Number(found.percentage) : 0;
    pctByUnit.set(unit.unitNumber, Number.isFinite(raw) ? normalizeWeightagePct(raw) : Number.NaN);
  }

  // Check for invalid numbers or out-of-[0, 100] values
  for (const unit of units) {
    const val = pctByUnit.get(unit.unitNumber) ?? 0;
    if (!Number.isFinite(val)) {
      reasons.push(`அலகு ${unit.unitNumber}-க்கு சரியான எண் மதிப்பை உள்ளிடவும்.`);
    } else if (val < 0 || val > 100) {
      reasons.push(`அலகு ${unit.unitNumber} வெய்டேஜ் 0% முதல் 100% வரை மட்டுமே இருக்க வேண்டும் (தற்போது ${val}%).`);
    }
  }

  // Also check if weightages contain unknown units with > 0%
  for (const w of weightages) {
    const uNum = Number(w.unitNumber);
    const pct = Number(w.percentage);
    if (!units.some(u => u.unitNumber === uNum) && Number.isFinite(pct) && pct > EPS) {
      reasons.push(`பாடத்திட்டத்தில் இல்லாத அலகு ${uNum}-க்கு ${pct}% வழங்கப்பட்டுள்ளது.`);
    }
  }

  const totalPercentage = normalizeWeightagePct(
    units.reduce((sum, u) => {
      const val = pctByUnit.get(u.unitNumber) ?? 0;
      return sum + (Number.isFinite(val) ? val : 0);
    }, 0)
  );

  let ruleDescription = 'அனைத்து அலகுகளின் மொத்த வெய்டேஜ் 100% ஆக இருக்க வேண்டும்.';
  let sslcBtCounts: { count35: number; count30: number } | undefined;

  const hasCustomAdminBounds = Boolean(
    adminWeightages &&
    adminWeightages.some(w => w.minPercentage !== undefined || w.maxPercentage !== undefined)
  );

  if (hasCustomAdminBounds && adminWeightages) {
    ruleDescription = 'Admin நிர்ணயித்த அலகு வரம்புகளுக்குள் (Min% – Max%) மொத்தம் 100% இருக்குமாறு அமைக்கவும்.';
    for (const unit of units) {
      const aw = adminWeightages.find(w => Number(w.unitNumber) === Number(unit.unitNumber));
      const min = aw?.minPercentage !== undefined && Number.isFinite(Number(aw.minPercentage))
        ? normalizeWeightagePct(Math.max(0, Number(aw.minPercentage)))
        : 0;
      const max = aw?.maxPercentage !== undefined && Number.isFinite(Number(aw.maxPercentage))
        ? normalizeWeightagePct(Math.min(100, Number(aw.maxPercentage)))
        : 100;
      unitBounds[unit.unitNumber] = {
        min,
        max,
        ...(Math.abs(min - max) <= EPS ? { requiredExact: min } : {}),
      };
      const val = pctByUnit.get(unit.unitNumber) ?? 0;
      if (Number.isFinite(val) && (val < min - EPS || val > max + EPS)) {
        reasons.push(`அலகு ${unit.unitNumber} வெய்டேஜ் ${min}% முதல் ${max}% வரம்பிற்குள் இருக்க வேண்டும் (தற்போது ${val}%).`);
      }
    }
  } else if (mode === 'SSLC_TAMIL_AT') {
    ruleDescription = 'SSLC தேர்வு (Tamil AT): அனைத்து அலகுகளுக்கும் கட்டாயம் 20% வழங்கப்பட வேண்டும்.';
    const badUnits: string[] = [];
    for (const unit of units) {
      unitBounds[unit.unitNumber] = { min: 20, max: 20, requiredExact: 20 };
      const val = pctByUnit.get(unit.unitNumber) ?? 0;
      if (!Number.isFinite(val) || !isApprox(val, 20)) {
        badUnits.push(`அலகு ${unit.unitNumber} (${Number.isFinite(val) ? `${val}%` : 'தவறானது'})`);
      }
    }
    if (badUnits.length > 0) {
      reasons.push(
        `SSLC தேர்வு (Tamil AT)-க்கு அனைத்து அலகுகளுக்கும் கட்டாயம் 20% இருக்க வேண்டும். சரிசெய்ய வேண்டியவை: ${badUnits.join(', ')}.`
      );
    }
  } else if (mode === 'SSLC_TAMIL_BT') {
    ruleDescription =
      'SSLC தேர்வு (Tamil BT): ஏதேனும் 2 அலகுகளுக்கு தலா 35% மற்றும் 1 அலகிற்கு 30% கட்டாயம் (மொத்தம் 100%). எந்த 2 மற்றும் 1 அலகுகள் என்பதை நீங்களே தேர்வு செய்யலாம்.';
    let count35 = 0;
    let count30 = 0;
    const invalidUnits: string[] = [];

    for (const unit of units) {
      const isExtraUnit = units.length > 3 && unit.unitNumber > 3;
      unitBounds[unit.unitNumber] = isExtraUnit ? { min: 0, max: 0, requiredExact: 0 } : { min: 30, max: 35 };
      const val = pctByUnit.get(unit.unitNumber) ?? 0;
      if (!Number.isFinite(val)) {
        invalidUnits.push(`அலகு ${unit.unitNumber}`);
        continue;
      }
      if (isApprox(val, 35)) {
        count35 += 1;
      } else if (isApprox(val, 30)) {
        count30 += 1;
      } else if (!(units.length > 3 && isApprox(val, 0))) {
        invalidUnits.push(`அலகு ${unit.unitNumber} (${val}%)`);
      }
    }

    sslcBtCounts = { count35, count30 };

    if (invalidUnits.length > 0) {
      reasons.push(
        `SSLC தேர்வு (Tamil BT)-க்கு 35% அல்லது 30% மட்டுமே அனுமதிக்கப்படும். தவறான மதிப்புள்ள அலகுகள்: ${invalidUnits.join(', ')}.`
      );
    }
    if (count35 !== 2 || count30 !== 1) {
      reasons.push(
        `SSLC தேர்வு (Tamil BT)-க்கு சரியாக 2 அலகுகளுக்கு 35% மற்றும் 1 அலகிற்கு 30% இருக்க வேண்டும் (தற்போது 35%: ${count35} அலகு(கள்), 30%: ${count30} அலகு(கள்)).`
      );
    }
  } else if (mode === 'NON_SSLC_THIRD_TAMIL_AT') {
    const allUnitsOneToSix = [1, 2, 3, 4, 5, 6];
    const isBalancedZeroTo25PerUnit =
      isApprox(totalPercentage, 100) &&
      allUnitsOneToSix.every(uNum => {
        const val = pctByUnit.get(uNum) ?? 0;
        return Number.isFinite(val) && val >= -EPS && val <= 25 + EPS;
      }) &&
      units.every(u => (u.unitNumber >= 1 && u.unitNumber <= 6) || isApprox(pctByUnit.get(u.unitNumber) ?? 0, 0));

    ruleDescription = isBalancedZeroTo25PerUnit
      ? 'Tamil AT (6 அலகுகள் 0% – 25%): ஒவ்வொரு அலகும் 0% முதல் 25% வரை அமைக்கப்பட்டு மொத்தம் 100%.'
      : 'Tamil AT (மூன்றாம் பருவம் / முழுப் பாடத்திட்டம்): முதல் பருவம் (அலகு 1, 2) = 10%, இரண்டாம் பருவம் (அலகு 3, 4) = 10%, மூன்றாம் பருவம் (அலகு 5, 6) = 80% (அல்லது 6 அலகுகளிலும் தலா 0% – 25%).';

    const termDefs = [
      { key: 'term1', label: 'முதல் பருவம் (அலகு 1, 2)', unitNumbers: [1, 2], required: 10 },
      { key: 'term2', label: 'இரண்டாம் பருவம் (அலகு 3, 4)', unitNumbers: [3, 4], required: 10 },
      { key: 'term3', label: 'மூன்றாம் பருவம் (அலகு 5, 6)', unitNumbers: [5, 6], required: 80 }
    ];

    for (const td of termDefs) {
      const actual = normalizeWeightagePct(
        td.unitNumbers.reduce((s, uNum) => {
          const val = pctByUnit.get(uNum) ?? 0;
          return s + (Number.isFinite(val) ? val : 0);
        }, 0)
      );
      const valid = isBalancedZeroTo25PerUnit || isApprox(actual, td.required);
      termSummaries.push({
        key: td.key,
        label: td.label,
        unitNumbers: td.unitNumbers,
        actual,
        required: isBalancedZeroTo25PerUnit ? actual : td.required,
        isValid: valid
      });

      for (const uNum of td.unitNumbers) {
        unitBounds[uNum] = { min: 0, max: 100, termLabel: td.label };
        const val = pctByUnit.get(uNum) ?? 0;
        if (!isBalancedZeroTo25PerUnit && Number.isFinite(val) && val > td.required + EPS) {
          reasons.push(
            `அலகு ${uNum} (${td.label}) அதிகபட்ச வரம்பு ${td.required}%-ஐ விட அதிகமாக (${val}%) உள்ளது.`
          );
        }
      }

      if (!valid) {
        reasons.push(
          `${td.label} மொத்த வெய்டேஜ் கட்டாயம் ${td.required}% ஆக இருக்க வேண்டும் (தற்போது ${actual}%).`
        );
      }
    }

    for (const unit of units) {
      if (unit.unitNumber < 1 || unit.unitNumber > 6) {
        unitBounds[unit.unitNumber] = { min: 0, max: 0, requiredExact: 0 };
        const val = pctByUnit.get(unit.unitNumber) ?? 0;
        if (Number.isFinite(val) && val > EPS) {
          reasons.push(`அலகு ${unit.unitNumber}-க்கு 0% மட்டுமே அனுமதிக்கப்படும் (தற்போது ${val}%).`);
        }
      }
    }
  } else if (mode === 'NON_SSLC_THIRD_TAMIL_BT') {
    ruleDescription =
      'Tamil BT (மூன்றாம் பருவம் / முழுப் பாடத்திட்டம்): முதல் பருவம் (அலகு 1) = 10%, இரண்டாம் பருவம் (அலகு 2) = 10%, மூன்றாம் பருவம் (அலகு 3) = 80%.';

    const termDefs = [
      { key: 'term1', label: 'முதல் பருவம் (அலகு 1)', unitNumbers: [1], required: 10 },
      { key: 'term2', label: 'இரண்டாம் பருவம் (அலகு 2)', unitNumbers: [2], required: 10 },
      { key: 'term3', label: 'மூன்றாம் பருவம் (அலகு 3)', unitNumbers: [3], required: 80 }
    ];

    for (const td of termDefs) {
      const uNum = td.unitNumbers[0];
      const actual = normalizeWeightagePct(pctByUnit.get(uNum) ?? 0);
      const valid = Number.isFinite(actual) && isApprox(actual, td.required);
      termSummaries.push({
        key: td.key,
        label: td.label,
        unitNumbers: td.unitNumbers,
        actual: Number.isFinite(actual) ? actual : 0,
        required: td.required,
        isValid: valid
      });
      unitBounds[uNum] = { min: td.required, max: td.required, termLabel: td.label, requiredExact: td.required };

      if (!valid) {
        reasons.push(
          `${td.label} கட்டாயம் ${td.required}% ஆக இருக்க வேண்டும் (தற்போது ${Number.isFinite(actual) ? `${actual}%` : 'தவறானது'}).`
        );
      }
    }

    for (const unit of units) {
      if (unit.unitNumber < 1 || unit.unitNumber > 3) {
        unitBounds[unit.unitNumber] = { min: 0, max: 0, requiredExact: 0 };
        const val = pctByUnit.get(unit.unitNumber) ?? 0;
        if (Number.isFinite(val) && val > EPS) {
          reasons.push(`அலகு ${unit.unitNumber}-க்கு 0% மட்டுமே அனுமதிக்கப்படும் (தற்போது ${val}%).`);
        }
      }
    }
  } else if (mode === 'NON_SSLC_FIRST') {
    const isAT = isTamilATSubject(subject);
    const allowedUnits = isAT ? [1, 2] : [1];
    ruleDescription = isAT
      ? 'முதல் பருவம் (Tamil AT): அலகு 1 மற்றும் அலகு 2 ஆகியவற்றின் மொத்தம் 100% ஆக இருக்க வேண்டும்.'
      : 'முதல் பருவம் (Tamil BT): அலகு 1 கட்டாயம் 100% ஆக இருக்க வேண்டும்.';

    for (const unit of units) {
      const allowed = allowedUnits.includes(unit.unitNumber);
      unitBounds[unit.unitNumber] = allowed
        ? { min: 0, max: 100, termLabel: 'முதல் பருவம்', ...(isAT ? {} : { requiredExact: 100, min: 100 }) }
        : { min: 0, max: 0, requiredExact: 0 };
      const val = pctByUnit.get(unit.unitNumber) ?? 0;
      if (!allowed && Number.isFinite(val) && val > EPS) {
        reasons.push(`முதல் பருவத் தேர்வில் அலகு ${unit.unitNumber}-க்கு 0% மட்டுமே அனுமதிக்கப்படும் (தற்போது ${val}%).`);
      }
    }
  } else if (mode === 'NON_SSLC_SECOND') {
    const isAT = isTamilATSubject(subject);
    const disallowedUnits = isAT ? [5, 6] : [3];
    ruleDescription = isAT
      ? 'இரண்டாம் பருவம் (Tamil AT): இரண்டாம் பருவ அலகுகளின் மொத்தம் 100% ஆக இருக்க வேண்டும்.'
      : 'இரண்டாம் பருவம் (Tamil BT): அலகு 2 கட்டாயம் 100% ஆக இருக்க வேண்டும்.';

    for (const unit of units) {
      const disallowed = disallowedUnits.includes(unit.unitNumber);
      unitBounds[unit.unitNumber] = disallowed
        ? { min: 0, max: 0, requiredExact: 0 }
        : { min: 0, max: 100, termLabel: 'இரண்டாம் பருவம்' };
      const val = pctByUnit.get(unit.unitNumber) ?? 0;
      if (disallowed && Number.isFinite(val) && val > EPS) {
        reasons.push(`இரண்டாம் பருவத் தேர்வில் அலகு ${unit.unitNumber}-க்கு 0% மட்டுமே அனுமதிக்கப்படும் (தற்போது ${val}%).`);
      }
    }
  } else {
    for (const unit of units) {
      unitBounds[unit.unitNumber] = { min: 0, max: 100 };
    }
  }

  if (!isApprox(totalPercentage, 100)) {
    reasons.push(`அனைத்து அலகுகளின் மொத்த வெய்டேஜ் 100% ஆக இருக்க வேண்டும் (தற்போது ${totalPercentage}% உள்ளது).`);
  }

  const dedupedReasons = Array.from(new Set(reasons));
  const ok = dedupedReasons.length === 0;
  const summary = ok ? '' : dedupedReasons[0];

  return {
    ok,
    mode,
    totalPercentage,
    summary,
    reasons: dedupedReasons,
    ruleDescription,
    unitBounds,
    termSummaries,
    sslcBtCounts
  };
}

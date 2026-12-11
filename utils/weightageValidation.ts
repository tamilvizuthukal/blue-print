import { ClassLevel, ExamTerm, SubjectType, Unit, UnitWeightage } from '../types';

const EPS = 0.01;

export const normalizeWeightagePct = (val: number): number => Math.round(val * 100) / 100;

export type WeightageRuleMode = 'ADMIN_CONFIGURED' | 'GENERAL';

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

export function resolveWeightageRuleMode(
  _classLevel: ClassLevel | string,
  _subject: SubjectType | string,
  _examTerm: ExamTerm | string,
  _units: Pick<Unit, 'unitNumber'>[],
  adminWeightages?: UnitWeightage[]
): WeightageRuleMode {
  return adminWeightages && adminWeightages.length > 0 ? 'ADMIN_CONFIGURED' : 'GENERAL';
}

export function validateUnitWeightages(input: WeightageValidationInput): WeightageValidationResult {
  const { units, weightages, adminWeightages } = input;
  const hasAdminConfig = Boolean(adminWeightages && adminWeightages.length > 0);
  const mode: WeightageRuleMode = hasAdminConfig ? 'ADMIN_CONFIGURED' : 'GENERAL';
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

  if (hasAdminConfig && adminWeightages) {
    let hasAnyFlexibility = false;

    for (const unit of units) {
      const aw = adminWeightages.find(w => Number(w.unitNumber) === Number(unit.unitNumber));
      const val = pctByUnit.get(unit.unitNumber) ?? 0;

      if (!aw) {
        unitBounds[unit.unitNumber] = { min: 0, max: 0, requiredExact: 0 };
        if (Number.isFinite(val) && val > EPS) {
          reasons.push(`அலகு ${unit.unitNumber}-க்கு Admin 0% மட்டுமே அனுமதித்துள்ளது (தற்போது ${val}%).`);
        }
        continue;
      }

      const adminPct = Number.isFinite(Number(aw.percentage))
        ? normalizeWeightagePct(Math.max(0, Math.min(100, Number(aw.percentage))))
        : 0;
      const hasMin = aw.minPercentage !== undefined && Number.isFinite(Number(aw.minPercentage));
      const hasMax = aw.maxPercentage !== undefined && Number.isFinite(Number(aw.maxPercentage));

      if (!hasMin && !hasMax) {
        // No range configured by Admin -> fixed to Admin's exact weightage
        unitBounds[unit.unitNumber] = { min: adminPct, max: adminPct, requiredExact: adminPct };
        if (Number.isFinite(val) && !isApprox(val, adminPct)) {
          reasons.push(`அலகு ${unit.unitNumber} வெய்டேஜ் கட்டாயம் ${adminPct}% ஆக இருக்க வேண்டும் (தற்போது ${val}%).`);
        }
      } else {
        const min = hasMin ? normalizeWeightagePct(Math.max(0, Number(aw.minPercentage))) : 0;
        const max = hasMax ? normalizeWeightagePct(Math.min(100, Number(aw.maxPercentage))) : 100;

        if (isApprox(min, max)) {
          // Range has zero width (min === max) -> fixed to that exact value
          unitBounds[unit.unitNumber] = { min, max, requiredExact: min };
          if (Number.isFinite(val) && !isApprox(val, min)) {
            reasons.push(`அலகு ${unit.unitNumber} வெய்டேஜ் கட்டாயம் ${min}% ஆக இருக்க வேண்டும் (தற்போது ${val}%).`);
          }
        } else {
          // Flexible range [min, max]
          hasAnyFlexibility = true;
          unitBounds[unit.unitNumber] = { min, max };
          if (Number.isFinite(val) && (val < min - EPS || val > max + EPS)) {
            reasons.push(`அலகு ${unit.unitNumber} வெய்டேஜ் ${min}% முதல் ${max}% வரம்பிற்குள் இருக்க வேண்டும் (தற்போது ${val}%).`);
          }
        }
      }
    }

    ruleDescription = hasAnyFlexibility
      ? 'Admin நிர்ணயித்த அலகு வரம்புகளுக்குள் (Min% – Max%) மொத்தம் 100% இருக்குமாறு அமைக்கவும்.'
      : 'Admin நிர்ணயித்த அலகு வெய்டேஜ் சதவீதங்களின்படி மொத்தம் 100% இருக்குமாறு அமைக்கவும்.';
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
    termSummaries
  };
}

export const isShortResponseFormat = (format?: unknown): boolean => {
  const value = String(format || '').toUpperCase();
  return (
    /\bSR1\b|\bMCI\b|\bSR2\b|\bMI\b/.test(value) ||
    value.includes('SELECTED RESPONSE 1') ||
    value.includes('SELECTED RESPONSE 2') ||
    value.includes('MULTIPLE CHOICE') ||
    value.includes('MATCH')
  );
};

export interface ShortResponseQuotaResult {
  actualMarks: number;
  targetMarks: number;
  minTarget: number;
  maxTarget: number;
  isOver: boolean;
  isUnder: boolean;
}

export function evaluateShortResponseQuota(
  items: Array<{
    itemFormat?: unknown;
    itemFormatB?: unknown;
    hasInternalChoice?: boolean;
    totalMarks?: number;
    marksPerQuestion?: number;
    questionCount?: number;
  }>,
  totalBlueprintMarks: number
): ShortResponseQuotaResult {
  const actualMarks = items.reduce((total, item) => {
    const hasSR =
      isShortResponseFormat(item.itemFormat) ||
      (item.hasInternalChoice && isShortResponseFormat(item.itemFormatB));
    if (!hasSR) return total;
    const itemTotal =
      typeof item.totalMarks === 'number' && !Number.isNaN(item.totalMarks)
        ? item.totalMarks
        : (Number(item.marksPerQuestion) || 0) * (Number(item.questionCount) || 1);
    return total + itemTotal;
  }, 0);

  const rawTarget = (Number(totalBlueprintMarks) || 0) * 0.1;
  const isExact = Math.abs(rawTarget - Math.round(rawTarget)) < 1e-6;
  const minTarget = isExact ? Math.round(rawTarget) : Math.floor(rawTarget);
  const maxTarget = isExact ? Math.round(rawTarget) : Math.ceil(rawTarget);
  const targetMarks = Math.round(rawTarget);

  return {
    actualMarks,
    targetMarks,
    minTarget,
    maxTarget,
    isOver: actualMarks > maxTarget,
    isUnder: actualMarks < minTarget
  };
}

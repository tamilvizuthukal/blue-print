export interface AllocationToken { mark: number; sectionId: string; }
export interface AllocationUnit { id: string; target: number; preferredMarks?: number[]; }
export interface ExactAllocation { unitId: string; tokens: AllocationToken[]; }
export interface ChoiceCandidate { unitId: string; subUnitId: string; }
export interface RoundedUnitTarget {
  id: string;
  rawTarget: number;
  roundedTarget: number;
  minAllowed: number;
  maxAllowed: number;
  isExactInteger: boolean;
  preferredMarks?: number[];
}

const EPS = 1e-6;

/**
 * Computes whole-integer mark targets for each unit using Largest Remainder rounding
 * ("mark round") so unit targets always sum to totalMarks without fractional marks.
 */
export function computeRoundedUnitTargets(
  totalMarks: number,
  units: { id: string; fraction: number }[]
): RoundedUnitTarget[] {
  const intTotal = Math.round(totalMarks);
  const entries = units.map(u => {
    const rawTarget = totalMarks * u.fraction;
    const nearest = Math.round(rawTarget);
    const isExactInteger = Math.abs(rawTarget - nearest) < EPS;
    const floorVal = isExactInteger ? nearest : Math.floor(rawTarget);
    const ceilVal = isExactInteger ? nearest : Math.ceil(rawTarget);
    return {
      id: u.id,
      rawTarget,
      roundedTarget: floorVal,
      minAllowed: floorVal,
      maxAllowed: ceilVal,
      isExactInteger,
      remainder: isExactInteger ? 0 : rawTarget - floorVal,
    };
  });

  let remaining = intTotal - entries.reduce((sum, e) => sum + e.roundedTarget, 0);
  const byRemainder = [...entries].sort((a, b) => b.remainder - a.remainder || b.rawTarget - a.rawTarget);
  for (const entry of byRemainder) {
    if (remaining <= 0) break;
    if (entry.roundedTarget < entry.maxAllowed) {
      entry.roundedTarget += 1;
      remaining -= 1;
    }
  }
  // Safety pass if floating-point rounding left remaining > 0 or < 0
  if (remaining > 0) {
    for (const entry of byRemainder) {
      if (remaining <= 0) break;
      entry.roundedTarget += 1;
      remaining -= 1;
    }
  } else if (remaining < 0) {
    for (const entry of [...byRemainder].reverse()) {
      if (remaining >= 0) break;
      if (entry.roundedTarget > 0) {
        entry.roundedTarget -= 1;
        remaining += 1;
      }
    }
  }

  return entries.map(({ remainder: _r, ...rest }) => rest);
}

const usedSignatures = new Map<string, Set<string>>();
const shuffle = <T,>(values: T[]): T[] => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};
const keyFor = (tokens: AllocationToken[]) => tokens.map(t => `${t.sectionId}:${t.mark}`).sort().join(',');

/** Exact bounded subset search. Tokens are never split or duplicated. */
export function allocateExactWeightage(tokens: AllocationToken[], units: AllocationUnit[], cycleKey: string, deterministic = false): ExactAllocation[] | null {
  if (units.some(u => !Number.isInteger(u.target) || u.target < 0) ||
      units.reduce((sum, u) => sum + u.target, 0) !== tokens.reduce((sum, t) => sum + t.mark, 0)) return null;
  const ordered = [...tokens].sort((a, b) => b.mark - a.mark);
  const buckets = units.map(() => [] as AllocationToken[]);
  const deficits = units.map(u => u.target);
  const remainingPrefs = units.map(u => {
    const counts = new Map<number, number>();
    for (const m of u.preferredMarks || []) {
      counts.set(m, (counts.get(m) || 0) + 1);
    }
    return counts;
  });
  const seen = deterministic ? new Set<string>() : (usedSignatures.get(cycleKey) || new Set<string>());
  let answer: ExactAllocation[] | null = null;
  const visit = (idx: number, minUnitIdx: number): boolean => {
    if (idx === ordered.length) {
      if (deficits.some(d => d !== 0)) return false;
      const signature = buckets.map(keyFor).join('|');
      if (!deterministic && seen.has(signature)) return false;
      answer = buckets.map((items, i) => ({ unitId: units[i].id, tokens: [...items] }));
      if (!deterministic) {
        seen.add(signature);
        usedSignatures.set(cycleKey, seen);
      }
      return true;
    }
    const token = ordered[idx];
    const nextToken = ordered[idx + 1];
    const sameAsNext =
      nextToken !== undefined &&
      nextToken.mark === token.mark &&
      nextToken.sectionId === token.sectionId;

    const hasPreferredForMark = remainingPrefs.some(counts => (counts.get(token.mark) || 0) > 0);
    const matching = units
      .map((_, n) => n)
      .filter(n => n >= minUnitIdx && deficits[n] >= token.mark);
    const prefMatching = matching.filter(n => (remainingPrefs[n].get(token.mark) || 0) > 0);
    const otherMatching = matching.filter(n => (remainingPrefs[n].get(token.mark) || 0) === 0);
    const preferred = deterministic ? prefMatching : shuffle(prefMatching);
    const others = deterministic ? otherMatching : shuffle(otherMatching);
    const candidates = [...preferred, ...others];
    for (const i of candidates) {
      const prevPrefCount = remainingPrefs[i].get(token.mark) || 0;
      if (prevPrefCount > 0) remainingPrefs[i].set(token.mark, prevPrefCount - 1);
      deficits[i] -= token.mark; buckets[i].push(token);
      if (visit(idx + 1, sameAsNext && !hasPreferredForMark ? i : 0)) return true;
      buckets[i].pop(); deficits[i] += token.mark;
      if (prevPrefCount > 0) remainingPrefs[i].set(token.mark, prevPrefCount);
    }
    return false;
  };
  if (visit(0, 0)) return answer;
  if (deterministic) return null;
  // Every exact partition was exhausted; start a fresh randomized cycle.
  seen.clear();
  return visit(0, 0) ? answer : null;
}

export function resetAllocationHistory(): void { usedSignatures.clear(); }

/**
 * Allocates tokens using primary rounded integer targets first, and if section
 * denominations cannot form a specific rounded target (e.g. fractional 7.5M -> 7M/8M),
 * searches valid integer roundings within [minAllowed, maxAllowed] summing to totalMarks.
 */
export function allocateWithRoundedFallback(
  tokens: AllocationToken[],
  roundedTargets: RoundedUnitTarget[],
  cycleKey: string,
  deterministic = false
): ExactAllocation[] | null {
  const primary = allocateExactWeightage(
    tokens,
    roundedTargets.map(u => ({ id: u.id, target: u.roundedTarget, preferredMarks: u.preferredMarks })),
    cycleKey,
    deterministic
  );
  if (primary) return primary;

  const totalMarks = tokens.reduce((sum, t) => sum + t.mark, 0);
  const flexibleIndices = roundedTargets
    .map((u, idx) => (!u.isExactInteger ? idx : -1))
    .filter(idx => idx >= 0);
  if (flexibleIndices.length === 0) return null;

  const candidates: { targets: number[]; cost: number }[] = [];
  const current = roundedTargets.map(u => u.roundedTarget);

  const searchTargets = (pos: number, sum: number) => {
    if (candidates.length >= 64) return;
    if (pos === roundedTargets.length) {
      if (sum === totalMarks) {
        const cost = roundedTargets.reduce((acc, u, idx) => acc + Math.abs(current[idx] - u.rawTarget), 0);
        candidates.push({ targets: [...current], cost });
      }
      return;
    }
    const u = roundedTargets[pos];
    const remainingMin = roundedTargets.slice(pos + 1).reduce((s, x) => s + x.minAllowed, 0);
    const remainingMax = roundedTargets.slice(pos + 1).reduce((s, x) => s + x.maxAllowed, 0);
    for (let val = u.minAllowed; val <= u.maxAllowed; val++) {
      if (sum + val + remainingMax < totalMarks || sum + val + remainingMin > totalMarks) continue;
      current[pos] = val;
      searchTargets(pos + 1, sum + val);
    }
  };

  searchTargets(0, 0);
  candidates.sort((a, b) => a.cost - b.cost);

  for (const cand of candidates) {
    const attempt = allocateExactWeightage(
      tokens,
      roundedTargets.map((u, idx) => ({ id: u.id, target: cand.targets[idx], preferredMarks: u.preferredMarks })),
      `${cycleKey}|alt:${cand.targets.join(',')}`,
      deterministic
    );
    if (attempt) return attempt;
  }

  return null;
}

export function selectInternalChoiceCandidates<T extends ChoiceCandidate>(items: T[], count: number, unitWeightages: Map<string, number>): T[] {
  const remaining = [...items];
  const selected: T[] = [];
  const usedSubUnits = new Set<string>();
  while (selected.length < count && remaining.length) {
    remaining.sort((a, b) => (unitWeightages.get(a.unitId) ?? 1) - (unitWeightages.get(b.unitId) ?? 1));
    const diverseIndex = remaining.findIndex(item => !usedSubUnits.has(item.subUnitId));
    const [choice] = remaining.splice(diverseIndex < 0 ? 0 : diverseIndex, 1);
    selected.push(choice);
    usedSubUnits.add(choice.subUnitId);
  }
  return selected;
}

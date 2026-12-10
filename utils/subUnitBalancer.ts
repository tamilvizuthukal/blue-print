/**
 * Whole-mark balancing for sub-units.
 *
 * Question marks cannot be split: an 8M unit with three sub-units may only be
 * divided as 3+3+2, 5+2+1, 6+1+1, ... depending on the marks of the questions
 * that actually belong to the unit. This helper finds the best possible
 * distribution for a given multiset of marks instead of assuming a fractional
 * "equal share" that the teacher can never create.
 */

export interface SubUnitPartitionPlan {
  /** Bin (sub-unit) index for every input token, in the input order. */
  tokenBins: number[];
  /** Total marks placed in each bin. */
  loads: number[];
  maxLoad: number;
  spread: number;
  mismatches: number;
}

export interface PartitionOptions {
  rng?: () => number;
  /** Current bin of each token; used to prefer suggestions that move fewer questions. */
  preferredBins?: number[];
  /** false = deterministic (first best candidate), true = random among equally good candidates. */
  randomize?: boolean;
  maxNodes?: number;
}

const EPS = 1e-6;

const shuffleWith = <T,>(values: T[], rng: () => number): T[] => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

const metrics = (loads: number[]) => {
  const maxLoad = loads.length ? Math.max(...loads) : 0;
  const minLoad = loads.length ? Math.min(...loads) : 0;
  return { maxLoad, spread: maxLoad - minLoad };
};

const countMismatches = (assignment: number[], preferredBins?: number[]) => {
  if (!preferredBins || preferredBins.length !== assignment.length) return 0;
  let count = 0;
  for (let i = 0; i < assignment.length; i += 1) {
    if (assignment[i] !== preferredBins[i]) count += 1;
  }
  return count;
};

const isBetter = (
  candidate: { maxLoad: number; spread: number; mismatches: number },
  best: { maxLoad: number; spread: number; mismatches: number },
) => {
  if (candidate.maxLoad < best.maxLoad - EPS) return true;
  if (candidate.maxLoad > best.maxLoad + EPS) return false;
  if (candidate.spread < best.spread - EPS) return true;
  if (candidate.spread > best.spread + EPS) return false;
  return candidate.mismatches < best.mismatches;
};

const isTie = (
  candidate: { maxLoad: number; spread: number; mismatches: number },
  best: { maxLoad: number; spread: number; mismatches: number },
) => Math.abs(candidate.maxLoad - best.maxLoad) <= EPS
  && Math.abs(candidate.spread - best.spread) <= EPS
  && candidate.mismatches === best.mismatches;

/**
 * Greedy LPT (longest processing time) with random restarts. Used for large
 * units where an exhaustive search would be wasteful.
 */
const greedyPlan = (
  marks: number[],
  binCount: number,
  rng: () => number,
  randomize: boolean,
  preferredBins?: number[],
): SubUnitPartitionPlan => {
  const indexed = marks.map((mark, index) => ({ mark, index }));
  let best: SubUnitPartitionPlan | null = null;
  const restarts = randomize ? 160 : 1;

  for (let restart = 0; restart < restarts; restart += 1) {
    const order = restart === 0
      ? [...indexed].sort((a, b) => b.mark - a.mark || a.index - b.index)
      : shuffleWith(indexed, rng);
    const loads = Array(binCount).fill(0);
    const tokenBins = Array(marks.length).fill(0);

    order.forEach(({ mark, index }) => {
      let target = 0;
      for (let bin = 1; bin < binCount; bin += 1) {
        if (loads[bin] < loads[target] - EPS) target = bin;
        else if (Math.abs(loads[bin] - loads[target]) <= EPS && randomize && rng() < 0.5) target = bin;
      }
      loads[target] += mark;
      tokenBins[index] = target;
    });

    const { maxLoad, spread } = metrics(loads);
    const plan: SubUnitPartitionPlan = {
      tokenBins,
      loads,
      maxLoad,
      spread,
      mismatches: countMismatches(tokenBins, preferredBins),
    };
    if (!best || isBetter(plan, best)) best = plan;
  }

  return best!;
};

export interface BalanceToken {
  marks: number;
  /** Current sub-unit index of this question. */
  bin: number;
  id?: string;
  label?: string;
}

export interface SubUnitMove {
  tokenIndex: number;
  marks: number;
  fromBin: number;
  toBin: number;
  id?: string;
  label?: string;
}

export interface SubUnitBalanceAnalysis {
  bestTokenBins: number[];
  currentLoads: number[];
  bestLoads: number[];
  currentMaxLoad: number;
  bestMaxLoad: number;
  currentSpread: number;
  bestSpread: number;
  /** True when no sub-unit can become lighter by moving whole questions. */
  balanced: boolean;
  /** Sub-units whose current load exceeds the best achievable maximum. */
  overfullBins: number[];
  /** Questions that would move in the suggested balanced distribution. */
  moves: SubUnitMove[];
}

/**
 * Compares the current sub-unit distribution with the best whole-mark
 * distribution that can actually be created from the same questions.
 *
 * A unit with 8M as 6+1+1 cannot be balanced to 2.7M each, so it is reported
 * as already balanced. Only sub-units that are heavier than the best possible
 * maximum are reported, together with the exact questions to move.
 */
export function analyzeSubUnitBalance(
  tokens: BalanceToken[],
  binCount: number,
  options: PartitionOptions = {},
): SubUnitBalanceAnalysis {
  const bins = Math.max(1, Math.floor(Number(binCount) || 1));
  const safeTokens = tokens.map(token => ({
    ...token,
    marks: Number.isFinite(Number(token.marks)) && Number(token.marks) > 0 ? Number(token.marks) : 0,
    bin: Math.min(bins - 1, Math.max(0, Math.floor(Number(token.bin) || 0))),
  }));

  const currentLoads = Array(bins).fill(0);
  safeTokens.forEach(token => { currentLoads[token.bin] += token.marks; });

  const plan = partitionMarks(safeTokens.map(token => token.marks), bins, {
    ...options,
    preferredBins: safeTokens.map(token => token.bin),
    randomize: options.randomize === true,
  });

  const bestLoads = plan.loads;
  const currentMaxLoad = currentLoads.length ? Math.max(...currentLoads) : 0;
  const bestMaxLoad = plan.maxLoad;
  const currentSpread = currentMaxLoad - (currentLoads.length ? Math.min(...currentLoads) : 0);
  const overfullBins = currentLoads
    .map((load, index) => (load > bestMaxLoad + EPS ? index : -1))
    .filter(index => index >= 0);

  const moves: SubUnitMove[] = safeTokens
    .map((token, tokenIndex) => ({ token, tokenIndex }))
    .filter(({ token, tokenIndex }) => plan.tokenBins[tokenIndex] !== token.bin)
    .map(({ token, tokenIndex }) => ({
      tokenIndex,
      marks: token.marks,
      fromBin: token.bin,
      toBin: plan.tokenBins[tokenIndex],
      id: token.id,
      label: token.label,
    }));

  return {
    bestTokenBins: plan.tokenBins,
    currentLoads,
    bestLoads,
    currentMaxLoad,
    bestMaxLoad,
    currentSpread,
    bestSpread: plan.spread,
    balanced: overfullBins.length === 0,
    overfullBins,
    moves,
  };
}

/**
 * Partition whole-mark tokens into `binCount` sub-units, minimising the largest
 * sub-unit first, then the spread between sub-units, then the number of moved
 * questions. A small exhaustive search is used for normal units and a
 * randomised LPT fallback for unusually large ones.
 */
export function partitionMarks(
  tokenMarks: number[],
  binCount: number,
  options: PartitionOptions = {},
): SubUnitPartitionPlan {
  const marks = tokenMarks.map(mark => {
    const value = Number(mark);
    return Number.isFinite(value) && value > 0 ? value : 0;
  });
  const bins = Math.max(1, Math.floor(Number(binCount) || 1));
  const preferredBins = options.preferredBins;
  const randomize = options.randomize !== false;
  const rng = options.rng || Math.random;

  if (marks.length === 0) {
    const loads = Array(bins).fill(0);
    return { tokenBins: [], loads, maxLoad: 0, spread: 0, mismatches: 0 };
  }

  const maxNodes = options.maxNodes ?? 300_000;
  const exhaustive = marks.length <= 12 && bins <= 5;

  if (exhaustive) {
    const sorted = marks
      .map((mark, index) => ({ mark, index }))
      .sort((a, b) => b.mark - a.mark || a.index - b.index);

    const loads = Array(bins).fill(0);
    const assignment = Array(marks.length).fill(0);
    let bestScore = { maxLoad: Infinity, spread: Infinity, mismatches: Infinity };
    let candidates: number[][] = [];
    let nodes = 0;
    let aborted = false;

    const visit = (position: number, currentMax: number) => {
      if (aborted) return;
      nodes += 1;
      if (nodes > maxNodes) {
        aborted = true;
        return;
      }

      if (position === sorted.length) {
        const { maxLoad, spread } = metrics(loads);
        const mismatches = preferredBins
          ? sorted.reduce((count, entry, sortedIndex) => (
            assignment[sortedIndex] === preferredBins[entry.index] ? count : count + 1
          ), 0)
          : 0;
        const score = { maxLoad, spread, mismatches };

        if (isBetter(score, bestScore)) {
          bestScore = score;
          candidates = [assignment.slice()];
        } else if (isTie(score, bestScore) && candidates.length < 200) {
          candidates.push(assignment.slice());
        }
        return;
      }

      // Once the running maximum already exceeds the best known maximum, no
      // completion of this branch can win. Equality is allowed because a lower
      // spread or fewer moves may still improve the tie-break.
      if (currentMax > bestScore.maxLoad + EPS) return;

      const mark = sorted[position].mark;
      const seenLoads = new Set<number>();
      for (let bin = 0; bin < bins; bin += 1) {
        // With preferred bins the label of an equal load matters for the
        // "fewest moves" tie-break, so symmetry pruning is only safe without it.
        if (!preferredBins) {
          const key = Math.round(loads[bin] * 1000) / 1000;
          if (seenLoads.has(key)) continue;
          seenLoads.add(key);
        }

        loads[bin] += mark;
        assignment[position] = bin;
        visit(position + 1, Math.max(currentMax, loads[bin]));
        loads[bin] -= mark;
      }
    };

    visit(0, 0);

    if (!aborted && candidates.length > 0) {
      const chosen = randomize
        ? candidates[Math.floor(rng() * candidates.length)]
        : candidates[0];
      const tokenBins = Array(marks.length).fill(0);
      sorted.forEach((entry, sortedIndex) => {
        tokenBins[entry.index] = chosen[sortedIndex];
      });
      const finalLoads = Array(bins).fill(0);
      tokenBins.forEach((bin, index) => { finalLoads[bin] += marks[index]; });
      const { maxLoad, spread } = metrics(finalLoads);
      return {
        tokenBins,
        loads: finalLoads,
        maxLoad,
        spread,
        mismatches: countMismatches(tokenBins, preferredBins),
      };
    }
  }

  return greedyPlan(marks, bins, rng, randomize, preferredBins);
}

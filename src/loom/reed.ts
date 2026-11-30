/**
 * 分筘单（筘齿排单）核心规则，纯逻辑、无 DOM 依赖。
 *
 * 约定：
 * - 筘齿从左往右连续编号 1..dentCount，最多 48 齿；每一齿都要穿。
 * - 每一齿只穿同一道色带的 1～3 根经纱。
 * - 相邻两齿（含跨色带边界）所穿根数最多相差 1。
 * - 色带按录入顺序从左往右依次占用连续筘齿，并“穿足”各自登记的经纱根数。
 * - 实穿登记（某齿实际穿了哪道色带、几根）是硬约束，排单必须原样保留；
 *   即使因此排不出单，也只返回无解，绝不改动录入。
 * - 目标：在所有合法排单中，令 max_b |实际末齿_b - 预定末齿_b| 最小。
 *
 * 求解：对偏差上限 K 做二分，K 固定时用逐齿动态规划判断可行并回溯一份排单。
 * 状态 = (当前色带序号, 该带已累计根数, 上一齿根数)，同时校验实穿与带边界。
 */

export const MIN_DENTS = 1;
export const MAX_DENTS = 48;
export const MIN_DENT_THREADS = 1;
export const MAX_DENT_THREADS = 3;
export const MAX_BANDS = 48;
export const MAX_BAND_THREADS = MAX_DENTS * MAX_DENT_THREADS;
export const MIN_BAND_THREADS = 1;

export interface ReedBand {
  /** 本道色带的经纱根数（穿足） */
  threads: number;
  /** 预定末齿号（1..dentCount） */
  plannedEnd: number;
}

export interface ReedActual {
  /** 实穿色带，1 起 */
  band: number;
  /** 实穿根数 1..3 */
  count: number;
}

/** 下标 0 对应 1 号齿；null 表示该齿尚未登记实穿。 */
export type ReedActualMap = (ReedActual | null)[];

export interface ReedDentPlan {
  /** 1 起色带序号 */
  band: number;
  count: number;
  /** 该齿是否来自实穿登记（排单原样保留） */
  actual: boolean;
}

export interface ReedPlan {
  feasible: true;
  dents: ReedDentPlan[];
  /** 每道色带实际末齿（1 起） */
  bandEnds: number[];
  /** 每道色带末齿与预定末齿号的绝对偏差 */
  deviations: number[];
  /** 上述偏差的最大值（本排单已最小化） */
  maxDeviation: number;
}

export interface ReedInfeasible {
  feasible: false;
  reason: string;
}

export type ReedResult = ReedPlan | ReedInfeasible;

export interface ReedState {
  dentCount: number;
  bands: ReedBand[];
  actual: ReedActualMap;
  /** 最近一次排出的分筘单；null 表示当前没有有效清单 */
  plan: ReedResult | null;
}

export const DEFAULT_DENT_COUNT = 8;

export function createInitialReedState(): ReedState {
  return {
    dentCount: DEFAULT_DENT_COUNT,
    bands: [],
    actual: Array.from({ length: DEFAULT_DENT_COUNT }, () => null),
    plan: null,
  };
}

interface LayerEntry {
  /** 0 起色带序号 */
  band: number;
  /** 本带截至当前齿累计根数 */
  sum: number;
  /** 当前齿根数 */
  prev: number;
  /** 上一层中前驱状态的 key；首齿为 null */
  back: string | null;
  /** 当前齿根数（与 prev 相同，单独保存便于回溯） */
  count: number;
}

function stateKey(band: number, sum: number, prev: number): string {
  return `${band}|${sum}|${prev}`;
}

/**
 * 判断在偏差上限 K 下能否排出合法分筘单；能则回溯出逐齿色带与根数。
 * 返回 null 表示无解。
 */
function solveWithDeviation(
  dentCount: number,
  bands: ReedBand[],
  actual: ReedActualMap,
  limit: number,
): { band: number; count: number }[] | null {
  const bandCount = bands.length;
  if (bandCount === 0 || bandCount > dentCount) return null;

  const fixedAt = (dent: number): ReedActual | null => actual[dent] ?? null;

  const first = fixedAt(0);
  let layer = new Map<string, LayerEntry>();
  for (let count = MIN_DENT_THREADS; count <= MAX_DENT_THREADS; count += 1) {
    if (first && (first.band !== 1 || first.count !== count)) continue;
    if (count > bands[0].threads) continue;
    const key = stateKey(0, count, count);
    if (!layer.has(key)) {
      layer.set(key, { band: 0, sum: count, prev: count, back: null, count });
    }
  }
  if (layer.size === 0) return null;

  const layers: Map<string, LayerEntry>[] = [layer];

  for (let dent = 1; dent < dentCount; dent += 1) {
    const next = new Map<string, LayerEntry>();
    const fixed = fixedAt(dent);
    const previousDentNo = dent; // 上一齿的 1 起齿号

    for (const [previousKey, state] of layer) {
      // 分支一：继续当前色带
      for (let count = MIN_DENT_THREADS; count <= MAX_DENT_THREADS; count += 1) {
        if (Math.abs(count - state.prev) > 1) continue;
        if (fixed && (fixed.band !== state.band + 1 || fixed.count !== count)) continue;
        const sum = state.sum + count;
        if (sum > bands[state.band].threads) continue;
        const key = stateKey(state.band, sum, count);
        if (!next.has(key)) {
          next.set(key, {
            band: state.band,
            sum,
            prev: count,
            back: previousKey,
            count,
          });
        }
      }

      // 分支二：当前色带恰好穿足，并在上一齿收尾，本齿起下一道带
      if (state.band + 1 < bandCount && state.sum === bands[state.band].threads) {
        const band = bands[state.band];
        if (Math.abs(previousDentNo - band.plannedEnd) <= limit) {
          for (let count = MIN_DENT_THREADS; count <= MAX_DENT_THREADS; count += 1) {
            if (Math.abs(count - state.prev) > 1) continue;
            if (fixed && (fixed.band !== state.band + 2 || fixed.count !== count)) continue;
            if (count > bands[state.band + 1].threads) continue;
            const key = stateKey(state.band + 1, count, count);
            if (!next.has(key)) {
              next.set(key, {
                band: state.band + 1,
                sum: count,
                prev: count,
                back: previousKey,
                count,
              });
            }
          }
        }
      }
    }

    if (next.size === 0) return null;
    layers.push(next);
    layer = next;
  }

  // 收尾：最后一道带必须正好穿足并止于最后一齿，且偏差在限内
  let finalKey: string | null = null;
  for (const [key, state] of layer) {
    if (state.band !== bandCount - 1) continue;
    if (state.sum !== bands[bandCount - 1].threads) continue;
    if (Math.abs(dentCount - bands[bandCount - 1].plannedEnd) > limit) continue;
    finalKey = key;
    break;
  }
  if (finalKey === null) return null;

  const result: { band: number; count: number }[] = new Array(dentCount);
  let key: string | null = finalKey;
  for (let dent = dentCount - 1; dent >= 0; dent -= 1) {
    const entry: LayerEntry | undefined = key === null ? undefined : layers[dent].get(key);
    if (!entry) return null;
    result[dent] = { band: entry.band, count: entry.count };
    key = entry.back;
  }
  return result;
}

function infeasible(reason: string): ReedInfeasible {
  return { feasible: false, reason };
}

/**
 * 为当前录入排一份分筘单。
 *
 * 输入不合法（根数/末齿越界等）或任何实穿与规则冲突时返回无解；
 * 调用方应原样保留所有录入，包括实穿。
 */
export function planReed(
  dentCount: number,
  bands: ReedBand[],
  actual: ReedActualMap,
): ReedResult {
  if (!Number.isInteger(dentCount) || dentCount < MIN_DENTS || dentCount > MAX_DENTS) {
    return infeasible(`筘齿数须为 ${MIN_DENTS}–${MAX_DENTS} 的整数。`);
  }
  if (bands.length === 0) {
    return infeasible('尚未录入色带，请先依次录入各道色带的经纱根数与预定末齿号。');
  }
  if (bands.length > MAX_BANDS) {
    return infeasible(`色带道数最多 ${MAX_BANDS} 道。`);
  }
  if (bands.length > dentCount) {
    return infeasible('色带道数多于筘齿数；每道色带至少要占一齿。');
  }

  let totalThreads = 0;
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i];
    if (
      !Number.isInteger(band.threads) ||
      band.threads < MIN_BAND_THREADS ||
      band.threads > MAX_BAND_THREADS
    ) {
      return infeasible(`第 ${i + 1} 道色带的经纱根数须为 ${MIN_BAND_THREADS}–${MAX_BAND_THREADS} 的整数。`);
    }
    if (
      !Number.isInteger(band.plannedEnd) ||
      band.plannedEnd < 1 ||
      band.plannedEnd > dentCount
    ) {
      return infeasible(`第 ${i + 1} 道色带的预定末齿号须在 1–${dentCount} 之间。`);
    }
    totalThreads += band.threads;
  }

  if (totalThreads < dentCount) {
    return infeasible(
      `经纱总根数 ${totalThreads} 少于筘齿数 ${dentCount}；每齿至少穿 1 根，无法每齿都穿。`,
    );
  }
  if (totalThreads > dentCount * MAX_DENT_THREADS) {
    return infeasible(
      `经纱总根数 ${totalThreads} 超过筘齿数 × 3（${dentCount * MAX_DENT_THREADS}）；每齿最多穿 3 根。`,
    );
  }

  const fixed: ReedActualMap = Array.from({ length: dentCount }, (_, dent) => actual[dent] ?? null);
  for (let dent = 0; dent < dentCount; dent += 1) {
    const entry = fixed[dent];
    if (!entry) continue;
    if (
      !Number.isInteger(entry.band) ||
      entry.band < 1 ||
      entry.band > bands.length ||
      !Number.isInteger(entry.count) ||
      entry.count < MIN_DENT_THREADS ||
      entry.count > MAX_DENT_THREADS
    ) {
      return infeasible(`齿 ${dent + 1} 的实穿登记与当前色带/根数范围不符，请先更正。`);
    }
  }

  // 偏差上限最大不会超过 dentCount - 1；先用最宽松的上限判断整体是否有解。
  const unconstrained = solveWithDeviation(dentCount, bands, fixed, dentCount);
  if (!unconstrained) {
    return infeasible(
      '在现有实穿、各带根数与带序下，找不到满足“每齿 1～3 根、相邻齿差 ≤ 1、各带依次穿足”的排法。',
    );
  }

  let low = 0;
  let high = dentCount;
  let best = unconstrained;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = solveWithDeviation(dentCount, bands, fixed, mid);
    if (candidate) {
      best = candidate;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  const bandEnds = new Array<number>(bands.length).fill(0);
  for (let dent = 0; dent < dentCount; dent += 1) {
    bandEnds[best[dent].band] = dent + 1;
  }
  const deviations = bandEnds.map((end, band) => Math.abs(end - bands[band].plannedEnd));
  const maxDeviation = deviations.length === 0 ? 0 : Math.max(...deviations);

  const dents: ReedDentPlan[] = best.map((entry, dent) => ({
    band: entry.band + 1,
    count: entry.count,
    actual: fixed[dent] !== null,
  }));

  return {
    feasible: true,
    dents,
    bandEnds,
    deviations,
    maxDeviation,
  };
}

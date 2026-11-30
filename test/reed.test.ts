import { describe, expect, it } from 'vitest';
import {
  MAX_DENTS,
  planReed,
  type ReedActual,
  type ReedActualMap,
  type ReedBand,
  type ReedPlan,
  type ReedResult,
} from '../src/loom/reed';

function actualMap(dentCount: number, entries: Record<number, ReedActual>): ReedActualMap {
  return Array.from({ length: dentCount }, (_, i) => entries[i + 1] ?? null);
}

function expectValidPlan(result: ReedResult, dentCount: number, bands: ReedBand[], actual: ReedActualMap): asserts result is ReedPlan {
  expect(result.feasible).toBe(true);
  if (!result.feasible) return;
  expect(result.dents).toHaveLength(dentCount);

  // 每齿 1～3 根、相邻齿差 ≤ 1
  result.dents.forEach((dent, i) => {
    expect(dent.band).toBeGreaterThanOrEqual(1);
    expect(dent.band).toBeLessThanOrEqual(bands.length);
    expect(dent.count).toBeGreaterThanOrEqual(1);
    expect(dent.count).toBeLessThanOrEqual(3);
    if (i > 0) expect(Math.abs(dent.count - result.dents[i - 1].count)).toBeLessThanOrEqual(1);
  });

  // 实穿原样保留
  actual.forEach((entry, i) => {
    if (entry) {
      expect(result.dents[i].band).toBe(entry.band);
      expect(result.dents[i].count).toBe(entry.count);
      expect(result.dents[i].actual).toBe(true);
    } else {
      expect(result.dents[i].actual).toBe(false);
    }
  });

  // 各带依次连续、穿足根数
  const seen = new Set<number>();
  let current = 0;
  const sums = new Array(bands.length).fill(0);
  const ends = new Array(bands.length).fill(0);
  result.dents.forEach((dent, i) => {
    const bandIndex = dent.band - 1;
    if (bandIndex !== current) {
      expect(bandIndex).toBe(current + 1);
      expect(sums[current]).toBe(bands[current].threads);
      current = bandIndex;
    }
    seen.add(bandIndex);
    sums[bandIndex] += dent.count;
    ends[bandIndex] = i + 1;
  });
  expect(seen.size).toBe(bands.length);
  bands.forEach((band, i) => {
    expect(sums[i]).toBe(band.threads);
    expect(result.bandEnds[i]).toBe(ends[i]);
  });

  // 偏差统计自洽
  const devs = bands.map((band, i) => Math.abs(ends[i] - band.plannedEnd));
  expect(result.deviations).toEqual(devs);
  expect(result.maxDeviation).toBe(Math.max(0, ...devs));
}

/** 暴力枚举小规模全部合法排单，返回最小可能的最大绝对偏差；无解返回 null。 */
function bruteMinMaxDeviation(
  dentCount: number,
  bands: ReedBand[],
  actual: ReedActualMap,
): number | null {
  const bandCount = bands.length;
  if (bandCount === 0 || bandCount > dentCount) return null;
  let best: number | null = null;

  const counts = new Array(dentCount).fill(0);
  const assign = (dent: number): void => {
    if (dent === dentCount) {
      // 枚举带边界与总根数约束
      for (let mask = 0; mask < 1 << Math.max(0, dentCount - 1); mask += 1) {
        let boundaries = 0;
        for (let i = 0; i < dentCount - 1; i += 1) if (mask & (1 << i)) boundaries += 1;
        if (boundaries !== bandCount - 1) continue;

        const bandOf: number[] = [];
        let band = 0;
        for (let i = 0; i < dentCount; i += 1) {
          if (i > 0 && mask & (1 << (i - 1))) band += 1;
          bandOf.push(band);
        }

        const sums = new Array(bandCount).fill(0);
        const ends = new Array(bandCount).fill(0);
        let ok = true;
        for (let i = 0; i < dentCount; i += 1) {
          const a = actual[i];
          if (a && (a.band !== bandOf[i] + 1 || a.count !== counts[i])) {
            ok = false;
            break;
          }
          sums[bandOf[i]] += counts[i];
          ends[bandOf[i]] = i + 1;
        }
        if (!ok) continue;
        for (let b = 0; b < bandCount; b += 1) {
          if (sums[b] !== bands[b].threads) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;

        let dev = 0;
        for (let b = 0; b < bandCount; b += 1) {
          dev = Math.max(dev, Math.abs(ends[b] - bands[b].plannedEnd));
        }
        if (best === null || dev < best) best = dev;
      }
      return;
    }
    for (let c = 1; c <= 3; c += 1) {
      if (dent > 0 && Math.abs(c - counts[dent - 1]) > 1) continue;
      counts[dent] = c;
      assign(dent + 1);
    }
  };
  assign(0);
  return best;
}

describe('planReed：基本排单规则', () => {
  it('一道色带、无实穿：逐齿 1 根，末齿与预定一致', () => {
    const result = planReed(8, [{ threads: 8, plannedEnd: 8 }], actualMap(8, {}));
    expectValidPlan(result, 8, [{ threads: 8, plannedEnd: 8 }], actualMap(8, {}));
    if (result.feasible) {
      expect(result.dents.every((d) => d.count === 1)).toBe(true);
      expect(result.maxDeviation).toBe(0);
    }
  });

  it('两道色带按录入顺序连续占用筘齿', () => {
    const bands: ReedBand[] = [
      { threads: 6, plannedEnd: 4 },
      { threads: 6, plannedEnd: 8 },
    ];
    const actual = actualMap(8, {});
    const result = planReed(8, bands, actual);
    expectValidPlan(result, 8, bands, actual);
    if (result.feasible) {
      expect(result.dents.slice(0, 4).every((d) => d.band === 1)).toBe(true);
      expect(result.dents.slice(4).every((d) => d.band === 2)).toBe(true);
      expect(result.maxDeviation).toBe(0);
    }
  });

  it('实穿全部保留，且未穿处由排单补足', () => {
    const bands: ReedBand[] = [
      { threads: 5, plannedEnd: 3 },
      { threads: 5, plannedEnd: 6 },
    ];
    const actual = actualMap(6, {
      1: { band: 1, count: 2 },
      3: { band: 1, count: 1 },
      6: { band: 2, count: 2 },
    });
    const result = planReed(6, bands, actual);
    expectValidPlan(result, 6, bands, actual);
    if (result.feasible) {
      expect(result.dents[0]).toEqual({ band: 1, count: 2, actual: true });
      expect(result.dents[2]).toEqual({ band: 1, count: 1, actual: true });
      expect(result.dents[5]).toEqual({ band: 2, count: 2, actual: true });
    }
  });

  it('实穿与相邻差规则冲突时无解，但不影响录入（纯函数）', () => {
    const bands: ReedBand[] = [
      { threads: 5, plannedEnd: 3 },
      { threads: 5, plannedEnd: 6 },
    ];
    // 齿 1 穿 3 根、齿 2 穿 1 根：差 2，必然无解
    const actual = actualMap(6, {
      1: { band: 1, count: 3 },
      2: { band: 1, count: 1 },
    });
    const result = planReed(6, bands, actual);
    expect(result.feasible).toBe(false);
    expect(actual[0]).toEqual({ band: 1, count: 3 });
    expect(actual[1]).toEqual({ band: 1, count: 1 });
  });

  it('实穿使前一道带未穿足就换带时无解', () => {
    const bands: ReedBand[] = [
      { threads: 6, plannedEnd: 3 },
      { threads: 6, plannedEnd: 6 },
    ];
    // 齿 1 已穿带 1 的 1 根，齿 2 却登记为带 2 → 带 1 无法穿足
    const actual = actualMap(6, {
      1: { band: 1, count: 1 },
      2: { band: 2, count: 1 },
    });
    expect(planReed(6, bands, actual).feasible).toBe(false);
  });

  it('实穿使某道带无法在可用齿内穿足时无解', () => {
    // 带 1 需要 10 根，最多 3 根/齿；2 齿最多 6 根
    const bands: ReedBand[] = [
      { threads: 10, plannedEnd: 1 },
      { threads: 1, plannedEnd: 3 },
    ];
    expect(planReed(3, bands, actualMap(3, {})).feasible).toBe(false);
  });

  it('无实穿时目标偏差最小化：择近而非机械按根数', () => {
    // 8 齿、两道带各 8 根（各 4 齿为 1 根/齿时可自由调），目标末齿 5 和 8
    const bands: ReedBand[] = [
      { threads: 6, plannedEnd: 5 },
      { threads: 6, plannedEnd: 8 },
    ];
    const actual = actualMap(8, {});
    const result = planReed(8, bands, actual);
    expectValidPlan(result, 8, bands, actual);
    if (result.feasible) {
      expect(result.maxDeviation).toBe(0);
      expect(result.bandEnds).toEqual([5, 8]);
    }
  });

  it('最小最大偏差可以非零：首带预定末齿 1，但 5 根至少占两齿', () => {
    const bands: ReedBand[] = [
      { threads: 5, plannedEnd: 1 },
      { threads: 3, plannedEnd: 4 },
    ];
    const actual = actualMap(4, {});
    const result = planReed(4, bands, actual);
    expectValidPlan(result, 4, bands, actual);
    if (result.feasible) {
      expect(result.bandEnds).toEqual([2, 4]);
      expect(result.maxDeviation).toBe(1);
    }
  });
});

describe('planReed：与暴力枚举对拍', () => {
  let seed = 20261130;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  it('小规模随机场景的最小最大偏差与暴力枚举一致', () => {
    for (let round = 0; round < 250; round += 1) {
      const dentCount = 2 + Math.floor(rand() * 5); // 2..6
      const bandCount = 1 + Math.floor(rand() * Math.min(3, dentCount));
      // 随机各带根数，保证总根数落在可行区间时更有意义
      const bands: ReedBand[] = Array.from({ length: bandCount }, () => ({
        threads: 1 + Math.floor(rand() * (dentCount * 2)),
        plannedEnd: 1 + Math.floor(rand() * dentCount),
      }));
      const actual: ReedActualMap = Array.from({ length: dentCount }, () => null);
      for (let dent = 0; dent < dentCount; dent += 1) {
        if (rand() < 0.2) {
          actual[dent] = {
            band: 1 + Math.floor(rand() * bandCount),
            count: 1 + Math.floor(rand() * 3),
          };
        }
      }
      const brute = bruteMinMaxDeviation(dentCount, bands, actual);
      const result = planReed(dentCount, bands, actual);
      if (brute === null) {
        expect(result.feasible).toBe(false);
      } else {
        expectValidPlan(result, dentCount, bands, actual);
        if (result.feasible) expect(result.maxDeviation).toBe(brute);
      }
    }
  });
});

describe('planReed：边界与非法录入', () => {
  it('最多 48 齿', () => {
    expect(planReed(MAX_DENTS, [{ threads: 48, plannedEnd: 48 }], actualMap(MAX_DENTS, {})).feasible).toBe(true);
    expect(planReed(MAX_DENTS + 1, [{ threads: 48, plannedEnd: 48 }], actualMap(MAX_DENTS + 1, {})).feasible).toBe(false);
  });

  it('总根数少于齿数或多于 3 倍齿数时无解', () => {
    expect(planReed(4, [{ threads: 3, plannedEnd: 4 }], actualMap(4, {})).feasible).toBe(false);
    expect(planReed(2, [{ threads: 7, plannedEnd: 2 }], actualMap(2, {})).feasible).toBe(false);
  });

  it('未录入色带时无解', () => {
    expect(planReed(4, [], actualMap(4, {})).feasible).toBe(false);
  });

  it('实穿色带/根数越界时无解', () => {
    const actual = actualMap(4, { 1: { band: 3, count: 1 } });
    expect(planReed(4, [{ threads: 4, plannedEnd: 4 }], actual).feasible).toBe(false);
    const badCount = actualMap(4, { 1: { band: 1, count: 4 } });
    expect(planReed(4, [{ threads: 4, plannedEnd: 4 }], badCount).feasible).toBe(false);
  });

  it('两端先穿再排：实穿集中在两头时仍须逐齿穿满', () => {
    const bands: ReedBand[] = [
      { threads: 9, plannedEnd: 5 },
      { threads: 9, plannedEnd: 10 },
    ];
    const actual = actualMap(10, {
      1: { band: 1, count: 2 },
      2: { band: 1, count: 2 },
      9: { band: 2, count: 2 },
      10: { band: 2, count: 2 },
    });
    const result = planReed(10, bands, actual);
    expectValidPlan(result, 10, bands, actual);
    if (result.feasible) {
      expect(result.dents.every((d) => d.count >= 1 && d.count <= 3)).toBe(true);
      expect(result.dents[0].actual).toBe(true);
      expect(result.dents[9].actual).toBe(true);
    }
  });
});

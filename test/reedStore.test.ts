import { describe, expect, it } from 'vitest';
import { Store, createInitialState, loadState, reducer } from '../src/loom/store';
import { planReed, type ReedPlan, type ReedResult } from '../src/loom/reed';

function freshStore(): Store {
  return new Store(createInitialState());
}

const planPlaceholder: ReedResult = { feasible: false, reason: '占位' };

describe('分筘录入：齿数、色带与实穿', () => {
  it('筘齿数限制 1–48，并同步实穿数组长度', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 48 });
    expect(store.getState().reed.dentCount).toBe(48);
    expect(store.getState().reed.actual).toHaveLength(48);
    store.dispatch({ type: 'setDentCount', count: 99 });
    expect(store.getState().reed.dentCount).toBe(48);
    store.dispatch({ type: 'setDentCount', count: 0 });
    expect(store.getState().reed.dentCount).toBe(1);
    expect(store.getState().reed.actual).toHaveLength(1);
  });

  it('缩短筘齿数会裁掉越界实穿，并把预定末齿号收进范围', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 10 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    store.dispatch({ type: 'setBandPlannedEnd', band: 0, plannedEnd: 9 });
    store.dispatch({ type: 'setDentActual', dent: 9, band: 1, count: 2 });
    store.dispatch({ type: 'setDentCount', count: 6 });
    expect(store.getState().reed.dentCount).toBe(6);
    expect(store.getState().reed.actual).toHaveLength(6);
    expect(store.getState().reed.bands[0].plannedEnd).toBe(6);
  });

  it('增减色带：新增带补默认值，撤销带会清掉指向它的实穿', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 6 });
    store.dispatch({ type: 'setBandCount', count: 2 });
    expect(store.getState().reed.bands).toEqual([
      { threads: 1, plannedEnd: 1 },
      { threads: 1, plannedEnd: 2 },
    ]);
    store.dispatch({ type: 'setDentActual', dent: 0, band: 2, count: 3 });
    expect(store.getState().reed.actual[0]).toEqual({ band: 2, count: 3 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    expect(store.getState().reed.bands).toHaveLength(1);
    expect(store.getState().reed.actual[0]).toBeNull();
  });

  it('色带道数不超过筘齿数，也最多 48 道', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 3 });
    store.dispatch({ type: 'setBandCount', count: 99 });
    expect(store.getState().reed.bands).toHaveLength(3);
  });

  it('根数与预定末齿号被夹到合法范围', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 8 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    store.dispatch({ type: 'setBandThreads', band: 0, threads: 0 });
    expect(store.getState().reed.bands[0].threads).toBe(1);
    store.dispatch({ type: 'setBandThreads', band: 0, threads: 9999 });
    expect(store.getState().reed.bands[0].threads).toBe(48 * 3);
    store.dispatch({ type: 'setBandPlannedEnd', band: 0, plannedEnd: 99 });
    expect(store.getState().reed.bands[0].plannedEnd).toBe(8);
    store.dispatch({ type: 'setBandPlannedEnd', band: 0, plannedEnd: -2 });
    expect(store.getState().reed.bands[0].plannedEnd).toBe(1);
  });

  it('任意齿都可登记、更正实穿，也可清除', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 4 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    store.dispatch({ type: 'setDentActual', dent: 3, band: 1, count: 1 });
    expect(store.getState().reed.actual[3]).toEqual({ band: 1, count: 1 });
    store.dispatch({ type: 'setDentActual', dent: 3, band: 1, count: 3 });
    expect(store.getState().reed.actual[3]).toEqual({ band: 1, count: 3 });
    store.dispatch({ type: 'clearDentActual', dent: 3 });
    expect(store.getState().reed.actual[3]).toBeNull();
  });

  it('实穿色带越界或齿号越界的 action 被忽略', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 4 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    const before = store.getState();
    store.dispatch({ type: 'setDentActual', dent: 0, band: 2, count: 1 });
    store.dispatch({ type: 'setDentActual', dent: 9, band: 1, count: 1 });
    expect(store.getState()).toBe(before);
  });
});

describe('分筘单失效规则', () => {
  it('排单后任一录入改变都撤下旧单', () => {
    const store = freshStore();
    const changes: Parameters<Store['dispatch']>[0][] = [
      { type: 'setDentCount', count: 9 },
      { type: 'setBandCount', count: 1 },
      { type: 'setBandThreads', band: 0, threads: 2 },
      { type: 'setBandPlannedEnd', band: 0, plannedEnd: 2 },
      { type: 'setDentActual', dent: 0, band: 1, count: 2 },
      { type: 'clearDentActual', dent: 0 },
    ];
    store.dispatch({ type: 'setDentCount', count: 9 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    for (const action of changes) {
      store.dispatch({ type: 'setReedPlan', plan: planPlaceholder });
      expect(store.getState().reed.plan).toEqual(planPlaceholder);
      store.dispatch(action);
      expect(store.getState().reed.plan).toBeNull();
    }
  });

  it('收起分筘单只清结果，不动录入', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 5 });
    store.dispatch({ type: 'setBandCount', count: 1 });
    store.dispatch({ type: 'setBandThreads', band: 0, threads: 5 });
    store.dispatch({ type: 'setReedPlan', plan: planPlaceholder });
    store.dispatch({ type: 'dismissReedPlan' });
    expect(store.getState().reed.plan).toBeNull();
    expect(store.getState().reed.dentCount).toBe(5);
    expect(store.getState().reed.bands).toEqual([{ threads: 5, plannedEnd: 1 }]);
  });

  it('排单不修改任何录入；无解时也保留实穿', () => {
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 4 });
    store.dispatch({ type: 'setBandCount', count: 2 });
    // 总根数 13 超过 4 齿 × 3 根的上限，必然无解
    store.dispatch({ type: 'setBandThreads', band: 0, threads: 10 });
    store.dispatch({ type: 'setBandThreads', band: 1, threads: 3 });
    store.dispatch({ type: 'setDentActual', dent: 0, band: 1, count: 3 });
    const before = store.getState().reed;
    const result = planReed(before.dentCount, before.bands, before.actual);
    expect(result.feasible).toBe(false);
    store.dispatch({ type: 'setReedPlan', plan: result });
    expect(store.getState().reed.actual).toEqual(before.actual);
    expect(store.getState().reed.bands).toEqual(before.bands);
  });

  it('纹板/踏板/进度变化不影响分筘单结果（两个分区互不干扰）', () => {
    const store = freshStore();
    store.dispatch({ type: 'setReedPlan', plan: planPlaceholder });
    store.dispatch({ type: 'togglePickShaft', pick: 0, shaftBit: 0 });
    expect(store.getState().reed.plan).toEqual(planPlaceholder);
    store.dispatch({ type: 'advance' });
    expect(store.getState().reed.plan).toEqual(planPlaceholder);
  });
});

describe('分筘录入持久化', () => {
  it('刷新后恢复齿数、色带与全部实穿，但不恢复旧单', () => {
    localStorage.clear();
    const store = freshStore();
    store.dispatch({ type: 'setDentCount', count: 6 });
    store.dispatch({ type: 'setBandCount', count: 2 });
    store.dispatch({ type: 'setBandThreads', band: 0, threads: 4 });
    store.dispatch({ type: 'setBandPlannedEnd', band: 0, plannedEnd: 3 });
    store.dispatch({ type: 'setBandThreads', band: 1, threads: 3 });
    store.dispatch({ type: 'setBandPlannedEnd', band: 1, plannedEnd: 6 });
    store.dispatch({ type: 'setDentActual', dent: 0, band: 1, count: 2 });
    store.dispatch({ type: 'setDentActual', dent: 5, band: 2, count: 1 });
    const plan = planReed(6, store.getState().reed.bands, store.getState().reed.actual);
    expect(plan.feasible).toBe(true);
    store.dispatch({ type: 'setReedPlan', plan });

    const reloaded = loadState();
    expect(reloaded.reed.dentCount).toBe(6);
    expect(reloaded.reed.bands).toEqual([
      { threads: 4, plannedEnd: 3 },
      { threads: 3, plannedEnd: 6 },
    ]);
    expect(reloaded.reed.actual[0]).toEqual({ band: 1, count: 2 });
    expect(reloaded.reed.actual[5]).toEqual({ band: 2, count: 1 });
    expect(reloaded.reed.actual[2]).toBeNull();
    expect(reloaded.reed.plan).toBeNull();

    // 恢复后重排仍能得到原来的结论
    const replanned = planReed(
      reloaded.reed.dentCount,
      reloaded.reed.bands,
      reloaded.reed.actual,
    ) as ReedPlan;
    expect(replanned.feasible).toBe(true);
    if (replanned.feasible) {
      expect(replanned.dents[0]).toEqual({ band: 1, count: 2, actual: true });
      expect(replanned.dents[5]).toEqual({ band: 2, count: 1, actual: true });
    }
  });

  it('旧版本存档（无分筘字段）按初始分筘状态载入', () => {
    localStorage.clear();
    localStorage.setItem(
      'four-shaft-loom-state-v1',
      JSON.stringify({ picks: [1], pickCount: 1, tieUp: { treadles: [] }, wovenCount: 0 }),
    );
    const loaded = loadState();
    expect(loaded.pickCount).toBe(1);
    expect(loaded.reed.dentCount).toBe(createInitialState().reed.dentCount);
    expect(loaded.reed.bands).toEqual([]);
  });

  it('全部重置会清空分筘录入与结果', () => {
    const store = freshStore();
    store.dispatch({ type: 'setBandCount', count: 2 });
    store.dispatch({ type: 'setReedPlan', plan: planPlaceholder });
    const next = reducer(store.getState(), { type: 'resetAll' });
    expect(next.reed).toEqual(createInitialState().reed);
  });
});

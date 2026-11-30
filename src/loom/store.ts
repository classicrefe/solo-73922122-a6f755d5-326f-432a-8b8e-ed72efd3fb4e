/**
 * 页面状态管理：纯 reducer + 订阅，不依赖前端框架。
 *
 * 关键规则：实绑、锁定或织造进度任一变化，立即撤下旧的改绑清单，
 * 只保留当前重算后的结果（这里体现为 plan 被清空并标记需要重新计算）。
 */
import {
  MAX_PICKS,
  MIN_PICKS,
  TREADLE_COUNT,
  type RetieResult,
  type TieUp,
} from './core';
import {
  MAX_BAND_THREADS,
  MAX_BANDS,
  MAX_DENT_THREADS,
  MAX_DENTS,
  MIN_BAND_THREADS,
  MIN_DENT_THREADS,
  MIN_DENTS,
  createInitialReedState,
  type ReedActual,
  type ReedBand,
  type ReedResult,
  type ReedState,
} from './reed';

export interface LoomState {
  /** 每纬要求提起的综框掩码；始终等长于 pickCount，0 表示尚未选框（非法纹板） */
  picks: number[];
  pickCount: number;
  tieUp: TieUp;
  /** 已报完的纬数；下一纬索引为 wovenCount */
  wovenCount: number;
  /** 最近一次计算出的改绑清单；null 表示当前没有可显示的清单 */
  plan: RetieResult | null;
  /** 分筘单（筘齿排单）的录入与最近一次结果 */
  reed: ReedState;
}

const STORAGE_KEY = 'four-shaft-loom-state-v1';

export function createInitialState(): LoomState {
  const treadles = Array.from({ length: TREADLE_COUNT }, () => ({
    mask: 0,
    locked: false,
  }));
  return {
    picks: [0, 0, 0, 0],
    pickCount: 4,
    tieUp: { treadles },
    wovenCount: 0,
    plan: null,
    reed: createInitialReedState(),
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function loadReedState(parsed: unknown, fallback: ReedState): ReedState {
  if (!parsed || typeof parsed !== 'object') return fallback;
  const raw = parsed as Partial<ReedState>;
  const dentCount = clampInt(raw.dentCount, MIN_DENTS, MAX_DENTS, fallback.dentCount);

  const bands: ReedBand[] = [];
  if (Array.isArray(raw.bands)) {
    for (const entry of raw.bands.slice(0, MAX_BANDS)) {
      const b = entry as Partial<ReedBand> | null;
      bands.push({
        threads: clampInt(b?.threads, MIN_BAND_THREADS, MAX_BAND_THREADS, 1),
        plannedEnd: clampInt(b?.plannedEnd, 1, dentCount, dentCount),
      });
    }
  }

  const actual = Array.from({ length: dentCount }, (_, dent): ReedActual | null => {
    const entry = Array.isArray(raw.actual) ? raw.actual[dent] : null;
    if (!entry || typeof entry !== 'object') return null;
    const a = entry as Partial<ReedActual>;
    return {
      band: clampInt(a.band, 1, MAX_BANDS, 1),
      count: clampInt(a.count, MIN_DENT_THREADS, MAX_DENT_THREADS, 1),
    };
  });

  return { dentCount, bands, actual, plan: null };
}

export function loadState(): LoomState {
  const fallback = createInitialState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LoomState>;
    if (
      !Array.isArray(parsed.picks) ||
      typeof parsed.pickCount !== 'number' ||
      !parsed.tieUp ||
      !Array.isArray(parsed.tieUp.treadles) ||
      typeof parsed.wovenCount !== 'number'
    ) {
      return fallback;
    }
    const pickCount = Math.min(
      MAX_PICKS,
      Math.max(MIN_PICKS, Math.trunc(parsed.pickCount)),
    );
    const picks = Array.from({ length: pickCount }, (_, i) => {
      const v = Number(parsed.picks?.[i]);
      return Number.isInteger(v) && v >= 0 && v <= 15 ? v : 0;
    });
    const treadles = Array.from({ length: TREADLE_COUNT }, (_, i) => {
      const t = parsed.tieUp?.treadles[i];
      const mask = t && Number.isInteger(t.mask) && t.mask >= 0 && t.mask <= 15
        ? t.mask
        : 0;
      return { mask, locked: Boolean(t?.locked) };
    });
    const wovenCount = Math.min(pickCount, Math.max(0, Math.trunc(parsed.wovenCount)));
    return {
      picks,
      pickCount,
      tieUp: { treadles },
      wovenCount,
      plan: null, // 持久化不保存清单，刷新后要求显式重算
      reed: loadReedState(parsed.reed, fallback.reed),
    };
  } catch {
    return fallback;
  }
}

function saveState(state: LoomState): void {
  try {
    const { plan: _plan, reed, ...persisted } = state;
    const { plan: _reedPlan, ...reedPersisted } = reed;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...persisted, reed: reedPersisted }));
  } catch {
    // 隐私模式等场景下持久化失败不影响功能
  }
}

export type Action =
  | { type: 'setPickCount'; count: number }
  | { type: 'togglePickShaft'; pick: number; shaftBit: number }
  | { type: 'toggleTreadleShaft'; treadle: number; shaftBit: number }
  | { type: 'toggleTreadleLock'; treadle: number }
  | { type: 'advance' }
  | { type: 'undo' }
  | { type: 'resetProgress' }
  | { type: 'setPlan'; plan: RetieResult }
  | { type: 'dismissPlan' }
  | { type: 'setDentCount'; count: number }
  | { type: 'setBandCount'; count: number }
  | { type: 'setBandThreads'; band: number; threads: number }
  | { type: 'setBandPlannedEnd'; band: number; plannedEnd: number }
  | { type: 'setDentActual'; dent: number; band: number; count: number }
  | { type: 'clearDentActual'; dent: number }
  | { type: 'setReedPlan'; plan: ReedResult }
  | { type: 'dismissReedPlan' }
  | { type: 'resetReed' }
  | { type: 'resetAll' };

/** 分筘录入任一变化都要撤下旧单：只更新 reed，并把 plan 置空。 */
function withReed(state: LoomState, next: ReedState): LoomState {
  return { ...state, reed: { ...next, plan: null } };
}

function clampDentCount(count: number): number {
  return clampInt(count, MIN_DENTS, MAX_DENTS, MIN_DENTS);
}

function clampBandThreads(threads: number): number {
  return clampInt(threads, MIN_BAND_THREADS, MAX_BAND_THREADS, MIN_BAND_THREADS);
}

function clampDentThreads(count: number): number {
  return clampInt(count, MIN_DENT_THREADS, MAX_DENT_THREADS, MIN_DENT_THREADS);
}

function reedReducer(state: LoomState, action: Action): LoomState {
  const reed = state.reed;
  switch (action.type) {
    case 'setDentCount': {
      const count = clampDentCount(action.count);
      const actual = Array.from({ length: count }, (_, dent) => reed.actual[dent] ?? null);
      const bands = reed.bands.map((b) => ({
        ...b,
        plannedEnd: Math.min(b.plannedEnd, count),
      }));
      return withReed(state, { ...reed, dentCount: count, actual, bands });
    }
    case 'setBandCount': {
      const count = clampInt(action.count, 0, Math.min(MAX_BANDS, reed.dentCount), 0);
      let bands = reed.bands.slice(0, count);
      while (bands.length < count) {
        bands = [
          ...bands,
          {
            threads: 1,
            plannedEnd: Math.min(reed.dentCount, bands.length + 1),
          },
        ];
      }
      const keptBands = bands.length;
      const actual = reed.actual.map((a) =>
        a && a.band > keptBands ? null : a,
      );
      return withReed(state, { ...reed, bands, actual });
    }
    case 'setBandThreads': {
      if (action.band < 0 || action.band >= reed.bands.length) return state;
      const bands = reed.bands.map((b, i) =>
        i === action.band ? { ...b, threads: clampBandThreads(action.threads) } : b,
      );
      return withReed(state, { ...reed, bands });
    }
    case 'setBandPlannedEnd': {
      if (action.band < 0 || action.band >= reed.bands.length) return state;
      const plannedEnd = clampInt(action.plannedEnd, 1, reed.dentCount, 1);
      const bands = reed.bands.map((b, i) =>
        i === action.band ? { ...b, plannedEnd } : b,
      );
      return withReed(state, { ...reed, bands });
    }
    case 'setDentActual': {
      if (action.dent < 0 || action.dent >= reed.dentCount) return state;
      if (action.band < 1 || action.band > reed.bands.length) return state;
      const actual = reed.actual.slice();
      actual[action.dent] = { band: action.band, count: clampDentThreads(action.count) };
      return withReed(state, { ...reed, actual });
    }
    case 'clearDentActual': {
      if (action.dent < 0 || action.dent >= reed.dentCount) return state;
      const actual = reed.actual.slice();
      actual[action.dent] = null;
      return withReed(state, { ...reed, actual });
    }
    case 'setReedPlan':
      return { ...state, reed: { ...reed, plan: action.plan } };
    case 'dismissReedPlan':
      return { ...state, reed: { ...reed, plan: null } };
    case 'resetReed':
      return { ...state, reed: createInitialReedState() };
    default:
      return state;
  }
}

export function reducer(state: LoomState, action: Action): LoomState {
  switch (action.type) {
    case 'setDentCount':
    case 'setBandCount':
    case 'setBandThreads':
    case 'setBandPlannedEnd':
    case 'setDentActual':
    case 'clearDentActual':
    case 'setReedPlan':
    case 'dismissReedPlan':
    case 'resetReed':
      return reedReducer(state, action);
    case 'setPickCount': {
      const count = Math.min(
        MAX_PICKS,
        Math.max(MIN_PICKS, Math.trunc(action.count) || MIN_PICKS),
      );
      const picks = Array.from({ length: count }, (_, i) => state.picks[i] ?? 0);
      const wovenCount = Math.min(state.wovenCount, count);
      return { ...state, picks, pickCount: count, wovenCount, plan: null };
    }
    case 'togglePickShaft': {
      if (action.pick < 0 || action.pick >= state.pickCount) return state;
      const picks = state.picks.slice();
      picks[action.pick] ^= 1 << action.shaftBit;
      // 纹板变化等价于“实绑/进度上下文”变化：撤下旧清单
      return { ...state, picks, plan: null };
    }
    case 'toggleTreadleShaft': {
      const treadles = state.tieUp.treadles.map((t, i) =>
        i === action.treadle ? { ...t, mask: t.mask ^ (1 << action.shaftBit) } : t,
      );
      return { ...state, tieUp: { treadles }, plan: null };
    }
    case 'toggleTreadleLock': {
      const treadles = state.tieUp.treadles.map((t, i) =>
        i === action.treadle ? { ...t, locked: !t.locked } : t,
      );
      return { ...state, tieUp: { treadles }, plan: null };
    }
    case 'advance': {
      if (state.wovenCount >= state.pickCount) return state;
      return { ...state, wovenCount: state.wovenCount + 1, plan: null };
    }
    case 'undo': {
      if (state.wovenCount === 0) return state;
      return { ...state, wovenCount: state.wovenCount - 1, plan: null };
    }
    case 'resetProgress': {
      if (state.wovenCount === 0) return state;
      return { ...state, wovenCount: 0, plan: null };
    }
    case 'setPlan':
      return { ...state, plan: action.plan };
    case 'dismissPlan':
      return { ...state, plan: null };
    case 'resetAll':
      return createInitialState();
    default:
      return state;
  }
}

export type Listener = (state: LoomState) => void;

export class Store {
  private state: LoomState;

  private listeners = new Set<Listener>();

  constructor(initial?: LoomState) {
    this.state = initial ?? loadState();
  }

  getState(): LoomState {
    return this.state;
  }

  dispatch(action: Action): void {
    const next = reducer(this.state, action);
    if (next === this.state) return;
    this.state = next;
    saveState(this.state);
    this.listeners.forEach((l) => l(this.state));
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

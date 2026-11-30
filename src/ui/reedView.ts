import { h, on } from './dom';
import { sectionCard } from './layout';
import type { Store, LoomState } from '../loom/store';
import {
  MAX_BAND_THREADS,
  MAX_DENT_THREADS,
  MAX_DENTS,
  MIN_BAND_THREADS,
  MIN_DENTS,
  MIN_DENT_THREADS,
  planReed,
  type ReedResult,
  type ReedState,
} from '../loom/reed';

/** 读取输入框的整数，非法时返回 null（由调用方决定是否忽略）。 */
function readInt(el: HTMLInputElement): number | null {
  const n = Number(el.value);
  if (el.value.trim() === '' || !Number.isFinite(n)) return null;
  return Math.trunc(n);
}

/** 色带序号徽标，颜色按带序循环，便于在齿表里辨认。 */
const BAND_TONES = ['tone-a', 'tone-b', 'tone-c', 'tone-d', 'tone-e', 'tone-f'];

function bandTone(band: number): string {
  return BAND_TONES[(band - 1) % BAND_TONES.length];
}

export function bandBadge(band: number): HTMLElement {
  return h('span', { class: `band-badge ${bandTone(band)}`, text: `带${band}` });
}

function dentCountCtl(store: Store, reed: ReedState): HTMLElement {
  const input = h('input', {
    class: 'num-input',
    type: 'number',
    min: String(MIN_DENTS),
    max: String(MAX_DENTS),
    step: '1',
    value: String(reed.dentCount),
    ariaLabel: '本幅连续筘齿数',
  }) as HTMLInputElement;
  on(input, 'change', () => {
    const n = readInt(input);
    store.dispatch({ type: 'setDentCount', count: n ?? reed.dentCount });
    input.value = String(store.getState().reed.dentCount);
  });
  return h('div', { class: 'count-ctl' },
    h('span', { class: 'count-label', text: `本幅连续筘齿数（${MIN_DENTS}–${MAX_DENTS}）` }),
    input,
    h('span', { class: 'muted small', text: '齿号从左往右 1、2、3 …' }),
  );
}

function renderBands(store: Store, reed: ReedState): HTMLElement {
  const maxBands = Math.min(reed.dentCount, MAX_DENTS);
  const rows = reed.bands.map((band, i) => {
    const threads = h('input', {
      class: 'num-input',
      type: 'number',
      min: String(MIN_BAND_THREADS),
      max: String(MAX_BAND_THREADS),
      step: '1',
      value: String(band.threads),
      ariaLabel: `第${i + 1}道色带经纱根数`,
    }) as HTMLInputElement;
    on(threads, 'change', () => {
      const n = readInt(threads);
      store.dispatch({ type: 'setBandThreads', band: i, threads: n ?? band.threads });
      threads.value = String(store.getState().reed.bands[i].threads);
    });

    const end = h('input', {
      class: 'num-input',
      type: 'number',
      min: '1',
      max: String(reed.dentCount),
      step: '1',
      value: String(band.plannedEnd),
      ariaLabel: `第${i + 1}道色带预定末齿号`,
    }) as HTMLInputElement;
    on(end, 'change', () => {
      const n = readInt(end);
      store.dispatch({ type: 'setBandPlannedEnd', band: i, plannedEnd: n ?? band.plannedEnd });
      end.value = String(store.getState().reed.bands[i].plannedEnd);
    });

    return h('div', { class: 'band-row' },
      h('div', { class: 'band-head' }, bandBadge(i + 1)),
      h('label', { class: 'band-field' },
        h('span', { text: '经纱根数' }),
        threads,
      ),
      h('label', { class: 'band-field' },
        h('span', { text: '预定末齿号' }),
        end,
      ),
    );
  });

  const addBtn = on(
    h('button', {
      class: 'btn',
      text: '＋ 增加一道色带',
      disabled: reed.bands.length >= maxBands,
      title: reed.bands.length >= maxBands
        ? `道数不能超过筘齿数（当前 ${reed.dentCount}），且最多 ${maxBands} 道`
        : '',
    }),
    'click',
    () => store.dispatch({ type: 'setBandCount', count: reed.bands.length + 1 }),
  );
  const removeBtn = on(
    h('button', {
      class: 'btn btn-ghost',
      text: '− 撤销最后一道',
      disabled: reed.bands.length === 0,
    }),
    'click',
    () => store.dispatch({ type: 'setBandCount', count: reed.bands.length - 1 }),
  );

  return h('div', { class: 'band-panel' },
    h('h3', { text: '顺次录入色带（从左往右）' }),
    rows.length === 0
      ? h('p', { class: 'muted small', text: '尚未录入色带。先增加一道，再填本带的经纱根数与预定末齿号。' })
      : h('div', { class: 'band-list' }, rows),
    h('div', { class: 'band-actions' }, addBtn, removeBtn),
    h('p', {
      class: 'muted small',
      text: `各带按录入顺序从左往右占用连续筘齿，共穿足登记根数；每齿穿同一道色带的 ${MIN_DENT_THREADS}～${MAX_DENT_THREADS} 根，相邻两齿最多差 1 根。`,
    }),
  );
}

function actualOptionLabel(band: number): string {
  return `带${band}`;
}

function renderDentTable(store: Store, reed: ReedState): HTMLElement {
  const bandCount = reed.bands.length;
  if (bandCount === 0) {
    return h('p', { class: 'muted small', text: '录入至少一道色带后，这里会逐齿列出排单与实穿登记。' });
  }

  const rows = Array.from({ length: reed.dentCount }, (_, dent) => {
    const actual = reed.actual[dent];
    const bandSelect = h('select', {
      class: 'dent-select',
      ariaLabel: `齿${dent + 1}实穿色带`,
    }) as HTMLSelectElement;
    bandSelect.appendChild(h('option', { value: '', text: '—' }));
    for (let band = 1; band <= bandCount; band += 1) {
      bandSelect.appendChild(h('option', { value: String(band), text: actualOptionLabel(band) }));
    }
    bandSelect.value = actual ? String(actual.band) : '';
    on(bandSelect, 'change', () => {
      const band = Number(bandSelect.value);
      if (!band) {
        if (actual) store.dispatch({ type: 'clearDentActual', dent });
        return;
      }
      store.dispatch({
        type: 'setDentActual',
        dent,
        band,
        count: actual?.count ?? MIN_DENT_THREADS,
      });
    });

    const countSelect = h('select', {
      class: 'dent-select narrow',
      ariaLabel: `齿${dent + 1}实穿根数`,
      disabled: !actual,
    }) as HTMLSelectElement;
    for (let c = MIN_DENT_THREADS; c <= MAX_DENT_THREADS; c += 1) {
      countSelect.appendChild(h('option', { value: String(c), text: `${c} 根` }));
    }
    countSelect.value = String(actual?.count ?? MIN_DENT_THREADS);
    on(countSelect, 'change', () => {
      if (!actual) return;
      store.dispatch({
        type: 'setDentActual',
        dent,
        band: actual.band,
        count: Number(countSelect.value),
      });
    });

    const clearBtn = on(
      h('button', {
        class: 'btn btn-ghost tiny',
        text: '清除',
        disabled: !actual,
        title: '清除本齿实穿登记',
      }),
      'click',
      () => store.dispatch({ type: 'clearDentActual', dent }),
    );

    return h('tr', { class: actual ? 'dent-row has-actual' : 'dent-row' },
      h('td', { class: 'dent-no', text: String(dent + 1) }),
      h('td', {}, bandSelect),
      h('td', {}, countSelect),
      h('td', {}, clearBtn),
    );
  });

  return h('div', {},
    h('h3', { text: '逐齿实穿登记（可留空，也可随时更正）' }),
    h('div', { class: 'dent-table-wrap' },
      h('table', { class: 'dent-table' },
        h('thead', {},
          h('tr', {},
            h('th', { text: '齿号' }),
            h('th', { text: '实穿色带' }),
            h('th', { text: '实穿根数' }),
            h('th', { text: '' }),
          ),
        ),
        h('tbody', {}, rows),
      ),
    ),
    h('p', { class: 'muted small', text: '实穿登记是硬约束：排单会原样保留每一处已登记实穿；未登记的齿由排单补出。' }),
  );
}

function deviationTable(result: Extract<ReedResult, { feasible: true }>, reed: ReedState): HTMLElement {
  return h('table', { class: 'change-table reed-dev-table' },
    h('thead', {},
      h('tr', {},
        h('th', { text: '色带' }),
        h('th', { text: '预定末齿' }),
        h('th', { text: '实际末齿' }),
        h('th', { text: '偏差' }),
      ),
    ),
    h('tbody', {},
      reed.bands.map((band, i) => {
        const dev = result.deviations[i];
        return h('tr', { class: dev === 0 ? '' : 'dev-nonzero' },
          h('td', {}, bandBadge(i + 1)),
          h('td', { text: String(band.plannedEnd) }),
          h('td', { text: String(result.bandEnds[i]) }),
          h('td', { text: dev === 0 ? '0' : `±${dev}` }),
        );
      }),
    ),
  );
}

function planTable(result: Extract<ReedResult, { feasible: true }>): HTMLElement {
  const rows = result.dents.map((dent, i) =>
    h('tr', {
      class: `dent-row ${dent.actual ? 'plan-actual' : 'plan-filled'}`,
      title: dent.actual ? '实穿登记，原样保留' : '排单补出',
    },
      h('td', { class: 'dent-no', text: String(i + 1) }),
      h('td', {}, bandBadge(dent.band)),
      h('td', { text: `${dent.count} 根` }),
      h('td', { class: 'muted small', text: dent.actual ? '实穿' : '排单' }),
    ),
  );
  return h('div', { class: 'dent-table-wrap' },
    h('table', { class: 'dent-table plan-table' },
      h('thead', {},
        h('tr', {},
          h('th', { text: '齿号' }),
          h('th', { text: '色带' }),
          h('th', { text: '根数' }),
          h('th', { text: '来源' }),
        ),
      ),
      h('tbody', {}, rows),
    ),
  );
}

function planPanel(store: Store, state: LoomState): HTMLElement {
  const reed = state.reed;
  const plan = reed.plan;
  const computeBtn = on(
    h('button', { class: 'btn btn-primary', text: '排分筘单' }),
    'click',
    () => {
      const result = planReed(reed.dentCount, reed.bands, reed.actual);
      store.dispatch({ type: 'setReedPlan', plan: result });
    },
  );

  if (plan === null) {
    return h('div', { class: 'plan-toolbar' },
      computeBtn,
      h('p', {
        class: 'muted small',
        text: '分筘录入（齿数、色带、实穿）任一变动，旧单会立即撤下；这里只显示最近一次按当前录入排出的结果。',
      }),
    );
  }

  if (!plan.feasible) {
    return h('div', {},
      h('div', { class: 'alert alert-bad' },
        h('strong', { text: '无解。' }),
        h('span', { text: plan.reason }),
        h('span', { class: 'muted small', text: '所有录入（含实穿）均已保留，可按需更正后再排。' }),
      ),
      on(h('button', { class: 'btn btn-ghost', text: '收起分筘单' }), 'click',
        () => store.dispatch({ type: 'dismissReedPlan' })),
    );
  }

  return h('div', {},
    h('div', { class: 'alert alert-plan' },
      h('strong', {
        text: resultHeadline(plan.maxDeviation),
      }),
      deviationTable(plan, reed),
      h('p', {
        class: 'muted small',
        text: `已保留全部 ${reed.actual.filter(Boolean).length} 处实穿；其余 ${plan.dents.filter((d) => !d.actual).length} 齿为排单补出。各带末齿与预定齿号的最大绝对偏差为 ${plan.maxDeviation}。`,
      }),
    ),
    h('h3', { text: '分筘单（逐齿）' }),
    planTable(plan),
    h('div', { class: 'plan-toolbar' },
      on(h('button', { class: 'btn btn-ghost', text: '收起分筘单' }), 'click',
        () => store.dispatch({ type: 'dismissReedPlan' })),
    ),
  );
}

function resultHeadline(maxDeviation: number): string {
  if (maxDeviation === 0) return '已排出分筘单：各带实际末齿与预定末齿号完全一致（最大偏差 0）。';
  return `已排出分筘单：最大绝对偏差已压到最小（${maxDeviation} 齿）。`;
}

export function renderReed(store: Store, state: LoomState): HTMLElement {
  const reed = state.reed;
  return sectionCard(
    '⑤ 分筘录入（筘齿与色带）',
    '织工可从筘的两头开穿：先填本幅要用的连续筘齿数，再顺次录入各道色带的经纱根数与预定末齿号；扫单时只需在任意齿登记或更正实穿。',
    h('div', {},
      dentCountCtl(store, reed),
      renderBands(store, reed),
      renderDentTable(store, reed),
    ),
  );
}

export function renderReedPlan(store: Store, state: LoomState): HTMLElement {
  return sectionCard(
    '⑥ 分筘单（逐齿排单）',
    '保留全部实穿，为各道色带排出一份使“各带末齿与预定齿号的最大绝对偏差”最小的穿法；逐齿列出未穿处要穿的色带与根数。',
    planPanel(store, state),
  );
}

import { describe, expect, it, beforeEach } from 'vitest';
import { mountApp } from '../src/ui/app';
import { Store, createInitialState } from '../src/loom/store';

function findButton(root: HTMLElement, text: string): HTMLButtonElement {
  const btn = [...root.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').includes(text),
  ) as HTMLButtonElement | undefined;
  if (!btn) throw new Error(`找不到按钮：${text}`);
  return btn;
}

function inputByLabel(root: HTMLElement, label: string): HTMLInputElement {
  const el = root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement | null;
  if (!el) throw new Error(`找不到输入框：${label}`);
  return el;
}

function selectByLabel(root: HTMLElement, label: string): HTMLSelectElement {
  const el = root.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement | null;
  if (!el) throw new Error(`找不到下拉框：${label}`);
  return el;
}

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function dentTableRows(root: HTMLElement): HTMLTableRowElement[] {
  return [...root.querySelectorAll('.plan-table tbody tr')] as HTMLTableRowElement[];
}

function setup() {
  document.body.innerHTML = '<div id="app"></div>';
  localStorage.clear();
  const root = document.getElementById('app') as HTMLElement;
  const store = new Store(createInitialState());
  mountApp(root, store);
  return { root, store };
}

/** 每次点击后页面会整体重渲染，必须重新查询按钮，避免用到已脱离文档的旧节点。 */
function click(root: HTMLElement, text: string): void {
  findButton(root, text).click();
}

describe('分筘页真实 DOM 交互', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('渲染分筘录入与分筘单两个新分区', () => {
    const { root } = setup();
    expect(root.textContent).toContain('⑤ 分筘录入');
    expect(root.textContent).toContain('⑥ 分筘单');
    expect(root.textContent).toContain('本幅连续筘齿数');
    // 未录入色带时给出提示，不显示逐齿表
    expect(root.textContent).toContain('尚未录入色带');
    // 未排单时只有“排分筘单”按钮
    expect(findButton(root, '排分筘单')).toBeTruthy();
  });

  it('筘齿数上限 48，增删色带与逐齿实穿登记即时生效', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '99');
    expect(store.getState().reed.dentCount).toBe(48);
    expect(inputByLabel(root, '本幅连续筘齿数').value).toBe('48');

    setValue(inputByLabel(root, '本幅连续筘齿数'), '6');
    expect(store.getState().reed.dentCount).toBe(6);
    click(root, '增加一道色带');
    click(root, '增加一道色带');
    expect(store.getState().reed.bands).toHaveLength(2);
    // 逐齿实穿表 6 行，每行可选带 1/带 2
    const rows = root.querySelectorAll('.dent-table:not(.plan-table) tbody tr');
    expect(rows).toHaveLength(6);
    expect([...selectByLabel(root, '齿1实穿色带').options].map((o) => o.textContent)).toEqual([
      '—',
      '带1',
      '带2',
    ]);

    setValue(inputByLabel(root, '第1道色带经纱根数'), '4');
    setValue(inputByLabel(root, '第1道色带预定末齿号'), '3');
    setValue(inputByLabel(root, '第2道色带经纱根数'), '3');
    setValue(inputByLabel(root, '第2道色带预定末齿号'), '6');
    expect(store.getState().reed.bands).toEqual([
      { threads: 4, plannedEnd: 3 },
      { threads: 3, plannedEnd: 6 },
    ]);

    // 在最后一齿登记实穿：先选带（默认 1 根），再改成 2 根
    setValue(selectByLabel(root, '齿6实穿色带'), '2');
    expect(store.getState().reed.actual[5]).toEqual({ band: 2, count: 1 });
    setValue(selectByLabel(root, '齿6实穿根数'), '2');
    expect(store.getState().reed.actual[5]).toEqual({ band: 2, count: 2 });

    // 任意齿可更正
    setValue(selectByLabel(root, '齿6实穿色带'), '1');
    expect(store.getState().reed.actual[5]).toEqual({ band: 1, count: 2 });
    // 清除
    const freshRows = root.querySelectorAll('.dent-table:not(.plan-table) tbody tr');
    findButton(freshRows[5] as HTMLElement, '清除').click();
    expect(store.getState().reed.actual[5]).toBeNull();

    // 撤销最后一道会清掉指向它的实穿
    setValue(selectByLabel(root, '齿2实穿色带'), '2');
    expect(store.getState().reed.actual[1]).toEqual({ band: 2, count: 1 });
    click(root, '撤销最后一道');
    expect(store.getState().reed.bands).toHaveLength(1);
    expect(store.getState().reed.actual[1]).toBeNull();
  });

  it('试两头先穿再排单：两端实穿保留，中间由排单补足，并显示最小偏差', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '10');
    click(root, '增加一道色带');
    click(root, '增加一道色带');
    setValue(inputByLabel(root, '第1道色带经纱根数'), '9');
    setValue(inputByLabel(root, '第1道色带预定末齿号'), '5');
    setValue(inputByLabel(root, '第2道色带经纱根数'), '9');
    setValue(inputByLabel(root, '第2道色带预定末齿号'), '10');

    // 先穿两头：齿1、2 与齿9、10
    for (const dent of [1, 2]) {
      setValue(selectByLabel(root, `齿${dent}实穿色带`), '1');
      setValue(selectByLabel(root, `齿${dent}实穿根数`), '2');
    }
    for (const dent of [9, 10]) {
      setValue(selectByLabel(root, `齿${dent}实穿色带`), '2');
      setValue(selectByLabel(root, `齿${dent}实穿根数`), '2');
    }

    click(root, '排分筘单');
    const plan = store.getState().reed.plan;
    expect(plan?.feasible).toBe(true);
    if (!plan || !plan.feasible) return;

    // 全部实穿原样保留
    expect(plan.dents[0]).toEqual({ band: 1, count: 2, actual: true });
    expect(plan.dents[1]).toEqual({ band: 1, count: 2, actual: true });
    expect(plan.dents[8]).toEqual({ band: 2, count: 2, actual: true });
    expect(plan.dents[9]).toEqual({ band: 2, count: 2, actual: true });
    expect(plan.dents.filter((d) => !d.actual).every((d) => d.count >= 1 && d.count <= 3)).toBe(true);
    // 每齿都穿、相邻差 ≤ 1、各带穿足
    expect(plan.dents.every((d) => d.count >= 1 && d.count <= 3)).toBe(true);
    for (let i = 1; i < plan.dents.length; i += 1) {
      expect(Math.abs(plan.dents[i].count - plan.dents[i - 1].count)).toBeLessThanOrEqual(1);
    }
    const sum1 = plan.dents.filter((d) => d.band === 1).reduce((s, d) => s + d.count, 0);
    const sum2 = plan.dents.filter((d) => d.band === 2).reduce((s, d) => s + d.count, 0);
    expect(sum1).toBe(9);
    expect(sum2).toBe(9);

    // 逐齿表：10 行，来源分别标注实穿/排单
    const rows = dentTableRows(root);
    expect(rows).toHaveLength(10);
    expect(rows[0].textContent).toContain('实穿');
    expect(rows[4].textContent).toContain('排单');
    // 面板给出偏差结论
    expect(root.textContent).toContain('最大绝对偏差');
    expect(root.querySelector('.reed-dev-table')).not.toBeNull();
  });

  it('任一录入改动都撤下旧分筘单', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '4');
    click(root, '增加一道色带');
    setValue(inputByLabel(root, '第1道色带经纱根数'), '4');
    click(root, '排分筘单');
    expect(store.getState().reed.plan).not.toBeNull();
    expect(root.querySelector('.plan-table')).not.toBeNull();

    // 改动实穿
    setValue(selectByLabel(root, '齿2实穿色带'), '1');
    expect(store.getState().reed.plan).toBeNull();
    expect(root.querySelector('.plan-table')).toBeNull();
    expect(findButton(root, '排分筘单')).toBeTruthy();

    // 改动根数
    click(root, '排分筘单');
    setValue(inputByLabel(root, '第1道色带经纱根数'), '5');
    expect(store.getState().reed.plan).toBeNull();

    // 改动预定末齿
    click(root, '排分筘单');
    setValue(inputByLabel(root, '第1道色带预定末齿号'), '2');
    expect(store.getState().reed.plan).toBeNull();

    // 改动齿数
    click(root, '排分筘单');
    setValue(inputByLabel(root, '本幅连续筘齿数'), '5');
    expect(store.getState().reed.plan).toBeNull();

    // 增加色带
    click(root, '排分筘单');
    click(root, '增加一道色带');
    expect(store.getState().reed.plan).toBeNull();
  });

  it('排不出时显示无解，且录入（含实穿）全部保留', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '4');
    click(root, '增加一道色带');
    // 总根数 13 > 4 齿 × 3 根，必然无解
    setValue(inputByLabel(root, '第1道色带经纱根数'), '13');
    setValue(inputByLabel(root, '第1道色带预定末齿号'), '4');
    setValue(selectByLabel(root, '齿1实穿色带'), '1');
    setValue(selectByLabel(root, '齿1实穿根数'), '3');

    click(root, '排分筘单');
    expect(root.textContent).toContain('无解');
    expect(root.querySelector('.plan-table')).toBeNull();

    // 录入原样保留
    expect(store.getState().reed.actual[0]).toEqual({ band: 1, count: 3 });
    expect(store.getState().reed.bands).toEqual([{ threads: 13, plannedEnd: 4 }]);
    expect(inputByLabel(root, '第1道色带经纱根数').value).toBe('13');
    expect(selectByLabel(root, '齿1实穿色带').value).toBe('1');
    expect(selectByLabel(root, '齿1实穿根数').value).toBe('3');

    // 无解结论也可收起
    click(root, '收起分筘单');
    expect(store.getState().reed.plan).toBeNull();

    // 实穿导致规则冲突（相邻差 2）时同样无解，录入仍保留
    setValue(inputByLabel(root, '第1道色带经纱根数'), '9');
    setValue(selectByLabel(root, '齿2实穿色带'), '1');
    setValue(selectByLabel(root, '齿2实穿根数'), '1');
    click(root, '排分筘单');
    expect(root.textContent).toContain('无解');
    expect(store.getState().reed.actual[0]).toEqual({ band: 1, count: 3 });
    expect(store.getState().reed.actual[1]).toEqual({ band: 1, count: 1 });
  });

  it('刷新后恢复全部录入（localStorage），旧单不恢复', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '5');
    click(root, '增加一道色带');
    setValue(inputByLabel(root, '第1道色带经纱根数'), '5');
    setValue(selectByLabel(root, '齿5实穿色带'), '1');
    setValue(selectByLabel(root, '齿5实穿根数'), '3');
    click(root, '排分筘单');
    expect(store.getState().reed.plan).not.toBeNull();

    // 模拟刷新：同一 localStorage 新建 store 与页面
    document.body.innerHTML = '<div id="app"></div>';
    const freshRoot = document.getElementById('app') as HTMLElement;
    const freshStore = new Store();
    mountApp(freshRoot, freshStore);

    expect(freshStore.getState().reed.dentCount).toBe(5);
    expect(freshStore.getState().reed.bands).toEqual([{ threads: 5, plannedEnd: 1 }]);
    expect(freshStore.getState().reed.actual[4]).toEqual({ band: 1, count: 3 });
    expect(freshStore.getState().reed.plan).toBeNull();
    expect(inputByLabel(freshRoot, '本幅连续筘齿数').value).toBe('5');
    expect(selectByLabel(freshRoot, '齿5实穿色带').value).toBe('1');
    expect(selectByLabel(freshRoot, '齿5实穿根数').value).toBe('3');
    expect(freshRoot.querySelector('.reed-dev-table')).toBeNull();
    expect(freshRoot.textContent).toContain('排分筘单');
  });

  it('收起分筘单只隐藏结果，不影响录入', () => {
    const { root, store } = setup();
    setValue(inputByLabel(root, '本幅连续筘齿数'), '3');
    click(root, '增加一道色带');
    setValue(inputByLabel(root, '第1道色带经纱根数'), '3');
    click(root, '排分筘单');
    expect(root.querySelector('.plan-table')).not.toBeNull();
    click(root, '收起分筘单');
    expect(store.getState().reed.plan).toBeNull();
    expect(root.querySelector('.plan-table')).toBeNull();
    expect(inputByLabel(root, '本幅连续筘齿数').value).toBe('3');
  });
});

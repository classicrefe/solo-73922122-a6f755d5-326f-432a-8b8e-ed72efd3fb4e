/** 极简 DOM 构造助手，避免引入框架。 */
export type Attrs = {
  class?: string;
  text?: string;
  title?: string;
  disabled?: boolean;
  type?: string;
  ariaLabel?: string;
  value?: string;
  min?: string;
  max?: string;
  step?: string;
  selected?: boolean;
  placeholder?: string;
};

export type Child = Node | string | null | undefined | false | Child[];

function appendChildren(el: HTMLElement, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(el, child);
    } else if (typeof child === 'string') {
      el.appendChild(document.createTextNode(child));
    } else {
      el.appendChild(child);
    }
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs.class) el.className = attrs.class;
  if (attrs.text !== undefined) el.textContent = attrs.text;
  if (attrs.title !== undefined) el.title = attrs.title;
  if (el instanceof HTMLButtonElement) {
    // 所有按钮显式声明为普通按钮，避免默认 submit 行为吞掉点击
    el.type = attrs.type === 'submit' ? 'submit' : 'button';
  }
  if (
    attrs.disabled !== undefined &&
    (el instanceof HTMLButtonElement ||
      el instanceof HTMLInputElement ||
      el instanceof HTMLSelectElement)
  ) {
    el.disabled = attrs.disabled;
  }
  if (attrs.ariaLabel) el.setAttribute('aria-label', attrs.ariaLabel);
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLSelectElement ||
    el instanceof HTMLOptionElement
  ) {
    if (attrs.value !== undefined) el.value = attrs.value;
    if (el instanceof HTMLInputElement) {
      if (attrs.min !== undefined) el.min = attrs.min;
      if (attrs.max !== undefined) el.max = attrs.max;
      if (attrs.step !== undefined) el.step = attrs.step;
      if (attrs.placeholder !== undefined) el.placeholder = attrs.placeholder;
    }
  }
  if (attrs.selected !== undefined && el instanceof HTMLOptionElement) {
    el.selected = attrs.selected;
  }
  appendChildren(el, children);
  return el;
}

export function on(
  el: HTMLElement,
  event: string,
  handler: (e: Event) => void,
): HTMLElement {
  el.addEventListener(event, handler);
  return el;
}

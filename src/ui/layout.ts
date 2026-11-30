import { h, type Child } from './dom';

export function sectionCard(title: string, intro: string, body: Child): HTMLElement {
  return h('section', { class: 'card' },
    h('h2', {}, title),
    h('p', { class: 'intro' }, intro),
    h('div', { class: 'card-body' }, body),
  );
}

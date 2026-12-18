// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { init } from '../src/client/case-stepper.ts';

const MARKUP = `
  <div data-root>
    <div data-controls hidden>
      <button type="button" data-previous>Previous</button><button type="button" data-next>Next</button>
      <p data-step-status></p>
    </div>
    <ol class="timeline">
      <li data-node="mitre"><time>1</time> published</li>
      <li data-node="nvd"><time>2</time> analysed <a href="#x">record</a></li>
      <li><time>3</time> elsewhere</li>
    </ol>
    <div class="scroll"><svg class="diagram">
      <g class="node" data-node="mitre"></g><g class="node" data-node="nvd"></g>
      <g class="node" data-node="mitre"></g><g class="node"></g>
    </svg></div>
  </div>`;

const root = () => document.querySelector<HTMLElement>('[data-root]')!;
const items = () => [...root().querySelectorAll('li')];
const current = () => items().findIndex((item) => item.getAttribute('aria-current') === 'step');
const states = () => [...root().querySelectorAll('svg g')].map((box) => box.getAttribute('data-state'));
const press = (selector: string) => root().querySelector<HTMLElement>(selector)!.click();

beforeEach(() => {
  document.body.innerHTML = MARKUP;
  init(root());
});

describe('case stepper', () => {
  it('starts with nothing highlighted and shows its controls', () => {
    expect(root().querySelector<HTMLElement>('[data-controls]')!.hidden).toBe(false);
    expect(current()).toBe(-1);
    expect(states()).toEqual([null, null, null, null]);
  });

  it('steps through the events, highlighting the database of each', () => {
    press('[data-next]');
    expect(current()).toBe(0);
    expect(states()).toEqual(['current', 'dim', 'current', 'dim']);
    press('[data-next]');
    expect(states()).toEqual(['dim', 'current', 'dim', 'dim']);
    expect(root().querySelector('[data-step-status]')!.textContent).toBe('Event 2 of 3');
    press('[data-next]');
    press('[data-next]');
    expect(current()).toBe(2);
    expect(states()).toEqual([null, null, null, null]);
    press('[data-previous]');
    expect(current()).toBe(1);
  });

  it('selects an event that is clicked, but leaves its links alone', () => {
    items()[1]!.querySelector('time')!.click();
    expect(current()).toBe(1);
    items()[0]!.click();
    items()[1]!.querySelector('a')!.click();
    expect(current()).toBe(0);
  });

  it('is cleared by Escape', () => {
    press('[data-next]');
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(current()).toBe(-1);
    expect(states()).toEqual([null, null, null, null]);
  });

  it('scrolls the diagram to the current box, when the box is off screen', () => {
    const scroller = root().querySelector<HTMLElement>('.scroll')!;
    Object.defineProperty(scroller, 'clientWidth', { value: 300 });
    const at = (left: number) => () => ({ left, width: 100 }) as DOMRect;
    scroller.getBoundingClientRect = at(10);
    const [mitre, nvd] = root().querySelectorAll<SVGElement>('svg g');
    mitre!.getBoundingClientRect = at(20);
    nvd!.getBoundingClientRect = at(900);
    press('[data-next]');
    expect(scroller.scrollLeft).toBe(0);
    press('[data-next]');
    // The box's centre (950) goes to the scroller's centre (160).
    expect(scroller.scrollLeft).toBe(790);
  });
});

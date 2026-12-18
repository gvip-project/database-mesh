// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { init, nearest } from '../src/client/journey.ts';

const STEPS = [1, 2, 3, 4, 5, 6];
const WIDTH = 700;

const MARKUP = `
  <div data-journey data-js>
    <ol data-route>
      ${STEPS.map((n) => `<li><a href="#step-${n}"${n === 1 ? ' aria-current="step"' : ''}><span>stop ${n}</span></a></li>`).join('')}
    </ol>
    <div data-track tabindex="0">
      ${STEPS.map((n) => `<article id="step-${n}" data-step="${n}"><h2>heading ${n}</h2><a href="/source">source</a></article>`).join('')}
    </div>
    <div data-cards>${STEPS.map((n) => `<div data-card${n === 1 ? ' data-current' : ''}>card ${n}</div>`).join('')}</div>
    <button type="button" data-previous aria-disabled="true">Previous</button>
    <p data-step-status>Step 1 of 6</p>
    <button type="button" data-next>Next</button>
    <span role="status" data-announce></span>
  </div>`;

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T & HTMLElement>(selector)!;
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const track = () => $('[data-track]');
const status = () => $('[data-step-status]').textContent;
const current = () => $$('[data-route] a').findIndex((link) => link.getAttribute('aria-current') === 'step') + 1;
const key = (name: string, target: Element, options: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options });
  target.dispatchEvent(event);
  return event;
};
/** The browser reports that the track is at `left`. */
const scrolled = (left: number, type = 'scroll') => {
  track().scrollLeft = left;
  track().dispatchEvent(new Event(type));
};

let scrollTo: ReturnType<typeof vi.fn>;
let intoView: ReturnType<typeof vi.fn>;
/** False while the window has no room to lay anything out. */
let laidOut: boolean;

/** jsdom has no layout: the articles stand WIDTH apart, and a scroll is only recorded. */
function start(address = '/', reducedMotion = false) {
  history.replaceState(null, '', address);
  document.body.innerHTML = MARKUP;
  laidOut = true;
  $$('[data-step]').forEach((article, index) => Object.defineProperty(article, 'offsetLeft', { get: () => (laidOut ? 16 + index * WIDTH : 0) }));
  Object.defineProperty(track(), 'clientWidth', { get: () => (laidOut ? WIDTH : 0) });
  scrollTo = vi.fn();
  intoView = vi.fn();
  Object.assign(track(), { scrollTo });
  Object.assign($('[data-journey]'), { scrollIntoView: intoView });
  init($('[data-journey]'), { reducedMotion: () => reducedMotion });
}

afterEach(() => vi.restoreAllMocks());

describe('nearest', () => {
  it.each([
    [0, 0],
    [349, 0],
    [351, 1],
    [1400, 2],
    [9999, 2],
    [-20, 0],
  ])('at %i is step %i', (left, index) => {
    expect(nearest(left, [0, 700, 1400])).toBe(index);
  });
});

describe('the journey', () => {
  it('starts at step 1 and leaves the address alone', () => {
    start('/?field=cpe');
    expect(status()).toBe('Step 1 of 6');
    expect(location.hash).toBe('');
    expect(scrollTo).not.toHaveBeenCalled();
    expect(intoView).not.toHaveBeenCalled();
  });

  it('moves card, route, status and address with Next', () => {
    start('/?field=cpe');
    $('[data-next]').click();
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 700, behavior: 'smooth' });
    expect(status()).toBe('Step 2 of 6');
    expect(current()).toBe(2);
    expect($$('[data-card][data-current]').map((card) => card.textContent)).toEqual(['card 2']);
    expect($('[data-route] li:first-child a').hasAttribute('data-passed')).toBe(true);
    expect($('[data-announce]').textContent).toBe('Step 2 of 6: heading 2');
    expect(location.search + location.hash).toBe('?field=cpe#step-2');
  });

  it('keeps both buttons focusable and inert at the ends', () => {
    start();
    expect($('[data-previous]').getAttribute('aria-disabled')).toBe('true');
    $('[data-previous]').click();
    expect(scrollTo).not.toHaveBeenCalled();
    for (let step = 0; step < 8; step++) $('[data-next]').click();
    expect(status()).toBe('Step 6 of 6');
    expect($('[data-next]').getAttribute('aria-disabled')).toBe('true');
    expect($('[data-previous]').getAttribute('aria-disabled')).toBe('false');
    expect($('[data-next]').hasAttribute('disabled')).toBe(false);
    expect(scrollTo).toHaveBeenCalledTimes(5);
  });

  it('takes left and right from anywhere in the stage, without modifiers', () => {
    start();
    expect(key('ArrowRight', $('#step-1 a')).defaultPrevented).toBe(true);
    key('ArrowRight', track());
    expect(current()).toBe(3);
    key('ArrowLeft', $('[data-next]'));
    expect(current()).toBe(2);
    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) {
      expect(key('ArrowRight', track(), { [modifier]: true }).defaultPrevented).toBe(false);
    }
    key('ArrowDown', track());
    key('ArrowRight', document.body);
    expect(current()).toBe(2);
  });

  it('jumps from the route line, but leaves modified clicks alone', () => {
    start();
    const click = (options: MouseEventInit) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...options });
      $('[data-route] li:nth-child(5) span').dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(click({ ctrlKey: true })).toBe(false);
    expect(click({ button: 1 })).toBe(false);
    expect(current()).toBe(1);
    expect(click({})).toBe(true);
    expect(current()).toBe(5);
    expect(location.hash).toBe('#step-5');
  });

  it('counts two quick clicks on Next, whatever the scroll reports in between', () => {
    start();
    $('[data-next]').click();
    scrolled(120);
    $('[data-next]').click();
    // A late event from the first movement.
    scrolled(260);
    expect(current()).toBe(3);
    scrolled(1400);
    expect(current()).toBe(3);
    expect(location.hash).toBe('#step-3');
  });

  it('follows the reader’s own scrolling', () => {
    start();
    scrolled(1380);
    expect(current()).toBe(3);
    expect(location.hash).toBe('#step-3');
    scrolled(700);
    expect(current()).toBe(2);
  });

  it('keeps its step when the window is resized and the layout moves the track', () => {
    start();
    $('[data-next]').click();
    scrolled(700, 'scrollend');
    // The browser reports the resize before the scroll that it caused.
    track().scrollLeft = 150;
    window.dispatchEvent(new Event('resize'));
    track().dispatchEvent(new Event('scroll'));
    expect(current()).toBe(2);
    expect(track().scrollLeft).toBe(700);
  });

  it('keeps its step while the track has no width, and returns to it', () => {
    start();
    $('[data-route] li:nth-child(4) a').click();
    scrolled(2100, 'scrollend');
    // A screenshot's momentary 1 × 1 viewport: every step stands at 0, and the browser reports that.
    laidOut = false;
    track().scrollLeft = 0;
    window.dispatchEvent(new Event('resize'));
    scrolled(0);
    scrolled(0, 'scrollend');
    expect(current()).toBe(4);
    expect(location.hash).toBe('#step-4');
    laidOut = true;
    window.dispatchEvent(new Event('resize'));
    expect(track().scrollLeft).toBe(2100);
  });

  it.each(['pointerdown', 'touchstart'])('lets the reader take over a moving track (%s)', (type) => {
    start();
    $('[data-route] li:nth-child(6) a').click();
    track().dispatchEvent(new Event(type, { bubbles: true }));
    scrolled(700);
    expect(current()).toBe(2);
  });

  it('gives up the target when the track moves away from it, or stops', () => {
    start();
    scrolled(700);
    $('[data-next]').click();
    scrolled(500);
    expect(current()).toBe(2);
    $('[data-next]').click();
    scrolled(1000, 'scrollend');
    expect(current()).toBe(2);
  });

  it('opens at the step the address names, without animation, with the stage in view', () => {
    start('/#step-4');
    expect(status()).toBe('Step 4 of 6');
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 2100, behavior: 'auto' });
    expect(intoView).toHaveBeenCalledWith({ block: 'start' });
  });

  it('follows the address when its fragment changes', () => {
    start();
    history.replaceState(null, '', '/#step-6');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(current()).toBe(6);
  });

  it.each(['#step-0', '#step-7', '#step-x', '#mesh'])('ignores the fragment %s', (fragment) => {
    start(`/${fragment}`);
    expect(status()).toBe('Step 1 of 6');
    expect(intoView).not.toHaveBeenCalled();
  });

  it('jumps without animation when the reader asks for less motion', () => {
    start('/', true);
    $('[data-next]').click();
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 700, behavior: 'auto' });
  });
});

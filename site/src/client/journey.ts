/** The sideways track of the home page's journey. The server renders every step; this only moves between them. */

/** The index of the offset closest to a scroll position. */
export function nearest(scrollLeft: number, offsets: readonly number[]): number {
  let best = 0;
  offsets.forEach((offset, index) => {
    if (Math.abs(offset - scrollLeft) < Math.abs(offsets[best]! - scrollLeft)) best = index;
  });
  return best;
}

const wantsLessMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function init(stage: HTMLElement, options: { reducedMotion?: () => boolean } = {}): void {
  const reducedMotion = options.reducedMotion ?? wantsLessMotion;
  const all = (selector: string) => [...stage.querySelectorAll<HTMLElement>(selector)];
  const track = stage.querySelector<HTMLElement>('[data-track]')!;
  const articles = all('[data-step]');
  const stops = all('[data-route] a');
  const cards = all('[data-cards] [data-card]');
  const previous = stage.querySelector<HTMLElement>('[data-previous]')!;
  const next = stage.querySelector<HTMLElement>('[data-next]')!;
  const status = stage.querySelector<HTMLElement>('[data-step-status]')!;
  const announcer = stage.querySelector<HTMLElement>('[data-announce]')!;
  let current = 0;
  /** The step a movement is heading for; its in-between positions say nothing. */
  let pending: number | undefined;
  /** How far from the target the track last was. */
  let distance = 0;

  const offsets = () => articles.map((article) => article.offsetLeft - articles[0]!.offsetLeft);

  function render() {
    stops.forEach((stop, index) => {
      if (index === current) stop.setAttribute('aria-current', 'step');
      else stop.removeAttribute('aria-current');
      stop.toggleAttribute('data-passed', index < current);
    });
    cards.forEach((card, index) => card.toggleAttribute('data-current', index === current));
    previous.setAttribute('aria-disabled', String(current === 0));
    next.setAttribute('aria-disabled', String(current === articles.length - 1));
    status.textContent = `Step ${current + 1} of ${articles.length}`;
  }

  /** What follows the reader's own move: the announcement and the address. */
  function moved() {
    render();
    const heading = articles[current]!.querySelector('h2')?.textContent?.trim();
    announcer.textContent = `${status.textContent}: ${heading}`;
    const url = new URL(location.href);
    url.hash = `step-${current + 1}`;
    history.replaceState(history.state, '', url);
  }

  function scrollToStep(index: number, smooth: boolean) {
    const target = offsets()[index]!;
    distance = Math.abs(track.scrollLeft - target);
    pending = distance > 1 ? index : undefined;
    track.scrollTo?.({ left: target, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }

  function goTo(index: number) {
    if (index < 0 || index >= articles.length || index === current) return;
    current = index;
    moved();
    scrollToStep(index, true);
  }

  function follow() {
    // A screenshot shrinks the viewport to 1 × 1 for a frame: every step then stands at 0, and no reader moved.
    if (!track.clientWidth) return;
    const at = nearest(track.scrollLeft, offsets());
    if (at === current) return;
    current = at;
    moved();
  }

  track.addEventListener('scroll', () => {
    if (pending !== undefined) {
      const away = Math.abs(track.scrollLeft - offsets()[pending]!);
      if (away <= 1) {
        pending = undefined;
        return;
      }
      // A movement only comes closer; going away means the reader took over.
      if (away <= distance + 2) {
        distance = away;
        return;
      }
      pending = undefined;
    }
    follow();
  });
  track.addEventListener('scrollend', () => {
    pending = undefined;
    follow();
  });
  // Touching the track takes it over. There is deliberately no wheel listener anywhere.
  for (const type of ['pointerdown', 'touchstart']) {
    track.addEventListener(type, () => (pending = undefined), { passive: true });
  }

  stage.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    goTo(current + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  previous.addEventListener('click', () => goTo(current - 1));
  next.addEventListener('click', () => goTo(current + 1));
  stops.forEach((stop, index) =>
    stop.addEventListener('click', (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      goTo(index);
    }),
  );

  /** Shows the step the address names, if it names one. */
  function open() {
    const index = Number(/^#step-([1-9]\d*)$/.exec(location.hash)?.[1]) - 1;
    if (!(index >= 0 && index < articles.length)) return false;
    current = index;
    render();
    scrollToStep(index, false);
    stage.scrollIntoView?.({ block: 'start' });
    return true;
  }

  window.addEventListener('hashchange', open);
  render();
  // The browser's own jump to the fragment brings only the article into view, so ask again once it is done.
  if (open() && document.readyState !== 'complete') window.addEventListener('load', open, { once: true });

  /** A new layout moves the articles under the track; the step stays. */
  function align() {
    pending = undefined;
    track.scrollLeft = offsets()[current]!;
  }
  // The window's event comes before the scroll that a resize causes, even one that is undone at once.
  window.addEventListener('resize', align);
  if (typeof ResizeObserver === 'function') new ResizeObserver(align).observe(track);
}

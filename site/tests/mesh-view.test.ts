// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { init } from '../src/client/mesh-view.ts';

const hop = (from: string, to: string, cpe = 'none') =>
  `<a class="hop" href="/hops/${from}--${to}/" data-hop="${from}--${to}" data-from="${from}" data-to="${to}" data-cpe="${cpe}">
     <path class="line"></path><g class="mark"><circle></circle><text></text></g></a>`;
const hit = (slug: string) => `<a href="/hops/${slug}/" data-hit="${slug}"><path class="hit"></path></a>`;
const node = (key: string) =>
  `<a class="node" href="/databases/${key}/" data-node="${key}"><text>${key}</text><text data-tag></text></a>`;
const panel = (key: string) => `<template data-panel="${key}"><h3 data-panel-title tabindex="-1">panel ${key}</h3></template>`;
const row = (key: string) => `<li><a class="row" href="/databases/${key}/" data-row="${key}">${key}<span data-tag></span></a></li>`;

const MARKUP = `
  <a href="/hops/mitre--nvd/" data-select="mitre--nvd">MITRE to NVD</a>
  <div data-root data-total="4">
    <div data-controls hidden>
      <select data-lens-select><option value="">Off</option><option value="cpe">CPE</option></select>
      <button type="button" data-clear>Clear</button>
      <p data-lens-count></p>
    </div>
    <ul data-lens-flows="cpe" hidden></ul>
    <svg data-map>
      ${hit('mitre--nvd')}
      ${hop('cnas', 'mitre', 'kept')}${hop('mitre', 'nvd', 'dropped')}${hop('nvd', 'vc')}${hop('osv', 'vc', 'mentioned')}
      <g class="node external" data-node="cnas"><text>CNAs</text></g>
      ${node('mitre')}${node('nvd')}${node('osv')}${node('vc')}
    </svg>
    <p data-sides-note hidden>meanings</p>
    <ul data-list>
      <li><span data-row="cnas">CNAs<span data-tag></span></span></li>
      ${row('mitre')}${row('nvd')}${row('osv')}${row('vc')}
    </ul>
    <div data-lens-legend hidden></div>
    <div data-panel-home><section data-panel-region><p>hint</p></section></div>
    <p role="status" data-mesh-status></p>
    ${panel('')}${panel('nvd')}${panel('cnas')}${panel('mitre--nvd')}
  </div>`;

const root = () => document.querySelector<HTMLElement>('[data-root]')!;
const $ = <T extends Element = HTMLElement>(selector: string) => root().querySelector<T & HTMLElement>(selector)!;
const state = (selector: string) => $(selector).getAttribute('data-state');
const panelText = () => $('[data-panel-region]').textContent!.trim();
const click = (selector: string, options: MouseEventInit = {}) => {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...options });
  $(selector).querySelector('text, path')!.dispatchEvent(event);
  return event;
};
const key = (name: string, target: Element = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
const lens = (value: string) => {
  const select = $<HTMLSelectElement>('[data-lens-select]');
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};

/** A media query that tests can switch. */
function media(matches: boolean) {
  const list = Object.assign(new EventTarget(), { matches });
  return {
    list: list as unknown as MediaQueryList,
    set(value: boolean) {
      list.matches = value;
      list.dispatchEvent(new Event('change'));
    },
  };
}

let screen = media(false);
let intoView: ReturnType<typeof vi.fn>;

function start(query = '', narrow = false) {
  history.replaceState(null, '', `/${query}`);
  document.body.innerHTML = MARKUP;
  screen = media(narrow);
  intoView = vi.fn();
  Object.assign(root(), { scrollIntoView: intoView });
  Object.assign($('[data-panel-region]'), { scrollIntoView: intoView });
  init(root(), { narrow: screen.list });
}

beforeEach(() => start());

describe('selection', () => {
  it('shows the controls and makes boxes without a page operable', () => {
    expect($('[data-controls]').hidden).toBe(false);
    expect($('[data-node="cnas"]').getAttribute('tabindex')).toBe('0');
    expect($('[data-node="cnas"]').getAttribute('role')).toBe('button');
  });

  it('selecting NVD tells upstream from downstream', () => {
    expect(click('[data-node="nvd"]').defaultPrevented).toBe(true);
    expect(state('[data-node="nvd"]')).toBe('selected');
    for (const upstream of ['cnas', 'mitre']) expect(state(`[data-node="${upstream}"]`)).toBe('upstream');
    expect(state('[data-node="vc"]')).toBe('downstream');
    expect(state('[data-node="osv"]')).toBe('dim');
    expect(state('[data-hop="cnas--mitre"]')).toBe('in');
    expect(state('[data-hop="mitre--nvd"]')).toBe('in');
    expect(state('[data-hop="nvd--vc"]')).toBe('out');
    expect(state('[data-hop="osv--vc"]')).toBe('dim');
    expect(panelText()).toBe('panel nvd');
    expect(location.search).toBe('?select=nvd');
  });

  it('tags the related databases with a symbol and a word, and says what the colours mean', () => {
    click('[data-node="nvd"]');
    expect($('[data-node="mitre"] [data-tag]').textContent).toBe('↑ Upstream');
    expect($('[data-node="vc"] [data-tag]').textContent).toBe('↓ Downstream');
    expect($('[data-node="osv"] [data-tag]').textContent).toBe('');
    expect($('[data-node="nvd"] [data-tag]').textContent).toBe('');
    expect($('[data-sides-note]').hidden).toBe(false);
    click('[data-hop="mitre--nvd"]');
    expect($('[data-node="mitre"] [data-tag]').textContent).toBe('');
    expect($('[data-sides-note]').hidden).toBe(true);
  });

  it('selecting a flow marks it and both its ends', () => {
    click('[data-hop="mitre--nvd"]');
    expect(state('[data-hop="mitre--nvd"]')).toBe('selected');
    expect(state('[data-node="mitre"]')).toBe('selected');
    expect(state('[data-node="nvd"]')).toBe('selected');
    expect(state('[data-node="cnas"]')).toBe('dim');
    expect(panelText()).toBe('panel mitre--nvd');
    expect(location.search).toBe('?select=mitre--nvd');
  });

  it('announces what was selected', () => {
    click('[data-node="nvd"]');
    expect($('[data-mesh-status]').textContent).toBe('nvd selected: 1 direct flow in, 1 out');
    click('[data-hop="mitre--nvd"]');
    expect($('[data-mesh-status]').textContent).toBe('Flow mitre → nvd selected');
    $('[data-clear]').click();
    expect($('[data-mesh-status]').textContent).toBe('Selection cleared');
  });

  it("selects a flow from the wide area beside its line, and shows which one it is", () => {
    const area = $('[data-hit="mitre--nvd"] path');
    area.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect($('[data-hop="mitre--nvd"]').hasAttribute('data-hover')).toBe(true);
    area.dispatchEvent(new Event('pointerout', { bubbles: true }));
    expect($('[data-hop="mitre--nvd"]').hasAttribute('data-hover')).toBe(false);
    const event = click('[data-hit="mitre--nvd"]');
    expect(event.defaultPrevented).toBe(true);
    expect(panelText()).toBe('panel mitre--nvd');
  });

  it('selects a box without a page from the keyboard', () => {
    key('Enter', $('[data-node="cnas"]'));
    expect(panelText()).toBe('panel cnas');
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])(
    'leaves a modified click alone (%o)',
    (options) => {
      expect(click('[data-node="nvd"]', options).defaultPrevented).toBe(false);
      expect(panelText()).toBe('hint');
    },
  );

  it.each(['Escape', 'button'])('is cleared by %s', (how) => {
    click('[data-node="nvd"]');
    if (how === 'Escape') key('Escape');
    else $('[data-clear]').click();
    expect(state('[data-node="osv"]')).toBeNull();
    expect(state('[data-node="nvd"]')).toBeNull();
    expect(panelText()).toContain('panel');
    expect(location.search).toBe('');
  });
});

describe('field lens', () => {
  it('marks every flow with its effect and counts the documented ones', () => {
    lens('cpe');
    expect(root().getAttribute('data-lens')).toBe('cpe');
    expect($('[data-hop="mitre--nvd"]').getAttribute('data-effect')).toBe('dropped');
    expect($('[data-hop="mitre--nvd"] .mark text').textContent).toBe('✕');
    expect($('[data-hop="nvd--vc"]').getAttribute('data-effect')).toBe('none');
    expect($('[data-lens-count]').textContent).toBe('CPE: documented on 3 of 4 flows');
    expect($('[data-lens-legend]').hidden).toBe(false);
    expect($('[data-lens-flows="cpe"]').hidden).toBe(false);
    expect(location.search).toBe('?field=cpe');
    lens('');
    expect(root().hasAttribute('data-lens')).toBe(false);
    expect($('[data-hop="mitre--nvd"]').hasAttribute('data-effect')).toBe(false);
    expect($('[data-lens-count]').textContent).toBe('');
    expect($('[data-lens-flows="cpe"]').hidden).toBe(true);
    expect(location.search).toBe('');
  });
});

describe('the lens on a flow with several effects', () => {
  it('stars it and says so', () => {
    $('[data-hop="mitre--nvd"]').setAttribute('data-cpe-also', 'altered added');
    lens('cpe');
    expect($('[data-hop="mitre--nvd"] .mark text').textContent).toBe('✕*');
    expect($('[data-hop="cnas--mitre"] .mark text').textContent).toBe('=');
    expect($('[data-lens-count]').textContent).toBe(
      'CPE: documented on 3 of 4 flows. * marks a flow with other effects too; select it to see them.',
    );
    // The star is on the map, which a phone does not have.
    expect($('[data-lens-count] .map-note').textContent).toContain('* marks a flow');
  });
});

describe('the query string', () => {
  it('restores the selection and the lens', () => {
    start('?select=nvd&field=cpe');
    expect(panelText()).toBe('panel nvd');
    expect(root().getAttribute('data-lens')).toBe('cpe');
    expect($<HTMLSelectElement>('[data-lens-select]').value).toBe('cpe');
  });

  it('ignores unknown values', () => {
    start('?select="]x&field=nope');
    expect(panelText()).toBe('hint');
    expect(root().hasAttribute('data-lens')).toBe(false);
    expect(state('[data-node="nvd"]')).toBeNull();
  });
});

describe('choosing a flow elsewhere on the page', () => {
  const outside = () => document.querySelector<HTMLElement>('[data-select]')!;
  const press = (options: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...options });
    outside().dispatchEvent(event);
    return event;
  };

  it('selects it on the map, brings the map into view and moves focus to the panel', () => {
    expect(press().defaultPrevented).toBe(true);
    expect(state('[data-hop="mitre--nvd"]')).toBe('selected');
    expect(intoView).toHaveBeenCalled();
    expect(document.activeElement).toBe($('[data-panel-title]'));
  });

  it('leaves a modified click to the link', () => {
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(false);
    expect(panelText()).toBe('hint');
  });

  it('ignores a flow the map does not have', () => {
    outside().setAttribute('data-select', 'no--such');
    expect(press().defaultPrevented).toBe(false);
  });
});

describe('focus after clearing', () => {
  it('returns from the panel to the item that was selected', () => {
    click('[data-node="nvd"]');
    $('[data-panel-title]').focus();
    key('Escape', $('[data-panel-title]'));
    expect(document.activeElement).toBe($('[data-node="nvd"]'));
  });
});

describe('the address', () => {
  it('points at the map while something is selected or the lens is on', () => {
    click('[data-node="nvd"]');
    expect(location.hash).toBe('#mesh');
    $('[data-clear]').click();
    expect(location.hash).toBe('');
    lens('cpe');
    expect(location.hash).toBe('#mesh');
  });

  it('keeps a step fragment while nothing is selected', () => {
    start('#step-3');
    lens('');
    expect(location.hash).toBe('#step-3');
  });

  it.each(['?select=nvd', '?field=cpe'])('brings the map into view for %s, and leaves the address as it is', (query) => {
    start(query);
    expect(intoView).toHaveBeenCalled();
    expect(location.hash).toBe('');
  });

  it('does not scroll for a fragment or an unknown value', () => {
    start('?select=nvd#step-2');
    expect(intoView).not.toHaveBeenCalled();
    expect(location.hash).toBe('#step-2');
    start('?select=nope');
    expect(intoView).not.toHaveBeenCalled();
  });
});

describe('the list on a phone', () => {
  const region = () => $('[data-panel-region]');
  const button = (name: string) => $<HTMLButtonElement>(`[data-list] button[data-row="${name}"]`);

  beforeEach(() => start('', true));

  it('turns the rows into buttons that say whether they are open', () => {
    for (const name of ['cnas', 'nvd']) expect(button(name).getAttribute('aria-expanded')).toBe('false');
    // The row keeps its looks.
    expect(button('nvd').className).toBe('row');
  });

  it('opens the panel under the selected row, and closes it on a second press', () => {
    button('nvd').click();
    expect(region().parentElement).toBe(button('nvd').closest('li'));
    expect(button('nvd').getAttribute('aria-expanded')).toBe('true');
    expect(button('nvd').getAttribute('data-state')).toBe('selected');
    expect(button('mitre').querySelector('[data-tag]')!.textContent).toBe('↑ Upstream');
    button('nvd').click();
    expect(button('nvd').getAttribute('aria-expanded')).toBe('false');
    expect(region().parentElement!.hasAttribute('data-panel-home')).toBe(true);
    expect(panelText()).toBe('panel');
  });

  it('opens a flow under the database it comes from, and marks both ends', () => {
    document.querySelector<HTMLElement>('[data-select]')!.click();
    expect(region().parentElement).toBe(button('mitre').closest('li'));
    expect(button('mitre').getAttribute('data-state')).toBe('selected');
    expect(button('nvd').getAttribute('data-state')).toBe('selected');
  });

  it('keeps the tapped row in place when the panel above it moves away', () => {
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    button('mitre').click();
    expect(scroll).not.toHaveBeenCalled();
    const lower = button('nvd');
    // The open panel is 450 px high: a row below it stands that much higher once it has gone.
    lower.getBoundingClientRect = () =>
      ({ top: region().parentElement === button('mitre').closest('li') ? 400 : -50 }) as DOMRect;
    lower.click();
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ top: -450, behavior: 'instant' });
    scroll.mockRestore();
  });

  it('moves the panel when the width changes and keeps the selection', () => {
    button('nvd').click();
    screen.set(false);
    expect(region().parentElement!.hasAttribute('data-panel-home')).toBe(true);
    expect(panelText()).toBe('panel nvd');
    screen.set(true);
    expect(region().parentElement).toBe(button('nvd').closest('li'));
  });
});

// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { init } from '../src/client/stream-explorer.ts';

const graph = {
  edges: [
    { from: 'a', to: 'b', slug: 'a--b' },
    { from: 'b', to: 'c', slug: 'b--c' },
    { from: 'a', to: 'c', slug: 'a--c' },
  ],
  names: { a: 'A <1>', b: 'B', c: 'C' },
};
const options = Object.entries(graph.names).map(([key]) => `<option value="${key}">${key}</option>`).join('');
const cells = graph.edges
  .map((edge) => `<template data-hop="${edge.slug}"><tr><th scope="col">${edge.slug}</th><td>cpe of ${edge.slug}</td></tr></template>`)
  .join('');
const MARKUP = `
  <div data-root>
    <form data-controls hidden><select name="from">${options}</select><select name="to">${options}</select></form>
    <p data-status>server</p>
    <div data-results><p>server paths</p></div>
    <script type="application/json" data-graph>${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>
    <template data-skeleton><section class="stream"><h3></h3><table>
      <thead><tr><th>Field</th></tr></thead><tbody><tr data-field="cpe"><th>CPE</th></tr></tbody>
    </table></section></template>
    ${cells}
  </div>`;

const root = () => document.querySelector<HTMLElement>('[data-root]')!;
const select = (name: string) => root().querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
const titles = () => [...root().querySelectorAll('[data-results] h3')].map((title) => title.textContent);
const status = () => root().querySelector('[data-status]')!.textContent;
function choose(name: string, value: string) {
  select(name).value = value;
  select(name).dispatchEvent(new Event('change', { bubbles: true }));
}
function start(query = '') {
  history.replaceState(null, '', `/streams/${query}`);
  document.body.innerHTML = MARKUP;
  select('to').value = 'c';
  root().querySelector('form')!.querySelectorAll('select')[1]!.querySelector('option[value="c"]')!.setAttribute('selected', '');
  init(root());
}

describe('stream explorer', () => {
  it('keeps the server’s paths until something is chosen', () => {
    start();
    expect(root().querySelector('form')!.hidden).toBe(false);
    expect(root().querySelector('[data-results]')!.textContent).toBe('server paths');
  });

  it('builds a table per path from the templates', () => {
    start();
    choose('from', 'a');
    expect(titles()).toEqual(['A <1> → C', 'A <1> → B → C']);
    const long = root().querySelectorAll('[data-results] table')[1]!;
    expect([...long.querySelectorAll('thead th')].map((cell) => cell.textContent)).toEqual(['Field', 'a--b', 'b--c']);
    expect([...long.querySelectorAll('tbody td')].map((cell) => cell.textContent)).toEqual(['cpe of a--b', 'cpe of b--c']);
    expect(status()).toBe('2 paths');
    expect(location.search).toBe('?from=a&to=c');
  });

  it('restores the query string', () => {
    start('?from=b&to=c');
    expect(select('from').value).toBe('b');
    expect(titles()).toEqual(['B → C']);
    expect(status()).toBe('1 path');
  });

  it('ignores unknown values', () => {
    start('?from=zz&to=__proto__');
    expect(select('from').value).toBe('a');
    expect(select('to').value).toBe('c');
    expect(root().querySelector('[data-results]')!.textContent).toBe('server paths');
  });

  it('says when there is no path', () => {
    start('?from=c&to=a');
    expect(titles()).toEqual([]);
    expect(status()).toBe('No path leads from C to A <1>.');
    choose('to', 'c');
    expect(status()).toBe('Pick two different ends.');
  });
});

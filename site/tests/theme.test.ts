import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = path.join(import.meta.dirname, '..', 'src');
const styles = readFileSync(path.join(source, 'styles', 'global.css'), 'utf8');

/** The custom properties of the `:root` blocks, light and as overridden for dark. */
function tokens() {
  const read = (block: string) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1]!, match[2]!.trim()]));
  const blocks = [...styles.matchAll(/:root\s*\{([^}]*)\}/g)].map((match) => read(match[1]!));
  return { light: blocks[0]!, dark: { ...blocks[0]!, ...blocks[1]! } };
}

function luminance(hex: string): number {
  const channels = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)!.slice(1);
  const [r, g, b] = channels.map((part) => {
    const value = parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(one: string, other: string): number {
  const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (high! + 0.05) / (low! + 0.05);
}

describe.each(['light', 'dark'] as const)('the %s colours', (mode) => {
  const value = tokens()[mode];

  it.each([
    ['--ink', '--plane'],
    ['--ink', '--surface'],
    ['--ink-2', '--plane'],
    ['--accent', '--plane'],
    ['--on-band', '--band'],
  ])('%s reads on %s', (text, ground) => {
    expect(contrast(value[text]!, value[ground]!)).toBeGreaterThanOrEqual(4.5);
  });

  it('draws curves and control borders that show', () => {
    expect(contrast(value['--axis']!, value['--plane']!)).toBeGreaterThanOrEqual(3);
  });
});

describe('the look', () => {
  const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(css|astro)$/.test(name));

  it.each(files)('%s uses no uppercase labels and loads nothing from elsewhere', (name) => {
    const text = readFileSync(path.join(source, name), 'utf8');
    expect(text).not.toMatch(/text-transform:\s*uppercase/);
    expect(text).not.toMatch(/url\(\s*['"]?(?:https?:)?\/\//);
    expect(text).not.toMatch(/@import\s+(?:url\()?\s*['"](?:https?:)?\/\//);
  });
});

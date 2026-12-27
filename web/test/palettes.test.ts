/**
 * Every palette must stay readable in both themes (WCAG AA, FRONTEND.md §2.1). The e2e axe checks only see the
 * default palette, so the colours are checked here, straight from the CSS.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTE_BAR_COLOURS, PALETTES, type Palette } from '../src/lib/appearance.js';

type Tokens = Record<string, string>;

/** The colour tokens each selector sets, from both files. */
const rules = new Map<string, Tokens>();
for (const file of ['tokens.css', 'palettes.css']) {
  const css = readFileSync(new URL(`../src/styles/${file}`, import.meta.url), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  );
  for (const [, selector = '', body = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const tokens = [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)];
    rules.set(selector.trim(), Object.fromEntries(tokens.map(([, name, value]) => [name, value])));
  }
}

function rule(selector: string): Tokens {
  const found = rules.get(selector);
  if (!found) throw new Error(`No rule for ${selector}`);
  return found;
}

const root = (palette: Palette) =>
  palette === 'paper' ? ':root' : `:root[data-palette='${palette}']`;
const darkChosen = (palette: Palette) => rule(`${root(palette)}[data-theme='dark']`);
const darkDevice = (palette: Palette) => rule(`${root(palette)}:not([data-theme='light'])`);

/** What the page ends up with: the default's tokens under the palette's own. */
const light = (palette: Palette): Tokens => ({ ...rule(':root'), ...rule(root(palette)) });
const dark = (palette: Palette): Tokens => ({
  ...light(palette),
  ...darkChosen('paper'),
  ...darkChosen(palette),
});

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text on background pairs below `least`, as readable lines. */
function tooFaint(tokens: Tokens, texts: string[], backgrounds: string[], least: number): string[] {
  return texts.flatMap((text) =>
    backgrounds.flatMap((background) => {
      const [a, b] = [tokens[text], tokens[background]];
      if (!a || !b) throw new Error(`Missing token: ${text} or ${background}`);
      const [high = 0, low = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      const ratio = (high + 0.05) / (low + 0.05);
      return ratio < least ? [`${text} on ${background}: ${ratio.toFixed(2)}`] : [];
    }),
  );
}

const SURFACES = ['bg', 'surface', 'surface-2'];
const LEADERS = [0, 1, 2, 3, 4, 5].map((n) => `leader-${n}`);

describe.each(PALETTES)('the %s palette', (palette) => {
  it.each([
    ['light', light],
    ['dark', dark],
  ])('is readable in %s', (_theme, tokensOf) => {
    const tokens = tokensOf(palette);
    expect([
      ...tooFaint(tokens, ['text', 'muted', 'primary'], [...SURFACES, 'primary-soft'], 4.5),
      ...tooFaint(tokens, ['green', 'amber', 'blue', 'danger'], SURFACES, 4.5),
      ...tooFaint(tokens, ['on-primary'], ['primary'], 4.5),
      ...tooFaint(tokens, LEADERS, SURFACES, 5),
    ]).toEqual([]);
  });

  it('is the same whether the device or the user chose dark', () => {
    expect(darkDevice(palette)).toEqual(darkChosen(palette));
  });

  it('gives the browser bar its own accent', () => {
    expect(PALETTE_BAR_COLOURS[palette]).toBe(light(palette).primary);
  });
});

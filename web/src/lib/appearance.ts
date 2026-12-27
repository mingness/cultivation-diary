/**
 * Text size, theme and palette (FRONTEND.md §2, spec §4.4). They are stored per user on the server and cached on
 * the device, so the first paint is already right before `GET /api/me` answers. Everything is sized in rem,
 * so setting the root font size scales the whole UI.
 */
import type { SessionUser } from '@diary/shared';
import { readPref, writePref } from './storage.js';

export type FontSize = SessionUser['fontSize'];
export type Theme = SessionUser['theme'];
export type Palette = SessionUser['palette'];

export const FONT_SIZES: readonly FontSize[] = [16, 18, 20, 22];
export const THEMES: readonly Theme[] = ['light', 'dark', 'system'];
/** Every palette, with the colour it gives the browser's or installed app's bar: its light `--primary`. */
export const PALETTE_BAR_COLOURS: Readonly<Record<Palette, string>> = {
  paper: '#7a4e24',
  lotus: '#8a4560',
  bamboo: '#4d6232',
  lake: '#36607a',
};
export const PALETTES = Object.keys(PALETTE_BAR_COLOURS) as readonly Palette[];
export const DEFAULT_APPEARANCE: Appearance = { fontSize: 18, theme: 'system', palette: 'paper' };

export interface Appearance {
  fontSize: FontSize;
  theme: Theme;
  palette: Palette;
}

/** Reads a cached appearance, ignoring anything that isn't a valid value. */
export function parseAppearance(
  fontSize: string | null,
  theme: string | null,
  palette: string | null,
): Appearance {
  const size = Number(fontSize);
  return {
    fontSize: (FONT_SIZES as readonly number[]).includes(size)
      ? (size as FontSize)
      : DEFAULT_APPEARANCE.fontSize,
    theme: (THEMES as readonly string[]).includes(theme ?? '')
      ? (theme as Theme)
      : DEFAULT_APPEARANCE.theme,
    palette: (PALETTES as readonly string[]).includes(palette ?? '')
      ? (palette as Palette)
      : DEFAULT_APPEARANCE.palette,
  };
}

export function cachedAppearance(): Appearance {
  return parseAppearance(readPref('fontSize'), readPref('theme'), readPref('palette'));
}

/** Applies the appearance to the page and remembers it on this device. */
export function applyAppearance({ fontSize, theme, palette }: Appearance): void {
  const root = document.documentElement;
  root.style.fontSize = `${fontSize}px`;
  // Without the attribute the CSS follows the device's light/dark preference.
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.dataset.theme = theme;
  root.dataset.palette = palette;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', PALETTE_BAR_COLOURS[palette]);
  writePref('fontSize', String(fontSize));
  writePref('theme', theme);
  writePref('palette', palette);
}

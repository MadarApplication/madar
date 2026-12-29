import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/** The raw values of one theme. Each block is read alone, so dark can never stand in for light. */
function block(start: string): Record<string, string> {
  const from = css.indexOf(`\n${start} {`);
  if (from < 0) throw new Error(`No block "${start}" in styles.css`);
  const text = css.slice(from, css.indexOf('\n}', from));
  return Object.fromEntries(
    [...text.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
  );
}
const light = block(':root');
const dark = { ...light, ...block("[data-theme='dark']") };
const names = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+): var\(--([\w-]+)\);/g)].map((m) => [m[1]!, m[2]!]),
);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(theme: Record<string, string>, a: string, b: string) {
  const [x, y] = [a, b].map((name) => {
    const value = theme[names[name]!];
    if (!value) throw new Error(`No colour "${name}"`);
    return luminance(value);
  }) as [number, number];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const GROUNDS = ['canvas', 'surface', 'sunken', 'selected'];
const TEXT: [string, string][] = [
  ...GROUNDS.flatMap((ground): [string, string][] => [
    ['ink', ground],
    ['muted', ground],
    ['accent-text', ground],
    ['danger', ground],
  ]),
  ['accent-text', 'accent-tint'],
  ['ink', 'accent-tint'],
  ['on-action', 'action'],
  ['on-action', 'action-hover'],
  ['on-danger', 'danger'],
  ['on-danger', 'danger-hover'],
  ...['success', 'warning', 'danger', 'info', 'neutral'].flatMap((tone): [string, string][] => [
    [tone, `${tone}-tint`],
    ['ink', `${tone}-tint`],
  ]),
  ...['frame', 'frame-hover', 'frame-active'].flatMap((ground): [string, string][] => [
    ['on-frame', ground],
    ['on-frame-muted', ground],
    ['frame-accent', ground],
  ]),
];
/** Edges of controls, focus rings and marks that carry meaning. */
const MARKS: [string, string][] = [
  ...['canvas', 'surface', 'sunken'].flatMap((ground): [string, string][] => [
    ['control', ground],
    ['focus', ground],
    ['icon', ground],
    ['accent', ground],
  ]),
  ...['accent', 'success-mark', 'warning-mark', 'danger-mark', 'chart-1', 'chart-2'].map(
    (mark): [string, string] => [mark, 'surface'],
  ),
  ['frame-late', 'frame'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('WCAG 2.2 AA, %s', (_, theme) => {
  it.each(TEXT)('text %s on %s', (fg, bg) =>
    expect(contrast(theme, fg, bg)).toBeGreaterThanOrEqual(4.5),
  );
  it.each(MARKS)('mark %s on %s', (fg, bg) =>
    expect(contrast(theme, fg, bg)).toBeGreaterThanOrEqual(3),
  );
});

it('gives every semantic colour a value in both themes', () => {
  for (const raw of Object.values(names)) {
    expect(light[raw], raw).toMatch(/^#/);
    expect(dark[raw], raw).toMatch(/^#/);
  }
});

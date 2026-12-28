import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const raw: Record<string, string> = Object.fromEntries(
  [...css.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]),
);
const semantic: Record<string, string> = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+): var\(--([\w-]+)\);/g)].map((m) => [m[1]!, raw[m[2]!]!]),
);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(semantic[a]!), luminance(semantic[b]!)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

describe('WCAG 2.2 AA', () => {
  it.each([
    ['ink', 'canvas'],
    ['ink', 'surface'],
    ['ink', 'sunken'],
    ['muted', 'canvas'],
    ['muted', 'surface'],
    ['on-action', 'action'],
    ['on-action', 'action-hover'],
    ['action', 'sunken'],
    ['on-next', 'next'],
    ['on-next', 'next-hover'],
    ['on-action', 'danger'],
    ['on-action', 'danger-hover'],
    ['on-frame', 'frame'],
    ['on-frame', 'frame-raised'],
    ['on-action', 'frame'],
    ['on-action', 'frame-raised'],
    // A former employee's badge, and links in a list.
    ['on-action', 'muted'],
    ['info', 'surface'],
    ['info', 'sunken'],
    ['muted', 'sunken'],
    ['muted', 'line'],
    ['frame-accent', 'frame'],
    ['success', 'success-tint'],
    ['warning', 'warning-tint'],
    ['danger', 'danger-tint'],
    ['danger', 'surface'],
    ['info', 'info-tint'],
    ['ink', 'danger-tint'],
  ])('text %s on %s', (fg, bg) => expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5));

  it.each([
    ['control', 'surface'],
    ['control', 'canvas'],
    ['action', 'line'],
    ['focus', 'sunken'],
    ['frame-accent', 'frame-raised'],
    ['focus', 'surface'],
    ['focus', 'canvas'],
    ['seal', 'surface'],
  ])('control edge %s on %s', (fg, bg) => expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3));
});

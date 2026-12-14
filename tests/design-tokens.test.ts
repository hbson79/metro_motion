import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('app/globals.css', 'utf8');

it('uses Seoul Subway Line 2 green for the line motif in both themes', () => {
  const light = css.slice(
    css.indexOf(":root,\n[data-theme='light']"),
    css.indexOf("[data-theme='dark']"),
  );
  const dark = css.slice(css.indexOf("[data-theme='dark']"), css.indexOf('* {'));
  for (const block of [light, dark]) expect(block).toMatch(/--line-color: #00a84d;/);
  for (const part of ['.route-train', '.mobile-train::before', '.line-train', '.rail-train'])
    expect(css).toMatch(new RegExp(`\\${part} \\{[^}]*background: var\\(--line-color\\)`));
});

it('no orange accent from the previous palette remains', () => {
  expect(css).not.toMatch(
    /#(ff7a33|ff9a63|ff9152|ffb38a|ff9a6366|c4470a|ab3d08|b2440a|e2570f|ecb596|fbe9df|6b3a1f|2b1c14)/i,
  );
});

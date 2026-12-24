// Checks the shell's stylesheets as plain text. Angular's own test runner
// (jsdom) never loads the global stylesheet, so this file runs under the
// root vitest instead, where it can read the files from disk.
import { readFileSync } from 'node:fs';
import { assert, describe, expect, it } from 'vitest';

function readCss(path: string): string {
  return readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const globalCss = readCss('../src/styles.css');
const shellCss = readCss('../src/app/features/organisation/shell/organisation-shell.component.css');
const registerCss = readCss('../src/app/features/tools/integrations/integration-register.component.css');

const tokens = new Map<string, string>();
for (const [, name, value] of globalCss.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
  tokens.set(name!, value!.trim());
}

// WCAG relative luminance of a #rrggbb colour.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

describe('theme tokens', () => {
  it('carry the primary palette, button mapping and radius from opencrane-preset.ts', () => {
    const palette = Object.fromEntries([...tokens].filter(([name]) => /^--oc-primary-\d+$/.test(name)));
    const shades = ['e9fbfe', 'cff6fb', '9eeaf4', '65d9e9', '2bc5d8', '0db5cc', '0a94a7', '0b7787', '105f6c', '124f59', '052f37'];
    const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
    expect(palette).toEqual(Object.fromEntries(steps.map((step, i) => [`--oc-primary-${step}`, `#${shades[i]}`])));
    expect(tokens.get('--oc-primary-contrast')).toBe('#16191a');
    expect(tokens.get('--oc-primary-hover')).toBe('var(--oc-accent-hover)');
    expect(tokens.get('--oc-primary-active')).toBe('var(--oc-primary-700)');
    expect(tokens.get('--oc-radius-button')).toBe('8px');
  });

  it('never refer to a token that is not defined (such as PrimeNG ones, which are not installed)', () => {
    const source = globalCss + shellCss + registerCss;
    const matches = Array.from(source.matchAll(/var\(\s*(--[\w-]+)/g));
    const used = matches.map(tokenName);
    const unique = Array.from(new Set(used));
    const missing = unique.filter(undefinedToken);
    expect(missing).toEqual([]);
  });
});

describe('shell buttons', () => {
  it('use the preset radius and a hover colour that keeps the dark text readable', () => {
    const buttonRadius = /\.button\s*\{[^}]*border-radius:\s*var\(--oc-radius-control\)/;
    const buttonHover = /\.button\.primary:hover\s*\{[^}]*background:\s*var\(--oc-accent-hover\)/;
    expect(registerCss).toMatch(buttonRadius);
    expect(registerCss).toMatch(buttonHover);

    const ink = luminance(tokens.get('--oc-primary-contrast')!);
    const hover = luminance(tokens.get('--oc-accent-hover')!);
    expect((hover + 0.05) / (ink + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('state text contrast', () => {
  it.each(['#ffffff', '#f6f8f8'])('meets 4.5:1 against %s', (surface) => {
    const text = luminance(tokens.get('--oc-accent-dark')!);
    const background = luminance(surface);
    expect((background + 0.05) / (text + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(tokens.get('--oc-focus-ring')).toBe('#0a8497');
  });
});

function checkNoticeContrast()
{
  const stateCss = readCss('../src/app/elements/status/shared-state.component.css');
  const specimenCss = readCss('../src/app/features/organisation/states/state-specimen.component.css');
  assert.match(stateCss, /\[data-glyph-name='spinner'\]\s*\{[^}]*var\(--oc-accent-dark\)/u);
  assert.match(stateCss, /\.state-action\s*\{[^}]*var\(--oc-accent-dark\)/u);
  assert.match(specimenCss, /\.interaction\s*\{[^}]*var\(--oc-accent-dark\)/u);
}

it('uses the accessible state text colour for checking, actions and the specimen',
  checkNoticeContrast);

it('keeps paused text readable and uses amber only for its glyph', () => {
  const stateCss = readCss('../src/app/elements/status/shared-state.component.css');
  const pausedText = luminance('#8a5d1f');
  const white = luminance('#ffffff');
  const raised = luminance('#f6f8f8');
  expect((white + 0.05) / (pausedText + 0.05)).toBeGreaterThanOrEqual(4.5);
  expect((raised + 0.05) / (pausedText + 0.05)).toBeGreaterThanOrEqual(4.5);
  expect(stateCss).toMatch(/\[data-glyph-name='paused'\] \.message\s*\{[^}]*#8a5d1f/u);
  expect(stateCss).toMatch(/\[data-glyph-name='paused'\] \.glyph\s*\{[^}]*#b0661a/u);
});

it('keeps stale row text at full opacity', () => {
  const staleBackground = /\.stale \.register-row\s*\{[^}]*background:\s*var\(--oc-neutral-soft\)/u;
  const staleOpacity = /\.stale \.register-row\s*\{[^}]*opacity:/u;
  expect(registerCss).toMatch(staleBackground);
  expect(registerCss).not.toMatch(staleOpacity);
});

function tokenName(match: RegExpMatchArray): string {
  return match[1]!;
}

function undefinedToken(name: string): boolean {
  return !tokens.has(name);
}

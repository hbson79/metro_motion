// @vitest-environment jsdom
import React from 'react';
import { it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { THEME_KEY, THEME_SCRIPT, readMode, resolveTheme, applyMode } from '../lib/theme';
import ThemeToggle from '../components/ThemeToggle';

let prefersDark = false;
const listeners = new Set<() => void>();
beforeEach(() => {
  prefersDark = false;
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      get matches() {
        return prefersDark;
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    })),
  );
});
afterEach(() => {
  cleanup();
  listeners.clear();
  vi.unstubAllGlobals();
});

it('resolves stored modes and falls back to system for unknown values', () => {
  expect(readMode(null)).toBe('system');
  expect(readMode('dark')).toBe('dark');
  expect(readMode('<script>')).toBe('system');
  expect(resolveTheme('system', true)).toBe('dark');
  expect(resolveTheme('system', false)).toBe('light');
  expect(resolveTheme('light', true)).toBe('light');
});

it('inline boot script applies the stored or system theme before paint', () => {
  localStorage.setItem(THEME_KEY, 'dark');
  new Function(THEME_SCRIPT)();
  expect(document.documentElement.dataset.theme).toBe('dark');
  localStorage.setItem(THEME_KEY, 'garbage');
  prefersDark = false;
  new Function(THEME_SCRIPT)();
  expect(document.documentElement.dataset.theme).toBe('light');
});

it('applyMode persists the choice and sets data-theme and color-scheme', () => {
  applyMode('dark');
  expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(document.documentElement.style.colorScheme).toBe('dark');
});

it('segmented toggle switches modes and keeps every instance in sync', () => {
  render(
    <>
      <ThemeToggle />
      <ThemeToggle />
    </>,
  );
  const groups = screen.getAllByRole('group', { name: '화면 모드' });
  expect(groups).toHaveLength(2);
  const dark = screen.getAllByRole('button', { name: '다크' });
  expect(screen.getAllByRole('button', { name: '시스템' })[0].getAttribute('aria-pressed')).toBe(
    'true',
  );
  fireEvent.click(dark[0]);
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(dark[1].getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getAllByRole('button', { name: '라이트' })[1]);
  expect(localStorage.getItem(THEME_KEY)).toBe('light');
  expect(dark[0].getAttribute('aria-pressed')).toBe('false');
});

it('system mode follows operating system changes', () => {
  render(<ThemeToggle />);
  fireEvent.click(screen.getByRole('button', { name: '시스템' }));
  expect(document.documentElement.dataset.theme).toBe('light');
  prefersDark = true;
  act(() => listeners.forEach((fn) => fn()));
  expect(document.documentElement.dataset.theme).toBe('dark');
  fireEvent.click(screen.getByRole('button', { name: '라이트' }));
  act(() => listeners.forEach((fn) => fn()));
  expect(document.documentElement.dataset.theme).toBe('light');
});

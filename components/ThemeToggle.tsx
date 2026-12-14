'use client';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import {
  THEME_LABELS,
  THEME_MODES,
  applyMode,
  getModeSnapshot,
  getServerModeSnapshot,
  subscribeMode,
  syncDocumentTheme,
} from '../lib/theme';

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const mode = useSyncExternalStore(subscribeMode, getModeSnapshot, getServerModeSnapshot);
  // React's dev Strict Mode remount resets <html> attributes set by the boot script.
  useLayoutEffect(syncDocumentTheme, []);
  return (
    <div className={`theme-switch ${className}`} role="group" aria-label="화면 모드">
      {THEME_MODES.map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => applyMode(m)}>
          {THEME_LABELS[m]}
        </button>
      ))}
    </div>
  );
}

import { useEffect, useState } from 'react';

export type Mode = 'system' | 'light' | 'dark';
export type Variant = 'default' | 'sepia' | 'slate' | 'oled';
export type Accent = 'blue' | 'violet' | 'teal' | 'pink' | 'orange';
export interface ThemePrefs { mode: Mode; variant: Variant; accent: Accent }

const KEY = 'vigilo.theme';
const read = (): ThemePrefs => ({ mode: 'system', variant: 'default', accent: 'blue', ...JSON.parse(localStorage.getItem(KEY) || '{}') });

export function applyTheme(t: ThemePrefs) {
  const r = document.documentElement;
  const dark = t.mode === 'dark' || (t.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  // Sepia is a light variant; slate and OLED are dark ones (as in ZipCraft).
  const forcedDark = t.variant === 'slate' || t.variant === 'oled';
  const forcedLight = t.variant === 'sepia';
  r.dataset.theme = forcedDark ? 'dark' : forcedLight ? 'light' : dark ? 'dark' : 'light';
  if (t.variant === 'default') delete r.dataset.variant;
  else r.dataset.variant = t.variant;
  if (t.accent === 'blue') delete r.dataset.accent;
  else r.dataset.accent = t.accent;
}

export function useTheme(): [ThemePrefs, (p: Partial<ThemePrefs>) => void] {
  const [prefs, setPrefs] = useState<ThemePrefs>(read);
  useEffect(() => {
    applyTheme(prefs);
    localStorage.setItem(KEY, JSON.stringify(prefs));
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme(prefs);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [prefs]);
  return [prefs, (p) => setPrefs((cur) => ({ ...cur, ...p }))];
}

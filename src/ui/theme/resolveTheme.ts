import { useLayoutEffect, useState } from 'react';
import type { ResolvedTheme, ThemePreference } from '../../contracts';
const query = '(prefers-color-scheme: dark)';
export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  return preference === 'system' ? (window.matchMedia?.(query)?.matches ? 'dark' : 'light') : preference;
}
export function applyTheme(preference: ThemePreference) {
  const theme = resolveTheme(preference);
  document.documentElement.dataset.theme = theme;
  return theme;
}
export function useTheme(preference: ThemePreference) {
  const [theme, setTheme] = useState(() => resolveTheme(preference));
  useLayoutEffect(() => {
    const sync = () => setTheme(applyTheme(preference));
    const media = preference === 'system' ? window.matchMedia?.(query) : undefined;
    media?.addEventListener('change', sync);
    sync();
    return () => media?.removeEventListener('change', sync);
  }, [preference]);
  return theme;
}

/**
 * Light / dark mode.
 *
 * The person picks System, Light or Dark (saved in localStorage). "System"
 * follows the colour mode Jira sets on <html data-color-mode> once Forge
 * theming is enabled, and otherwise the OS prefers-color-scheme setting.
 * The resolved mode is written to <html data-syntra-theme>, which tokens.css
 * reads. We use our own attribute so we never fight Atlassian's data-theme.
 */
import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
export type ThemeMode = 'light' | 'dark';

const KEY = 'syntra.theme';
const ORDER: ThemePref[] = ['system', 'light', 'dark'];

export function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function savePref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage blocked: the choice lasts for this view only */
  }
}

function systemMode(): ThemeMode {
  const host = document.documentElement.getAttribute('data-color-mode');
  if (host === 'dark' || host === 'light') return host;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolve(pref: ThemePref): ThemeMode {
  return pref === 'system' ? systemMode() : pref;
}

export function applyTheme(pref: ThemePref = readPref()) {
  document.documentElement.setAttribute('data-syntra-theme', resolve(pref));
}

export const nextPref = (p: ThemePref): ThemePref => ORDER[(ORDER.indexOf(p) + 1) % ORDER.length];

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const [mode, setMode] = useState<ThemeMode>(() => resolve(pref));

  useEffect(() => {
    const update = () => {
      const m = resolve(pref);
      document.documentElement.setAttribute('data-syntra-theme', m);
      setMode(m);
    };
    update();
    if (pref !== 'system') return;
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', update);
    const obs = new MutationObserver(update);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    return () => {
      mq?.removeEventListener?.('change', update);
      obs.disconnect();
    };
  }, [pref]);

  const cycle = () => {
    const n = nextPref(pref);
    savePref(n);
    setPref(n);
  };

  return { pref, mode, cycle };
}

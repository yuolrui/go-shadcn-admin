import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

export type AccentPresetKey = 'cobalt' | 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate' | 'custom';

export interface AccentPreset {
  key: Exclude<AccentPresetKey, 'custom'>;
  label: string;
  light: string;
  dark: string;
  brandSurface: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { key: 'cobalt', label: '钴蓝', light: '#2563eb', dark: '#3b82f6', brandSurface: '#0f1f4b' },
  { key: 'emerald', label: '翡翠', light: '#059669', dark: '#10b981', brandSurface: '#063327' },
  { key: 'indigo', label: '靛紫', light: '#4f46e5', dark: '#6366f1', brandSurface: '#1e1b4b' },
  { key: 'amber', label: '琥珀', light: '#d97706', dark: '#f59e0b', brandSurface: '#3b2004' },
  { key: 'rose', label: '玫瑰', light: '#e11d48', dark: '#f43f5e', brandSurface: '#3d0b1e' },
  { key: 'slate', label: '石墨', light: '#18181b', dark: '#e4e4e7', brandSurface: '#09090b' },
];

const THEME_STORAGE_KEY = 'go_shadcn_admin_theme';
const ACCENT_STORAGE_KEY = 'go_shadcn_admin_accent';
const CUSTOM_HEX_STORAGE_KEY = 'go_shadcn_admin_custom_hex';

function getSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function normalizeHex(hex: string): string {
  const cleaned = hex.trim();
  return /^#[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toLowerCase() : '#2563eb';
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex).slice(1);
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function getReadableForeground(hex: string): string {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.45 ? '#0f172a' : '#ffffff';
}

function mixHex(base: string, target: string, ratio: number): string {
  const [r1, g1, b1] = hexToRgb(base);
  const [r2, g2, b2] = hexToRgb(target);
  const r = Math.round(r1 + (r2 - r1) * ratio);
  const g = Math.round(g1 + (g2 - g1) * ratio);
  const b = Math.round(b1 + (b2 - b1) * ratio);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  accent: AccentPresetKey;
  customColor: string;
  primaryColor: string;
  brandSurfaceColor: string;
  chartPalette: string[];
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setAccent: (accent: AccentPresetKey) => void;
  setCustomColor: (hex: string) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore storage errors
    }
    return 'light';
  });

  const [accent, setAccentState] = useState<AccentPresetKey>(() => {
    try {
      const saved = localStorage.getItem(ACCENT_STORAGE_KEY) as AccentPresetKey | null;
      if (
        saved === 'cobalt' ||
        saved === 'emerald' ||
        saved === 'indigo' ||
        saved === 'amber' ||
        saved === 'rose' ||
        saved === 'slate' ||
        saved === 'custom'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'cobalt';
  });

  const [customColor, setCustomColorState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_HEX_STORAGE_KEY);
      if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) return saved.toLowerCase();
    } catch {
      // ignore storage errors
    }
    return '#0ea5e9';
  });

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    theme === 'system' ? getSystemTheme() : theme,
  );

  useEffect(() => {
    const applyMode = () => {
      const next = theme === 'system' ? getSystemTheme() : theme;
      setResolvedTheme(next);
      const root = document.documentElement;
      if (next === 'dark') {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    };
    applyMode();

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyMode);
      return () => mq.removeEventListener('change', applyMode);
    }
  }, [theme]);

  const { primaryColor, brandSurfaceColor } = useMemo(() => {
    if (accent === 'custom') {
      const norm = normalizeHex(customColor);
      return {
        primaryColor: norm,
        brandSurfaceColor: mixHex(norm, '#090b10', 0.72),
      };
    }
    const preset = ACCENT_PRESETS.find((p) => p.key === accent) ?? ACCENT_PRESETS[0];
    return {
      primaryColor: resolvedTheme === 'dark' ? preset.dark : preset.light,
      brandSurfaceColor: preset.brandSurface,
    };
  }, [accent, customColor, resolvedTheme]);

  useEffect(() => {
    const root = document.documentElement;
    const fg = getReadableForeground(primaryColor);
    root.style.setProperty('--primary', primaryColor);
    root.style.setProperty('--primary-foreground', fg);
    root.style.setProperty('--ring', primaryColor);
  }, [primaryColor]);

  const chartPalette = useMemo(() => {
    const companions =
      accent === 'emerald'
        ? ['#0ea5e9', '#f59e0b', '#6366f1']
        : accent === 'rose'
          ? ['#f97316', '#8b5cf6', '#0ea5e9']
          : accent === 'amber'
            ? ['#2563eb', '#10b981', '#8b5cf6']
            : accent === 'indigo'
              ? ['#06b6d4', '#10b981', '#f59e0b']
              : accent === 'slate'
                ? ['#64748b', '#94a3b8', '#475569']
                : ['#06b6d4', '#10b981', '#f59e0b'];
    return [primaryColor, ...companions, '#8b5cf6', '#ec4899'];
  }, [accent, primaryColor]);

  const setTheme = (next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const toggleTheme = () => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const setAccent = (next: AccentPresetKey) => {
    setAccentState(next);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const setCustomColor = (hex: string) => {
    const norm = normalizeHex(hex);
    setCustomColorState(norm);
    setAccentState('custom');
    try {
      localStorage.setItem(CUSTOM_HEX_STORAGE_KEY, norm);
      localStorage.setItem(ACCENT_STORAGE_KEY, 'custom');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        accent,
        customColor,
        primaryColor,
        brandSurfaceColor,
        chartPalette,
        setTheme,
        toggleTheme,
        setAccent,
        setCustomColor,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

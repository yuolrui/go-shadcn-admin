import { useState } from 'react';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { ACCENT_PRESETS, useTheme, type ThemeMode } from '@/src/hooks/use-theme';
import { cn } from '@/src/lib/utils';

export function ThemeSwitcher() {
  const [open, setOpen] = useState(false);
  const {
    theme,
    resolvedTheme,
    accent,
    customColor,
    primaryColor,
    setTheme,
    setAccent,
    setCustomColor,
  } = useTheme();

  const modes: Array<{ key: ThemeMode; label: string; icon: typeof Sun }> = [
    { key: 'light', label: '浅色', icon: Sun },
    { key: 'dark', label: '深色', icon: Moon },
    { key: 'system', label: '系统', icon: Monitor },
  ];

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="自定义主题与配色"
        onClick={() => setOpen((prev) => !prev)}
        className="relative"
      >
        <Palette className="h-4 w-4" />
        <span
          className="absolute bottom-1.5 right-1.5 h-1.5 w-1.5 rounded-full ring-1 ring-background"
          style={{ backgroundColor: primaryColor }}
        />
      </Button>

      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-40 mt-2 w-64 rounded-lg border border-border bg-popover p-4 shadow-xl">
            <div className="space-y-4">
              {/* Theme mode */}
              <div>
                <div className="mb-2 text-xs font-medium text-foreground">外观模式</div>
                <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-0.5">
                  {modes.map((m) => {
                    const Icon = m.icon;
                    const active = theme === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setTheme(m.key)}
                        className={cn(
                          'flex items-center justify-center gap-1 rounded py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                          active
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Vibrant Accent Presets */}
              <div>
                <div className="mb-2 text-xs font-medium text-foreground">主题强调色</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ACCENT_PRESETS.map((preset) => {
                    const swatch = resolvedTheme === 'dark' ? preset.dark : preset.light;
                    const active = accent === preset.key;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => setAccent(preset.key)}
                        className={cn(
                          'flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors cursor-pointer whitespace-nowrap',
                          active
                            ? 'border-primary bg-sidebar-accent font-medium text-foreground'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <span
                          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full"
                          style={{ backgroundColor: swatch }}
                        >
                          {active ? (
                            <Check
                              className={cn(
                                'h-2.5 w-2.5 stroke-[3]',
                                preset.key === 'slate' && resolvedTheme === 'dark'
                                  ? 'text-zinc-900'
                                  : 'text-white',
                              )}
                            />
                          ) : null}
                        </span>
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Hex Color Picker */}
              <div className="border-t border-border pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="custom-accent-picker"
                    className="text-xs font-medium text-foreground"
                  >
                    自定义颜色
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] uppercase text-muted-foreground">
                      {accent === 'custom' ? customColor : primaryColor}
                    </span>
                    <input
                      id="custom-accent-picker"
                      type="color"
                      value={accent === 'custom' ? customColor : primaryColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                      className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent p-0.5"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, LogOut, Moon, Search, Sun, User } from 'lucide-react';
import { toast } from 'sonner';
import { MenuIcon } from '@/src/components/business/icon-map';
import { useTheme } from '@/src/hooks/use-theme';
import { cn } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { MenuDTO } from '@/src/types';

interface CommandItem {
  id: string;
  label: string;
  subtitle?: string;
  group: string;
  iconName?: string;
  customIcon?: 'user' | 'theme' | 'logout';
  onSelect: () => void;
}

function flattenRouteMenus(menus: MenuDTO[], parentLabel = ''): Array<{ name: string; path: string; icon: string; parent: string }> {
  const out: Array<{ name: string; path: string; icon: string; parent: string }> = [];
  for (const m of menus) {
    if (m.status !== 1 || m.type === 'button' || m.hidden) continue;
    if (m.type === 'menu' && m.path) {
      out.push({ name: m.name, path: m.path, icon: m.icon, parent: parentLabel });
    }
    if (m.children?.length) {
      out.push(...flattenRouteMenus(m.children, m.name));
    }
  }
  return out;
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const { menus, logout } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const allItems = useMemo<CommandItem[]>(() => {
    const routeItems: CommandItem[] = flattenRouteMenus(menus).map((m) => ({
      id: `route-${m.path}`,
      label: m.name,
      subtitle: m.parent ? `${m.parent} · ${m.path}` : m.path,
      group: '页面跳转',
      iconName: m.icon,
      onSelect: () => {
        navigate(m.path);
        onOpenChange(false);
      },
    }));

    const quickActions: CommandItem[] = [
      {
        id: 'action-profile',
        label: '个人中心',
        subtitle: '修改资料与登录密码',
        group: '快捷操作',
        customIcon: 'user',
        onSelect: () => {
          navigate('/profile');
          onOpenChange(false);
        },
      },
      {
        id: 'action-theme',
        label: resolvedTheme === 'dark' ? '切换为浅色模式' : '切换为深色模式',
        subtitle: '立即切换全局明暗外观',
        group: '快捷操作',
        customIcon: 'theme',
        onSelect: () => {
          toggleTheme();
          onOpenChange(false);
        },
      },
      {
        id: 'action-logout',
        label: '退出登录',
        subtitle: '清空当前内存会话并返回登录页',
        group: '快捷操作',
        customIcon: 'logout',
        onSelect: () => {
          onOpenChange(false);
          void logout().then(() => {
            toast.success('已安全退出登录');
            navigate('/login', { replace: true });
          });
        },
      },
    ];

    return [...routeItems, ...quickActions];
  }, [menus, navigate, onOpenChange, resolvedTheme, toggleTheme, logout]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.subtitle?.toLowerCase().includes(q) ?? false) ||
        item.group.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[14vh]"
      role="dialog"
      aria-modal="true"
      aria-label="快捷命令面板"
    >
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={() => onOpenChange(false)}
      />
      <div
        className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索菜单页面或快捷操作..."
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-[320px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              未找到匹配的菜单或操作
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIndex;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              return (
                <div key={item.id}>
                  {item.group !== prevGroup ? (
                    <div className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
                      {item.group}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm transition-colors cursor-pointer',
                      active
                        ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                        : 'text-foreground hover:bg-muted/60',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.customIcon === 'user' ? (
                        <User className="h-4 w-4 shrink-0 opacity-75" />
                      ) : item.customIcon === 'theme' ? (
                        resolvedTheme === 'dark' ? (
                          <Sun className="h-4 w-4 shrink-0 opacity-75" />
                        ) : (
                          <Moon className="h-4 w-4 shrink-0 opacity-75" />
                        )
                      ) : item.customIcon === 'logout' ? (
                        <LogOut className="h-4 w-4 shrink-0 text-destructive" />
                      ) : (
                        <MenuIcon name={item.iconName} className="h-4 w-4 shrink-0 opacity-75" />
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.label}</div>
                        {item.subtitle ? (
                          <div className="truncate font-mono text-[11px] text-muted-foreground">
                            {item.subtitle}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    {active ? (
                      <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    ) : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

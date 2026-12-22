import { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu as MenuIconBtn,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Shield,
  User as UserIcon,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CommandPalette } from '@/src/components/business/command-palette';
import { MenuIcon } from '@/src/components/business/icon-map';
import { NoticeBell } from '@/src/components/business/notice-bell';
import { ThemeSwitcher } from '@/src/components/business/theme-switcher';
import { Button } from '@/src/components/ui/button';
import { useSiteConfig } from '@/src/hooks/use-site-config';
import { cn } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { MenuDTO } from '@/src/types';

const SIDEBAR_STORAGE_KEY = 'go_shadcn_admin_sidebar_collapsed';

function findBreadcrumb(menus: MenuDTO[], pathname: string): string[] {
  const walk = (nodes: MenuDTO[], trail: string[]): string[] | null => {
    for (const node of nodes) {
      const nextTrail = [...trail, node.name];
      if (node.path && pathname === node.path) {
        return nextTrail;
      }
      if (node.children?.length) {
        const hit = walk(node.children, nextTrail);
        if (hit) return hit;
      }
    }
    return null;
  };
  const found = walk(menus, []);
  if (found) return found;
  if (pathname === '/profile') return ['个人中心'];
  if (pathname === '/403') return ['无访问权限'];
  return ['控制台'];
}

export function DefaultLayout() {
  const { user, roles, menus, logout } = useAuth();
  const { config: siteConfig } = useSiteConfig();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDirs, setOpenDirs] = useState<Record<number, boolean>>({ 2: true });
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  const visibleMenus = useMemo(
    () => menus.filter((m) => !m.hidden && m.status === 1 && m.type !== 'button'),
    [menus],
  );

  const breadcrumbs = useMemo(
    () => findBreadcrumb(menus, location.pathname),
    [menus, location.pathname],
  );

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  };

  const toggleDir = (id: number) => {
    setOpenDirs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleLogout = async () => {
    await logout();
    toast.success('已安全退出登录');
    navigate('/login', { replace: true });
  };

  const renderSidebarNav = (isMobile = false) => {
    const compact = collapsed && !isMobile;
    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {/* Brand header */}
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-sidebar-border px-4',
            compact ? 'justify-center px-2' : 'justify-between',
          )}
        >
          <Link
            to="/dashboard"
            onClick={() => isMobile && setMobileOpen(false)}
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Shield className="h-4 w-4" />
            </div>
            {!compact ? (
              <span className="truncate text-sm font-semibold tracking-tight whitespace-nowrap">
                {siteConfig.siteName}
              </span>
            ) : null}
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="关闭菜单"
              className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Dynamic Menu Tree */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {visibleMenus.map((item) => {
            const visibleChildren = (item.children ?? []).filter(
              (c) => !c.hidden && c.status === 1 && c.type !== 'button',
            );

            if (item.type === 'directory' || visibleChildren.length > 0) {
              const isOpen = openDirs[item.id] ?? true;
              const childActive = visibleChildren.some((c) => location.pathname === c.path);

              if (compact) {
                return (
                  <div key={item.id} className="space-y-1">
                    {visibleChildren.map((child) => (
                      <NavLink
                        key={child.id}
                        to={child.path}
                        title={child.name}
                        className={({ isActive }) =>
                          cn(
                            'flex h-9 w-full items-center justify-center rounded-md transition-colors duration-150',
                            isActive
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                          )
                        }
                      >
                        <MenuIcon name={child.icon} className="h-4 w-4 shrink-0" />
                      </NavLink>
                    ))}
                  </div>
                );
              }

              return (
                <div key={item.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => toggleDir(item.id)}
                    className={cn(
                      'flex h-9 w-full items-center justify-between rounded-md px-2.5 text-sm font-medium transition-colors duration-150 cursor-pointer',
                      childActive
                        ? 'text-foreground'
                        : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                    )}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <MenuIcon name={item.icon} className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    )}
                  </button>

                  {isOpen ? (
                    <div className="ml-4 space-y-0.5 border-l border-sidebar-border pl-2.5">
                      {visibleChildren.map((child) => (
                        <NavLink
                          key={child.id}
                          to={child.path}
                          onClick={() => isMobile && setMobileOpen(false)}
                          className={({ isActive }) =>
                            cn(
                              'flex h-8.5 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors duration-150 whitespace-nowrap',
                              isActive
                                ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                                : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground',
                            )
                          }
                        >
                          <MenuIcon name={child.icon} className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{child.name}</span>
                        </NavLink>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            }

            return (
              <NavLink
                key={item.id}
                to={item.path}
                title={compact ? item.name : undefined}
                onClick={() => isMobile && setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex h-9 items-center rounded-md text-sm font-medium transition-colors duration-150 whitespace-nowrap',
                    compact ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  )
                }
              >
                <MenuIcon name={item.icon} className="h-4 w-4 shrink-0" />
                {!compact ? <span className="truncate">{item.name}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        {/* Bottom sidebar info */}
        {!compact ? (
          <div className="border-t border-sidebar-border px-4 py-3 text-xs text-muted-foreground">
            <div className="truncate font-medium text-foreground">{user?.nickname}</div>
            <div className="mt-0.5 truncate">
              {roles.map((r) => r.roleName).join(' · ') || '未分配角色'}
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen w-full bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:sticky lg:top-0 lg:flex lg:h-screen shrink-0 flex-col border-r border-sidebar-border transition-[width] duration-200',
          collapsed ? 'w-[60px]' : 'w-[240px]',
        )}
      >
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-10 w-[260px] border-r border-sidebar-border shadow-xl">
            {renderSidebarNav(true)}
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background/95 px-4 backdrop-blur lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label="打开菜单"
              onClick={() => setMobileOpen(true)}
            >
              <MenuIconBtn className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden lg:inline-flex"
              aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
              onClick={toggleCollapsed}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </Button>

            <div className="h-4 w-px bg-border" aria-hidden="true" />

            <nav aria-label="面包屑" className="flex min-w-0 items-center gap-1.5 text-sm">
              {breadcrumbs.map((label, idx) => (
                <span key={idx} className="flex items-center gap-1.5 truncate">
                  {idx > 0 ? (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : null}
                  <span
                    className={cn(
                      'truncate whitespace-nowrap',
                      idx === breadcrumbs.length - 1
                        ? 'font-medium text-foreground'
                        : 'text-muted-foreground',
                    )}
                  >
                    {label}
                  </span>
                </span>
              ))}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="打开快捷命令面板"
              className="hidden sm:flex h-8 items-center gap-2 rounded-md border border-border bg-muted/50 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              <span>快捷跳转</span>
              <kbd className="rounded border border-border bg-background px-1 font-mono text-[10px] text-muted-foreground">
                ⌘K
              </kbd>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="sm:hidden"
              aria-label="打开快捷命令面板"
              onClick={() => setCommandOpen(true)}
            >
              <Search className="h-4 w-4" />
            </Button>

            <NoticeBell />
            <ThemeSwitcher />

            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                className="flex h-8 items-center gap-2 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent cursor-pointer whitespace-nowrap"
              >
                <span className="max-w-[120px] truncate">{user?.nickname || user?.username}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>

              {userMenuOpen ? (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setUserMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full z-40 mt-1.5 w-48 rounded-md border border-border bg-popover p-1.5 shadow-lg">
                    <div className="border-b border-border px-2.5 py-2 mb-1">
                      <div className="truncate text-xs font-medium text-foreground">
                        {user?.nickname}
                      </div>
                      <div className="truncate font-mono text-[11px] text-muted-foreground">
                        {user?.username}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        navigate('/profile');
                      }}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-foreground hover:bg-accent cursor-pointer"
                    >
                      <UserIcon className="h-3.5 w-3.5 text-muted-foreground" />
                      个人中心
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        void handleLogout();
                      }}
                      className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-xs text-destructive hover:bg-accent cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      退出登录
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 px-4 py-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1360px]">
            <Outlet />
          </div>
        </main>
      </div>

      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}

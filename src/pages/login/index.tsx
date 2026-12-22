import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Shield } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { ThemeSwitcher } from '@/src/components/business/theme-switcher';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { useSiteConfig } from '@/src/hooks/use-site-config';
import { useTheme } from '@/src/hooks/use-theme';
import { loginFormSchema } from '@/src/lib/schemas';
import { useAuth } from '@/src/stores/auth-store';

type LoginFormValues = z.infer<typeof loginFormSchema>;

const DEMO_ACCOUNTS = [
  { label: '超级管理员', username: 'admin', password: 'Admin@123', desc: '全量菜单与接口权限' },
  { label: '用户查看员', username: 'operator', password: 'Operator@123', desc: '仅大盘与用户列表只读' },
  { label: '安全审计员', username: 'auditor', password: 'Auditor@123', desc: '大盘、字典只读与操作日志' },
];

export function LoginPage() {
  const { login, isLoading } = useAuth();
  const { brandSurfaceColor, primaryColor } = useTheme();
  const { config: siteConfig } = useSiteConfig();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);

  const fromPath =
    (location.state as { from?: string } | null)?.from || '/dashboard';

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    try {
      await login(values.username, values.password);
      toast.success('登录成功');
      navigate(fromPath === '/login' ? '/dashboard' : fromPath, { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '登录失败');
    }
  };

  const applyDemo = (username: string, password: string) => {
    setValue('username', username, { shouldValidate: true });
    setValue('password', password, { shouldValidate: true });
  };

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-12">
      {/* Left architectural brand panel */}
      <div
        className="relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:col-span-5 lg:flex transition-colors duration-300"
        style={{
          background: `linear-gradient(155deg, ${brandSurfaceColor} 0%, #090b10 100%)`,
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full opacity-25 blur-3xl transition-colors duration-300"
          style={{ backgroundColor: primaryColor }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full opacity-20 blur-3xl transition-colors duration-300"
          style={{ backgroundColor: primaryColor }}
        />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.08]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
              <path d="M 36 0 L 0 0 0 36" fill="none" stroke="currentColor" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>

        <div className="relative flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-zinc-100 text-zinc-950">
            <Shield className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold tracking-tight">{siteConfig.siteName}</span>
        </div>

        <div className="relative max-w-md space-y-5">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-balance">
            {siteConfig.siteSubtitle}
          </h1>
          <p className="text-sm leading-relaxed text-zinc-400">
            面向中小型与企业内部系统的轻量级 RBAC 后台骨架。完整实现用户、角色、动态菜单、字典配置与全链路操作审计，支持 Docker Compose 一键容器化交付。
          </p>

          <div className="grid grid-cols-2 gap-6 border-t border-zinc-800 pt-6 text-xs">
            <div>
              <div className="font-medium text-zinc-100">权限体系</div>
              <div className="mt-1 text-zinc-400">用户 · 角色 · 菜单/按钮三级 RBAC</div>
            </div>
            <div>
              <div className="font-medium text-zinc-100">审计安全</div>
              <div className="mt-1 text-zinc-400">密码加盐哈希 · 敏感参数自动脱敏</div>
            </div>
            <div>
              <div className="font-medium text-zinc-100">接口规范</div>
              <div className="mt-1 text-zinc-400">RESTful /api/v1 · 统一响应结构</div>
            </div>
            <div>
              <div className="font-medium text-zinc-100">部署编排</div>
              <div className="mt-1 text-zinc-400">Go + PostgreSQL + Nginx Compose</div>
            </div>
          </div>
        </div>

        <div className="relative text-xs text-zinc-500">
          RBAC Admin Platform · React + shadcn/ui + Go Architecture
        </div>
      </div>

      {/* Right login form panel */}
      <div className="relative flex flex-col items-center justify-center bg-background px-6 py-12 lg:col-span-7">
        <div className="absolute right-6 top-6">
          <ThemeSwitcher />
        </div>

        <div className="w-full max-w-[380px] space-y-6">
          <div className="space-y-1.5">
            <div className="mb-4 flex items-center gap-2 lg:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Shield className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold">go-shadcn-admin</span>
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-foreground">登录后台</h2>
            <p className="text-sm text-muted-foreground">输入您的账号与密码以进入管理控制台</p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-username">用户名</Label>
              <Input
                id="login-username"
                autoComplete="username"
                placeholder="例如 admin"
                {...register('username')}
              />
              {errors.username ? (
                <p className="text-xs text-destructive">{errors.username.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">密码</Label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="请输入密码"
                  className="pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password ? (
                <p className="text-xs text-destructive">{errors.password.message}</p>
              ) : null}
            </div>

            <Button type="submit" className="w-full" disabled={isLoading}>
              {isLoading ? '正在验证...' : '登录'}
            </Button>
          </form>

          {/* Quick role verification accounts */}
          <div className="border-t border-border pt-5">
            <div className="mb-2.5 text-xs font-medium text-muted-foreground">
              演示与权限测试账号（点击自动填入）
            </div>
            <div className="space-y-1.5">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => applyDemo(acc.username, acc.password)}
                  className="flex w-full items-center justify-between rounded-md border border-border bg-card px-3 py-2 text-left transition-colors hover:bg-accent cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-medium text-foreground">{acc.label}</div>
                    <div className="text-[11px] text-muted-foreground">{acc.desc}</div>
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {acc.username} / {acc.password}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

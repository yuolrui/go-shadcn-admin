import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, LogOut, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Skeleton } from '@/src/components/ui/skeleton';
import { apiRequest } from '@/src/lib/request';
import { changePasswordSchema, profileFormSchema } from '@/src/lib/schemas';
import { formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { SessionDTO } from '@/src/types';

type ProfileFormValues = z.infer<typeof profileFormSchema>;
type PasswordFormValues = z.infer<typeof changePasswordSchema>;

export function ProfilePage() {
  const queryClient = useQueryClient();
  const { user, roles, dataScope, refreshProfile, logout } = useAuth();
  const [revokeTarget, setRevokeTarget] = useState<SessionDTO | null>(null);

  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      nickname: user?.nickname ?? '',
      phone: user?.phone ?? '',
      email: user?.email ?? '',
      gender: (user?.gender === '1' || user?.gender === '2' ? user.gender : '0'),
    },
  });

  useEffect(() => {
    if (user) {
      profileForm.reset({
        nickname: user.nickname,
        phone: user.phone,
        email: user.email,
        gender: (user.gender === '1' || user.gender === '2' ? user.gender : '0'),
      });
    }
  }, [user, profileForm]);

  const pwForm = useForm<PasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { oldPassword: '', newPassword: '', confirmPassword: '' },
  });

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiRequest<SessionDTO[]>('get', '/auth/sessions'),
  });

  const updateProfileMutation = useMutation({
    mutationFn: (values: ProfileFormValues) =>
      apiRequest('put', '/auth/profile', { data: values }),
    onSuccess: async () => {
      toast.success('个人资料已更新');
      await refreshProfile();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const changePasswordMutation = useMutation({
    mutationFn: (values: PasswordFormValues) =>
      apiRequest('put', '/auth/password', {
        data: { oldPassword: values.oldPassword, newPassword: values.newPassword },
      }),
    onSuccess: () => {
      toast.success('密码修改成功');
      pwForm.reset();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeMySessionMutation = useMutation({
    mutationFn: (session: SessionDTO) =>
      apiRequest<null>('delete', `/auth/sessions/${encodeURIComponent(session.jti)}`),
    onSuccess: async (_res, session) => {
      setRevokeTarget(null);
      if (session.isCurrent) {
        toast.success('当前设备已下线，请重新登录');
        await logout();
        return;
      }
      toast.success('设备会话已下线');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['sessions'] }),
      ]);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">个人中心</h1>
        <p className="mt-1 text-xs text-muted-foreground">查看账号信息、更新联系资料、修改密码或管理活跃登录设备</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Account summary */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>账号概览</CardTitle>
            <CardDescription className="mt-1">当前登录会话的身份与角色</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-muted-foreground">用户名</span>
              <span className="font-mono font-medium text-foreground">{user?.username}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-muted-foreground">昵称</span>
              <span className="font-medium text-foreground">{user?.nickname}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-muted-foreground">所属部门</span>
              <span className="text-foreground">{user?.deptName || '未分配'}</span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-muted-foreground">所属角色</span>
              <span className="text-foreground">
                {roles.map((r) => r.roleName).join(' · ') || '-'}
              </span>
            </div>
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <span className="text-muted-foreground">数据权限范围</span>
              <span className="font-medium text-foreground">
                {dataScope?.summaryLabel || '全部数据'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">创建时间</span>
              <span className="font-mono text-muted-foreground tabular-nums">
                {formatDateTime(user?.createdAt)}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Edit profile & password */}
        <div className="lg:col-span-8 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>基本资料</CardTitle>
              <CardDescription className="mt-1">修改个人昵称、手机号、邮箱与性别</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={profileForm.handleSubmit((v) => updateProfileMutation.mutate(v))}
                className="grid gap-4 sm:grid-cols-2"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="pf-nickname">昵称 *</Label>
                  <Input id="pf-nickname" {...profileForm.register('nickname')} />
                  {profileForm.formState.errors.nickname ? (
                    <p className="text-xs text-destructive">
                      {profileForm.formState.errors.nickname.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pf-gender">性别</Label>
                  <Select id="pf-gender" {...profileForm.register('gender')}>
                    <option value="1">男</option>
                    <option value="2">女</option>
                    <option value="0">保密</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pf-phone">手机号</Label>
                  <Input id="pf-phone" {...profileForm.register('phone')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pf-email">邮箱</Label>
                  <Input id="pf-email" {...profileForm.register('email')} />
                  {profileForm.formState.errors.email ? (
                    <p className="text-xs text-destructive">
                      {profileForm.formState.errors.email.message}
                    </p>
                  ) : null}
                </div>
                <div className="sm:col-span-2 flex justify-end pt-1">
                  <Button type="submit" disabled={updateProfileMutation.isPending}>
                    {updateProfileMutation.isPending ? '保存中...' : '保存资料'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>修改密码</CardTitle>
              <CardDescription className="mt-1">需校验原密码，新密码至少 6 位</CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={pwForm.handleSubmit((v) => changePasswordMutation.mutate(v))}
                className="grid gap-4 sm:grid-cols-2"
              >
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="cp-old">原密码 *</Label>
                  <Input id="cp-old" type="password" {...pwForm.register('oldPassword')} />
                  {pwForm.formState.errors.oldPassword ? (
                    <p className="text-xs text-destructive">
                      {pwForm.formState.errors.oldPassword.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-new">新密码 *</Label>
                  <Input id="cp-new" type="password" {...pwForm.register('newPassword')} />
                  {pwForm.formState.errors.newPassword ? (
                    <p className="text-xs text-destructive">
                      {pwForm.formState.errors.newPassword.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cp-confirm">确认新密码 *</Label>
                  <Input id="cp-confirm" type="password" {...pwForm.register('confirmPassword')} />
                  {pwForm.formState.errors.confirmPassword ? (
                    <p className="text-xs text-destructive">
                      {pwForm.formState.errors.confirmPassword.message}
                    </p>
                  ) : null}
                </div>
                <div className="sm:col-span-2 flex justify-end pt-1">
                  <Button type="submit" disabled={changePasswordMutation.isPending}>
                    {changePasswordMutation.isPending ? '提交中...' : '更新密码'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Self-service active sessions */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
          <div>
            <CardTitle>我的活跃登录设备</CardTitle>
            <CardDescription className="mt-1">查看本人近期登录记录并可随时下线可疑设备</CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={sessionsQuery.isFetching}
            onClick={() => void sessionsQuery.refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${sessionsQuery.isFetching ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        </CardHeader>
        <CardContent>
          {sessionsQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : (sessionsQuery.data?.data ?? []).length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">暂无登录设备记录</div>
          ) : (
            <div className="divide-y divide-border">
              {(sessionsQuery.data?.data ?? []).map((s) => (
                <div key={s.jti} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground">
                      <Laptop className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-foreground">
                          {s.browser || '未知浏览器'} · {s.os || '未知系统'}
                        </span>
                        {s.isCurrent ? (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                            当前设备
                          </span>
                        ) : null}
                        <StatusText
                          label={s.status === 'active' ? '在线中' : s.status === 'revoked' ? '已下线' : '已过期'}
                          tone={s.status === 'active' ? 'success' : s.status === 'revoked' ? 'danger' : 'muted'}
                        />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                        <span>IP: {s.ip || '-'}</span>
                        <span>会话: {s.jtiShort}</span>
                        <span>最近活跃: {formatDateTime(s.lastActiveAt)}</span>
                      </div>
                    </div>
                  </div>

                  {s.status === 'active' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 text-xs text-destructive hover:text-destructive"
                      onClick={() => setRevokeTarget(s)}
                    >
                      <LogOut className="h-3 w-3" />
                      下线
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open && !revokeMySessionMutation.isPending) setRevokeTarget(null);
        }}
        destructive
        loading={revokeMySessionMutation.isPending}
        title="下线登录设备"
        confirmLabel="确认下线"
        description={
          revokeTarget?.isCurrent
            ? '确定要下线当前设备吗？下线后需重新登录。'
            : `确定要下线设备「${revokeTarget?.browser || '未知浏览器'} · ${revokeTarget?.os || '未知系统'}」(${revokeTarget?.ip || '-'}) 吗？`
        }
        onConfirm={() => {
          if (revokeTarget) revokeMySessionMutation.mutate(revokeTarget);
        }}
      />
    </div>
  );
}


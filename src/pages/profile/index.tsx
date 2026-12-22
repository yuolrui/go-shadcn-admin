import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { apiRequest } from '@/src/lib/request';
import { changePasswordSchema, profileFormSchema } from '@/src/lib/schemas';
import { formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';

type ProfileFormValues = z.infer<typeof profileFormSchema>;
type PasswordFormValues = z.infer<typeof changePasswordSchema>;

export function ProfilePage() {
  const { user, roles, dataScope, refreshProfile } = useAuth();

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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">个人中心</h1>
        <p className="mt-1 text-xs text-muted-foreground">查看账号信息、更新联系资料或修改登录密码</p>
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
    </div>
  );
}

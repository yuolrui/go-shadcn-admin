import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, KeyRound, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { DataTable } from '@/src/components/business/data-table';
import { SearchBar } from '@/src/components/business/search-bar';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Switch } from '@/src/components/ui/switch';
import { Textarea } from '@/src/components/ui/textarea';
import { useDict } from '@/src/hooks/use-dict';
import { usePermission } from '@/src/hooks/use-permission';
import { apiRequest, http } from '@/src/lib/request';
import { resetPasswordSchema, userCreateSchema, userUpdateSchema } from '@/src/lib/schemas';
import { downloadBlob, formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { RoleSummary, UserDTO } from '@/src/types';

type UserCreateValues = z.infer<typeof userCreateSchema>;
type UserUpdateValues = z.infer<typeof userUpdateSchema>;
type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export function UserPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();
  const { hasPermission } = usePermission();
  const statusDict = useDict('sys_user_status');
  const genderDict = useDict('sys_user_gender');

  // Filter state
  const [draftKeyword, setDraftKeyword] = useState('');
  const [draftStatus, setDraftStatus] = useState('');
  const [draftRoleId, setDraftRoleId] = useState('');
  const [filters, setFilters] = useState({ keyword: '', status: '', roleId: '' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Dialog states
  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDTO | null>(null);
  const [roleTarget, setRoleTarget] = useState<UserDTO | null>(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState<number[]>([]);
  const [resetTarget, setResetTarget] = useState<UserDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserDTO | null>(null);
  const [exporting, setExporting] = useState(false);

  const rolesQuery = useQuery({
    queryKey: ['role-options'],
    queryFn: async () => {
      const res = await apiRequest<RoleSummary[]>('get', '/roles/options');
      return res.data;
    },
  });

  const usersQuery = useQuery({
    queryKey: ['users', filters, page, pageSize],
    queryFn: async () => {
      return apiRequest<UserDTO[]>('get', '/users', {
        params: {
          page,
          pageSize,
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
          roleId: filters.roleId || undefined,
        },
      });
    },
  });

  const createForm = useForm<UserCreateValues>({
    resolver: zodResolver(userCreateSchema),
    defaultValues: {
      username: '',
      password: '',
      nickname: '',
      phone: '',
      email: '',
      gender: '0',
      status: '1',
      remark: '',
      roleIds: [],
    },
  });

  const editForm = useForm<UserUpdateValues>({
    resolver: zodResolver(userUpdateSchema),
    defaultValues: {
      nickname: '',
      phone: '',
      email: '',
      gender: '0',
      status: '1',
      remark: '',
    },
  });

  const resetPwForm = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const createMutation = useMutation({
    mutationFn: (values: UserCreateValues) =>
      apiRequest<UserDTO>('post', '/users', {
        data: { ...values, status: Number(values.status) },
      }),
    onSuccess: () => {
      toast.success('用户已创建');
      setCreateOpen(false);
      createForm.reset();
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: number; values: UserUpdateValues }) =>
      apiRequest<UserDTO>('put', `/users/${id}`, {
        data: { ...values, status: Number(values.status) },
      }),
    onSuccess: () => {
      toast.success('用户信息已更新');
      setEditingUser(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      apiRequest<UserDTO>('patch', `/users/${id}/status`, { data: { status } }),
    onSuccess: (res) => {
      toast.success(res.msg);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const assignRolesMutation = useMutation({
    mutationFn: ({ id, roleIds }: { id: number; roleIds: number[] }) =>
      apiRequest<UserDTO>('put', `/users/${id}/roles`, { data: { roleIds } }),
    onSuccess: () => {
      toast.success('角色分配已保存');
      setRoleTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const resetPwMutation = useMutation({
    mutationFn: ({ id, password }: { id: number; password: string }) =>
      apiRequest('put', `/users/${id}/password`, { data: { password } }),
    onSuccess: () => {
      toast.success('密码重置成功');
      setResetTarget(null);
      resetPwForm.reset();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/users/${id}`),
    onSuccess: () => {
      toast.success('用户已删除');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await http.get<Blob>('/users/export', {
        params: {
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
          roleId: filters.roleId || undefined,
        },
        responseType: 'blob',
      });
      downloadBlob(res.data, `users_${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success('CSV 已导出');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const openEdit = (user: UserDTO) => {
    setEditingUser(user);
    editForm.reset({
      nickname: user.nickname,
      phone: user.phone,
      email: user.email,
      gender: (user.gender === '1' || user.gender === '2' ? user.gender : '0'),
      status: user.status === 1 ? '1' : '0',
      remark: user.remark,
    });
  };

  const openAssignRoles = (user: UserDTO) => {
    setRoleTarget(user);
    setSelectedRoleIds(user.roleIds);
  };

  const columns = useMemo<ColumnDef<UserDTO>[]>(
    () => [
      {
        accessorKey: 'id',
        header: 'ID',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.id}
          </span>
        ),
      },
      {
        accessorKey: 'username',
        header: '账号 / 昵称',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-foreground">{row.original.nickname}</div>
            <div className="font-mono text-xs text-muted-foreground">{row.original.username}</div>
          </div>
        ),
      },
      {
        id: 'roles',
        header: '角色',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-foreground">
            {row.original.roles.map((r) => r.roleName).join(' · ') || '-'}
          </span>
        ),
      },
      {
        accessorKey: 'email',
        header: '联系方式',
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs">
            <div className="text-foreground">{row.original.email || '-'}</div>
            <div className="font-mono text-muted-foreground tabular-nums">
              {row.original.phone || '-'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => {
          const isSelf = row.original.id === currentUser?.id;
          const canToggle = hasPermission('system:user:status') && !isSelf;
          return (
            <div className="flex items-center gap-2.5">
              <Switch
                checked={row.original.status === 1}
                disabled={!canToggle || statusMutation.isPending}
                ariaLabel={`切换 ${row.original.username} 状态`}
                onCheckedChange={(checked) =>
                  statusMutation.mutate({ id: row.original.id, status: checked ? 1 : 0 })
                }
              />
              <StatusText
                label={statusDict.getLabel(row.original.status)}
                tone={row.original.status === 1 ? 'success' : 'danger'}
              />
            </div>
          );
        },
      },
      {
        accessorKey: 'createdAt',
        header: '创建时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => {
          const u = row.original;
          const isSelf = u.id === currentUser?.id;
          return (
            <div className="flex items-center gap-1">
              <AuthButton
                permission="system:user:update"
                variant="ghost"
                size="icon-sm"
                title="编辑用户"
                onClick={() => openEdit(u)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:user:assign_role"
                variant="ghost"
                size="icon-sm"
                title="分配角色"
                onClick={() => openAssignRoles(u)}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:user:reset_password"
                variant="ghost"
                size="icon-sm"
                title="重置密码"
                onClick={() => {
                  setResetTarget(u);
                  resetPwForm.reset();
                }}
              >
                <KeyRound className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:user:delete"
                variant="ghost"
                size="icon-sm"
                title={isSelf ? '不可删除当前账号' : '删除用户'}
                disabled={isSelf}
                onClick={() => setDeleteTarget(u)}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [currentUser?.id, hasPermission, statusDict, statusMutation],
  );

  const createRoleIds = createForm.watch('roleIds');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">用户管理</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            维护系统登录账号、状态启停、角色绑定及密码重置
          </p>
        </div>

        <div className="flex items-center gap-2">
          <AuthButton
            permission="system:user:export"
            variant="outline"
            size="sm"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? '导出中...' : '导出 CSV'}
          </AuthButton>
          <AuthButton
            permission="system:user:create"
            size="sm"
            onClick={() => {
              createForm.reset();
              setCreateOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            新增用户
          </AuthButton>
        </div>
      </div>

      <SearchBar
        onSearch={() => {
          setPage(1);
          setFilters({ keyword: draftKeyword, status: draftStatus, roleId: draftRoleId });
        }}
        onReset={() => {
          setDraftKeyword('');
          setDraftStatus('');
          setDraftRoleId('');
          setPage(1);
          setFilters({ keyword: '', status: '', roleId: '' });
        }}
      >
        <div className="w-full sm:w-56 space-y-1">
          <Label htmlFor="user-search-keyword" className="text-xs text-muted-foreground">
            关键词
          </Label>
          <Input
            id="user-search-keyword"
            className="h-8 text-xs"
            placeholder="用户名 / 昵称 / 邮箱"
            value={draftKeyword}
            onChange={(e) => setDraftKeyword(e.target.value)}
          />
        </div>

        <div className="w-36 space-y-1">
          <Label htmlFor="user-search-status" className="text-xs text-muted-foreground">
            账号状态
          </Label>
          <Select
            id="user-search-status"
            className="h-8 text-xs"
            value={draftStatus}
            onChange={(e) => setDraftStatus(e.target.value)}
          >
            <option value="">全部状态</option>
            {statusDict.items.map((item) => (
              <option key={item.id} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="w-40 space-y-1">
          <Label htmlFor="user-search-role" className="text-xs text-muted-foreground">
            所属角色
          </Label>
          <Select
            id="user-search-role"
            className="h-8 text-xs"
            value={draftRoleId}
            onChange={(e) => setDraftRoleId(e.target.value)}
          >
            <option value="">全部角色</option>
            {(rolesQuery.data ?? []).map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.roleName}
              </option>
            ))}
          </Select>
        </div>
      </SearchBar>

      <DataTable
        columns={columns}
        data={usersQuery.data?.data ?? []}
        loading={usersQuery.isLoading}
        enableColumnToggle
        emptyTitle="没有匹配的用户"
        emptyDescription="调整筛选条件，或点击右上角新增用户"
        pagination={{
          page,
          pageSize,
          total: usersQuery.data?.total ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
      />

      {/* Create User Dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="新增用户"
        description="用户名在系统内保持唯一，密码将通过服务端加盐哈希存储。"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button
              disabled={createMutation.isPending}
              onClick={createForm.handleSubmit((values) => createMutation.mutate(values))}
            >
              {createMutation.isPending ? '保存中...' : '创建'}
            </Button>
          </>
        }
      >
        <form className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cu-username">用户名 *</Label>
            <Input id="cu-username" placeholder="如 zhangsan" {...createForm.register('username')} />
            {createForm.formState.errors.username ? (
              <p className="text-xs text-destructive">{createForm.formState.errors.username.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-password">初始密码 *</Label>
            <Input id="cu-password" type="password" placeholder="至少 6 位" {...createForm.register('password')} />
            {createForm.formState.errors.password ? (
              <p className="text-xs text-destructive">{createForm.formState.errors.password.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-nickname">昵称 *</Label>
            <Input id="cu-nickname" placeholder="如 张三" {...createForm.register('nickname')} />
            {createForm.formState.errors.nickname ? (
              <p className="text-xs text-destructive">{createForm.formState.errors.nickname.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-phone">手机号</Label>
            <Input id="cu-phone" placeholder="可选" {...createForm.register('phone')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-email">邮箱</Label>
            <Input id="cu-email" placeholder="user@corp.example" {...createForm.register('email')} />
            {createForm.formState.errors.email ? (
              <p className="text-xs text-destructive">{createForm.formState.errors.email.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-gender">性别</Label>
            <Select id="cu-gender" {...createForm.register('gender')}>
              {genderDict.items.map((g) => (
                <option key={g.id} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>分配角色</Label>
            <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-md border border-border p-3">
              {(rolesQuery.data ?? []).map((role) => {
                const checked = createRoleIds.includes(role.id);
                return (
                  <label key={role.id} className="flex cursor-pointer items-center gap-2 text-xs">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(next) => {
                        const prev = createForm.getValues('roleIds');
                        createForm.setValue(
                          'roleIds',
                          next ? [...prev, role.id] : prev.filter((id) => id !== role.id),
                        );
                      }}
                    />
                    <span>{role.roleName}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cu-remark">备注</Label>
            <Textarea id="cu-remark" placeholder="岗位或说明信息" {...createForm.register('remark')} />
          </div>
        </form>
      </Dialog>

      {/* Edit User Dialog */}
      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => !open && setEditingUser(null)}
        title={`编辑用户 · ${editingUser?.username ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditingUser(null)}>
              取消
            </Button>
            <Button
              disabled={updateMutation.isPending}
              onClick={editForm.handleSubmit(
                (values) => editingUser && updateMutation.mutate({ id: editingUser.id, values }),
              )}
            >
              {updateMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      >
        <form className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="eu-nickname">昵称 *</Label>
            <Input id="eu-nickname" {...editForm.register('nickname')} />
            {editForm.formState.errors.nickname ? (
              <p className="text-xs text-destructive">{editForm.formState.errors.nickname.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eu-status">状态</Label>
            <Select id="eu-status" {...editForm.register('status')}>
              <option value="1">启用</option>
              <option value="0">禁用</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eu-phone">手机号</Label>
            <Input id="eu-phone" {...editForm.register('phone')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eu-email">邮箱</Label>
            <Input id="eu-email" {...editForm.register('email')} />
            {editForm.formState.errors.email ? (
              <p className="text-xs text-destructive">{editForm.formState.errors.email.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eu-gender">性别</Label>
            <Select id="eu-gender" {...editForm.register('gender')}>
              {genderDict.items.map((g) => (
                <option key={g.id} value={g.value}>
                  {g.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="eu-remark">备注</Label>
            <Textarea id="eu-remark" {...editForm.register('remark')} />
          </div>
        </form>
      </Dialog>

      {/* Assign Roles Dialog */}
      <Dialog
        open={Boolean(roleTarget)}
        onOpenChange={(open) => !open && setRoleTarget(null)}
        title={`分配角色 · ${roleTarget?.nickname ?? ''}`}
        description="一个用户可关联多个角色，最终权限取所有绑定角色的并集。"
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setRoleTarget(null)}>
              取消
            </Button>
            <Button
              disabled={assignRolesMutation.isPending}
              onClick={() =>
                roleTarget &&
                assignRolesMutation.mutate({ id: roleTarget.id, roleIds: selectedRoleIds })
              }
            >
              {assignRolesMutation.isPending ? '保存中...' : '保存分配'}
            </Button>
          </>
        }
      >
        <div className="space-y-2.5">
          {(rolesQuery.data ?? []).map((role) => {
            const checked = selectedRoleIds.includes(role.id);
            return (
              <label
                key={role.id}
                className="flex cursor-pointer items-center justify-between rounded-md border border-border px-3 py-2.5 transition-colors hover:bg-accent"
              >
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(next) =>
                      setSelectedRoleIds((prev) =>
                        next ? [...prev, role.id] : prev.filter((id) => id !== role.id),
                      )
                    }
                  />
                  <div>
                    <div className="text-sm font-medium text-foreground">{role.roleName}</div>
                    <div className="font-mono text-xs text-muted-foreground">{role.roleCode}</div>
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </Dialog>

      {/* Reset Password Dialog */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => !open && setResetTarget(null)}
        title={`重置密码 · ${resetTarget?.username ?? ''}`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="outline" onClick={() => setResetTarget(null)}>
              取消
            </Button>
            <Button
              disabled={resetPwMutation.isPending}
              onClick={resetPwForm.handleSubmit(
                (values) =>
                  resetTarget &&
                  resetPwMutation.mutate({ id: resetTarget.id, password: values.password }),
              )}
            >
              {resetPwMutation.isPending ? '重置中...' : '确认重置'}
            </Button>
          </>
        }
      >
        <form className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rp-pw">新密码 *</Label>
            <Input id="rp-pw" type="password" placeholder="至少 6 位" {...resetPwForm.register('password')} />
            {resetPwForm.formState.errors.password ? (
              <p className="text-xs text-destructive">{resetPwForm.formState.errors.password.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rp-confirm">确认新密码 *</Label>
            <Input id="rp-confirm" type="password" placeholder="再次输入新密码" {...resetPwForm.register('confirmPassword')} />
            {resetPwForm.formState.errors.confirmPassword ? (
              <p className="text-xs text-destructive">
                {resetPwForm.formState.errors.confirmPassword.message}
              </p>
            ) : null}
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除用户"
        description={`确定删除账号「${deleteTarget?.username ?? ''}」（${deleteTarget?.nickname ?? ''}）吗？删除后该账号将无法登录。`}
        confirmLabel="删除"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  KeyRound,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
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
import { cn, downloadBlob, formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { DeptDTO, DeptOptionDTO, RoleSummary, UserDTO } from '@/src/types';

function flattenDeptOptions(nodes: DeptDTO[], depth = 0): Array<{ id: number; label: string }> {
  const out: Array<{ id: number; label: string }> = [];
  for (const n of nodes) {
    out.push({ id: n.id, label: `${'　'.repeat(depth)}${depth > 0 ? '└ ' : ''}${n.deptName}` });
    if (n.children?.length) {
      out.push(...flattenDeptOptions(n.children, depth + 1));
    }
  }
  return out;
}

function filterDeptTree(nodes: DeptDTO[], keyword: string): DeptDTO[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return nodes;
  const out: DeptDTO[] = [];
  for (const n of nodes) {
    const children = filterDeptTree(n.children ?? [], q);
    if (n.deptName.toLowerCase().includes(q) || n.deptCode.toLowerCase().includes(q) || children.length > 0) {
      out.push({ ...n, children });
    }
  }
  return out;
}

const TREE_PAD_CLASSES = ['pl-1', 'pl-4', 'pl-7', 'pl-10', 'pl-12'];

type UserCreateValues = z.infer<typeof userCreateSchema>;
type UserUpdateValues = z.infer<typeof userUpdateSchema>;
type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export function UserPage() {
  const queryClient = useQueryClient();
  const { user: currentUser, dataScope } = useAuth();
  const { hasPermission } = usePermission();
  const statusDict = useDict('sys_user_status');
  const genderDict = useDict('sys_user_gender');

  // Filter state
  const [draftKeyword, setDraftKeyword] = useState('');
  const [draftStatus, setDraftStatus] = useState('');
  const [draftRoleId, setDraftRoleId] = useState('');
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [deptKeyword, setDeptKeyword] = useState('');
  const [expandedDepts, setExpandedDepts] = useState<Set<number>>(new Set([1, 2, 6]));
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

  const deptOptionsQuery = useQuery({
    queryKey: ['dept-options'],
    queryFn: async () => {
      const res = await apiRequest<{ list: DeptOptionDTO[]; tree: DeptDTO[] }>('get', '/depts/options');
      return res.data;
    },
  });

  const deptTree = deptOptionsQuery.data?.tree ?? [];
  const filteredDeptTree = useMemo(
    () => filterDeptTree(deptTree, deptKeyword),
    [deptTree, deptKeyword],
  );
  const flatDeptOptions = useMemo(() => {
    const allOpts = flattenDeptOptions(deptTree);
    if (!dataScope || dataScope.isAll) return allOpts;
    const allowed = new Set(dataScope.allowedDeptIds);
    return allOpts.filter((opt) => allowed.has(opt.id));
  }, [deptTree, dataScope]);

  const selectedDeptName = useMemo(() => {
    if (selectedDeptId === null) return '';
    return (deptOptionsQuery.data?.list ?? []).find((d) => d.id === selectedDeptId)?.deptName ?? '';
  }, [deptOptionsQuery.data?.list, selectedDeptId]);

  const totalDeptUsers = useMemo(
    () => deptTree.reduce((sum, node) => sum + (node.totalUserCount ?? 0), 0),
    [deptTree],
  );

  const usersQuery = useQuery({
    queryKey: ['users', filters, selectedDeptId, page, pageSize],
    queryFn: async () => {
      return apiRequest<UserDTO[]>('get', '/users', {
        params: {
          page,
          pageSize,
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
          roleId: filters.roleId || undefined,
          deptId: selectedDeptId ?? undefined,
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
      deptId: '',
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
      deptId: '',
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
        data: {
          ...values,
          status: Number(values.status),
          deptId: values.deptId ? Number(values.deptId) : null,
        },
      }),
    onSuccess: () => {
      toast.success('用户已创建');
      setCreateOpen(false);
      createForm.reset();
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['dept-options'] });
      void queryClient.invalidateQueries({ queryKey: ['depts-tree'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: number; values: UserUpdateValues }) =>
      apiRequest<UserDTO>('put', `/users/${id}`, {
        data: {
          ...values,
          status: Number(values.status),
          deptId: values.deptId ? Number(values.deptId) : null,
        },
      }),
    onSuccess: () => {
      toast.success('用户信息已更新');
      setEditingUser(null);
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['dept-options'] });
      void queryClient.invalidateQueries({ queryKey: ['depts-tree'] });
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
      void queryClient.invalidateQueries({ queryKey: ['dept-options'] });
      void queryClient.invalidateQueries({ queryKey: ['depts-tree'] });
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
          deptId: selectedDeptId ?? undefined,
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
      deptId: user.deptId ? String(user.deptId) : '',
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
        accessorKey: 'deptName',
        header: '所属部门',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {row.original.deptName || '-'}
          </span>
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
            {dataScope ? ` · 当前数据范围：${dataScope.summaryLabel}` : ''}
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
              createForm.reset({
                username: '',
                password: '',
                nickname: '',
                phone: '',
                email: '',
                gender: '0',
                status: '1',
                deptId: selectedDeptId ? String(selectedDeptId) : '',
                remark: '',
                roleIds: [],
              });
              setCreateOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            新增用户
          </AuthButton>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
        {/* Left Department Tree Panel */}
        <aside className="rounded-lg border border-border bg-card p-3">
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="text-xs font-medium text-foreground">组织架构</span>
            {selectedDeptId !== null ? (
              <button
                type="button"
                className="text-[11px] text-primary hover:underline cursor-pointer"
                onClick={() => {
                  setSelectedDeptId(null);
                  setPage(1);
                }}
              >
                查看全部
              </button>
            ) : null}
          </div>

          <div className="relative mb-2.5">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-8 text-xs"
              placeholder="筛选部门"
              value={deptKeyword}
              onChange={(e) => setDeptKeyword(e.target.value)}
            />
          </div>

          <div className="space-y-0.5 max-h-[420px] overflow-y-auto pr-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedDeptId(null);
                setPage(1);
              }}
              className={cn(
                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                selectedDeptId === null
                  ? 'bg-primary/10 font-medium text-primary'
                  : 'text-foreground hover:bg-accent',
              )}
            >
              <span className="flex items-center gap-1.5 truncate">
                <Building2 className="h-3.5 w-3.5 shrink-0" />
                全部部门
              </span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {totalDeptUsers}
              </span>
            </button>

            {(() => {
              const renderNodes = (nodes: DeptDTO[], depth = 0): React.ReactNode[] =>
                nodes.flatMap((node) => {
                  const hasChildren = (node.children?.length ?? 0) > 0;
                  const isExpanded = deptKeyword.trim().length > 0 || expandedDepts.has(node.id);
                  const isActive = selectedDeptId === node.id;
                  const padClass = TREE_PAD_CLASSES[Math.min(depth, TREE_PAD_CLASSES.length - 1)];

                  const item = (
                    <div
                      key={node.id}
                      className={cn(
                        'flex items-center rounded-md text-xs transition-colors',
                        padClass,
                        isActive
                          ? 'bg-primary/10 font-medium text-primary'
                          : 'text-foreground hover:bg-accent',
                      )}
                    >
                      {hasChildren ? (
                        <button
                          type="button"
                          aria-label={isExpanded ? '折叠' : '展开'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedDepts((prev) => {
                              const next = new Set(prev);
                              if (next.has(node.id)) next.delete(node.id);
                              else next.add(node.id);
                              return next;
                            });
                          }}
                          className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </button>
                      ) : (
                        <span className="w-5 shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDeptId(node.id);
                          setPage(1);
                        }}
                        className="flex min-w-0 flex-1 items-center justify-between gap-2 py-1.5 pr-2 text-left cursor-pointer"
                      >
                        <span className="truncate">{node.deptName}</span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums opacity-70">
                          {node.totalUserCount ?? 0}
                        </span>
                      </button>
                    </div>
                  );

                  if (hasChildren && isExpanded) {
                    return [item, ...renderNodes(node.children, depth + 1)];
                  }
                  return [item];
                });

              return filteredDeptTree.length > 0 ? (
                renderNodes(filteredDeptTree)
              ) : (
                <p className="py-6 text-center text-xs text-muted-foreground">无匹配部门</p>
              );
            })()}
          </div>
        </aside>

        {/* Right Filter + Table Area */}
        <div className="min-w-0 space-y-4">
          <SearchBar
            onSearch={() => {
              setPage(1);
              setFilters({ keyword: draftKeyword, status: draftStatus, roleId: draftRoleId });
            }}
            onReset={() => {
              setDraftKeyword('');
              setDraftStatus('');
              setDraftRoleId('');
              setSelectedDeptId(null);
              setPage(1);
              setFilters({ keyword: '', status: '', roleId: '' });
            }}
          >
            <div className="w-full sm:w-52 space-y-1">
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

            <div className="w-32 space-y-1">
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

            <div className="w-36 space-y-1">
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

          {selectedDeptName ? (
            <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">
                当前部门筛选：<span className="font-medium text-foreground">{selectedDeptName}</span>（含下级部门）
              </span>
              <button
                type="button"
                className="text-primary hover:underline cursor-pointer"
                onClick={() => {
                  setSelectedDeptId(null);
                  setPage(1);
                }}
              >
                清除
              </button>
            </div>
          ) : null}

          <DataTable
            columns={columns}
            data={usersQuery.data?.data ?? []}
            loading={usersQuery.isLoading}
            enableColumnToggle
            emptyTitle="没有匹配的用户"
            emptyDescription="调整部门或筛选条件，或点击右上角新增用户"
            pagination={{
              page,
              pageSize,
              total: usersQuery.data?.total ?? 0,
              onPageChange: setPage,
              onPageSizeChange: setPageSize,
            }}
          />
        </div>
      </div>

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
            <Label htmlFor="cu-dept">所属部门</Label>
            <Select id="cu-dept" {...createForm.register('deptId')}>
              <option value="">暂不分配部门</option>
              {flatDeptOptions.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.label}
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
          <div className="space-y-1.5">
            <Label htmlFor="eu-dept">所属部门</Label>
            <Select id="eu-dept" {...editForm.register('deptId')}>
              <option value="">暂不分配部门</option>
              {flatDeptOptions.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  {d.label}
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

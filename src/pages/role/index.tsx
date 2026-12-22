import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ChevronDown, ChevronRight, KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { Textarea } from '@/src/components/ui/textarea';
import { apiRequest } from '@/src/lib/request';
import { roleFormSchema } from '@/src/lib/schemas';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { MenuDTO, RoleDTO } from '@/src/types';

type RoleFormValues = z.infer<typeof roleFormSchema>;

function collectAllIds(node: MenuDTO): number[] {
  return [node.id, ...(node.children ?? []).flatMap(collectAllIds)];
}

function findNode(nodes: MenuDTO[], id: number): MenuDTO | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const hit = findNode(n.children ?? [], id);
    if (hit) return hit;
  }
  return null;
}

function findAncestorIds(nodes: MenuDTO[], targetId: number, trail: number[] = []): number[] | null {
  for (const n of nodes) {
    if (n.id === targetId) return trail;
    const hit = findAncestorIds(n.children ?? [], targetId, [...trail, n.id]);
    if (hit) return hit;
  }
  return null;
}

export function RolePage() {
  const queryClient = useQueryClient();
  const [draftKeyword, setDraftKeyword] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoleDTO | null>(null);

  // RBAC Permission tree dialog
  const [permRole, setPermRole] = useState<RoleDTO | null>(null);
  const [permTree, setPermTree] = useState<MenuDTO[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set([2, 10, 20, 30, 40, 50]));
  const [permLoading, setPermLoading] = useState(false);

  const form = useForm<RoleFormValues>({
    resolver: zodResolver(roleFormSchema),
    defaultValues: { roleName: '', roleCode: '', sort: 1, status: '1', remark: '' },
  });

  const rolesQuery = useQuery({
    queryKey: ['roles', keyword, page, pageSize],
    queryFn: () =>
      apiRequest<RoleDTO[]>('get', '/roles', {
        params: { page, pageSize, keyword: keyword || undefined },
      }),
  });

  const saveMutation = useMutation({
    mutationFn: (values: RoleFormValues) => {
      const body = { ...values, status: Number(values.status) };
      if (editingRole) {
        return apiRequest<RoleDTO>('put', `/roles/${editingRole.id}`, { data: body });
      }
      return apiRequest<RoleDTO>('post', '/roles', { data: body });
    },
    onSuccess: () => {
      toast.success(editingRole ? '角色已更新' : '角色已创建');
      setFormOpen(false);
      setEditingRole(null);
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      void queryClient.invalidateQueries({ queryKey: ['role-options'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/roles/${id}`),
    onSuccess: () => {
      toast.success('角色已删除');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
      void queryClient.invalidateQueries({ queryKey: ['role-options'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const savePermsMutation = useMutation({
    mutationFn: ({ roleId, menuIds }: { roleId: number; menuIds: number[] }) =>
      apiRequest('put', `/roles/${roleId}/menus`, { data: { menuIds } }),
    onSuccess: () => {
      toast.success('角色菜单权限已保存');
      setPermRole(null);
      void queryClient.invalidateQueries({ queryKey: ['roles'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditingRole(null);
    form.reset({ roleName: '', roleCode: '', sort: 5, status: '1', remark: '' });
    setFormOpen(true);
  };

  const openEdit = (role: RoleDTO) => {
    setEditingRole(role);
    form.reset({
      roleName: role.roleName,
      roleCode: role.roleCode,
      sort: role.sort,
      status: role.status === 1 ? '1' : '0',
      remark: role.remark,
    });
    setFormOpen(true);
  };

  const openPermissions = async (role: RoleDTO) => {
    setPermRole(role);
    setPermLoading(true);
    try {
      const res = await apiRequest<{ roleId: number; roleCode: string; menuIds: number[]; tree: MenuDTO[] }>(
        'get',
        `/roles/${role.id}/menus`,
      );
      setPermTree(res.data.tree);
      setCheckedIds(new Set(res.data.menuIds));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载权限树失败');
      setPermRole(null);
    } finally {
      setPermLoading(false);
    }
  };

  const handleTogglePermNode = (node: MenuDTO, nextChecked: boolean) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      const subtreeIds = collectAllIds(node);
      for (const id of subtreeIds) {
        if (nextChecked) next.add(id);
        else next.delete(id);
      }

      // Sync ancestors upward
      const ancestors = findAncestorIds(permTree, node.id) ?? [];
      for (let i = ancestors.length - 1; i >= 0; i -= 1) {
        const aid = ancestors[i];
        const aNode = findNode(permTree, aid);
        if (!aNode) continue;
        const anyChildChecked = (aNode.children ?? []).some((c) => next.has(c.id));
        if (anyChildChecked) next.add(aid);
        else next.delete(aid);
      }
      return next;
    });
  };

  const getNodeCheckState = (node: MenuDTO): { checked: boolean; indeterminate: boolean } => {
    if (!node.children?.length) {
      return { checked: checkedIds.has(node.id), indeterminate: false };
    }
    const allIds = collectAllIds(node).filter((id) => id !== node.id);
    const checkedCount = allIds.filter((id) => checkedIds.has(id)).length;
    if (checkedCount === 0) return { checked: false, indeterminate: false };
    if (checkedCount === allIds.length) return { checked: true, indeterminate: false };
    return { checked: false, indeterminate: true };
  };

  const renderPermTree = (nodes: MenuDTO[], depth = 0) => {
    const isSuper = permRole?.roleCode === 'super_admin';
    return nodes.map((node) => {
      const hasChildren = (node.children?.length ?? 0) > 0;
      const expanded = expandedIds.has(node.id);
      const { checked, indeterminate } = getNodeCheckState(node);

      return (
        <div key={node.id}>
          <div
            className={cn(
              'flex items-center justify-between gap-2 rounded-md py-1.5 pr-2 hover:bg-muted/60',
            )}
            style={{ paddingLeft: `${depth * 20 + 6}px` }}
          >
            <div className="flex min-w-0 items-center gap-2">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(node.id)) next.delete(node.id);
                      else next.add(node.id);
                      return next;
                    })
                  }
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {expanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-3.5" />
              )}

              <Checkbox
                checked={checked}
                indeterminate={indeterminate}
                disabled={isSuper}
                onCheckedChange={(val) => handleTogglePermNode(node, val)}
              />
              <span className="truncate text-sm text-foreground">{node.name}</span>
              <span className="text-[11px] text-muted-foreground">
                {node.type === 'directory' ? '目录' : node.type === 'menu' ? '页面' : '按钮'}
              </span>
            </div>

            {node.permissionKey ? (
              <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
                {node.permissionKey}
              </span>
            ) : null}
          </div>

          {hasChildren && expanded ? renderPermTree(node.children, depth + 1) : null}
        </div>
      );
    });
  };

  const columns = useMemo<ColumnDef<RoleDTO>[]>(
    () => [
      {
        accessorKey: 'sort',
        header: '排序',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.sort}
          </span>
        ),
      },
      {
        accessorKey: 'roleName',
        header: '角色名称 / 编码',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-foreground">{row.original.roleName}</div>
            <div className="font-mono text-xs text-muted-foreground">{row.original.roleCode}</div>
          </div>
        ),
      },
      {
        accessorKey: 'userCount',
        header: '关联用户',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground tabular-nums">
            {row.original.userCount ?? 0} 人
          </span>
        ),
      },
      {
        accessorKey: 'menuCount',
        header: '权限节点',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.menuCount ?? 0} 项
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => (
          <StatusText
            label={row.original.status === 1 ? '正常' : '停用'}
            tone={row.original.status === 1 ? 'success' : 'muted'}
          />
        ),
      },
      {
        accessorKey: 'remark',
        header: '备注',
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-[240px] truncate text-xs text-muted-foreground">
            {row.original.remark || '-'}
          </span>
        ),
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
        cell: ({ row }) => {
          const isSuper = row.original.roleCode === 'super_admin';
          return (
            <div className="flex items-center gap-1">
              <AuthButton
                permission="system:role:assign_menu"
                variant="ghost"
                size="icon-sm"
                title={isSuper ? '查看超管权限' : '分配菜单权限'}
                onClick={() => void openPermissions(row.original)}
              >
                <KeyRound className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:role:update"
                variant="ghost"
                size="icon-sm"
                title={isSuper ? '超级管理员不可修改' : '编辑角色'}
                disabled={isSuper}
                onClick={() => openEdit(row.original)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:role:delete"
                variant="ghost"
                size="icon-sm"
                title={isSuper ? '超级管理员不可删除' : '删除角色'}
                disabled={isSuper}
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteTarget(row.original)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">角色管理</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            配置 RBAC 角色分组与树形菜单/按钮权限绑定，支持父子联动与半选状态
          </p>
        </div>

        <AuthButton permission="system:role:create" size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          新增角色
        </AuthButton>
      </div>

      <SearchBar
        onSearch={() => {
          setPage(1);
          setKeyword(draftKeyword);
        }}
        onReset={() => {
          setDraftKeyword('');
          setPage(1);
          setKeyword('');
        }}
      >
        <div className="w-full sm:w-64 space-y-1">
          <Label htmlFor="role-keyword" className="text-xs text-muted-foreground">
            角色名称 / 编码
          </Label>
          <Input
            id="role-keyword"
            className="h-8 text-xs"
            placeholder="搜索角色"
            value={draftKeyword}
            onChange={(e) => setDraftKeyword(e.target.value)}
          />
        </div>
      </SearchBar>

      <DataTable
        columns={columns}
        data={rolesQuery.data?.data ?? []}
        loading={rolesQuery.isLoading}
        pagination={{
          page,
          pageSize,
          total: rolesQuery.data?.total ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
      />

      {/* Create / Edit Role Dialog */}
      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editingRole ? '编辑角色' : '新增角色'}
        footer={
          <>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saveMutation.isPending}
              onClick={form.handleSubmit((values) => saveMutation.mutate(values))}
            >
              {saveMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      >
        <form className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rf-name">角色名称 *</Label>
            <Input id="rf-name" placeholder="如 业务运营" {...form.register('roleName')} />
            {form.formState.errors.roleName ? (
              <p className="text-xs text-destructive">{form.formState.errors.roleName.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rf-code">角色编码 *</Label>
            <Input
              id="rf-code"
              placeholder="如 biz_ops"
              disabled={Boolean(editingRole)}
              {...form.register('roleCode')}
            />
            {form.formState.errors.roleCode ? (
              <p className="text-xs text-destructive">{form.formState.errors.roleCode.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rf-sort">排序</Label>
            <Input id="rf-sort" type="number" {...form.register('sort', { valueAsNumber: true })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rf-status">状态</Label>
            <Select id="rf-status" {...form.register('status')}>
              <option value="1">正常</option>
              <option value="0">停用</option>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="rf-remark">备注</Label>
            <Textarea id="rf-remark" placeholder="角色职责说明" {...form.register('remark')} />
          </div>
        </form>
      </Dialog>

      {/* Permission Tree Assignment Dialog */}
      <Dialog
        open={Boolean(permRole)}
        onOpenChange={(open) => !open && setPermRole(null)}
        title={`分配菜单权限 · ${permRole?.roleName ?? ''}`}
        description={
          permRole?.roleCode === 'super_admin'
            ? '超级管理员角色默认拥有系统全部菜单与按钮权限，不可修改。'
            : '勾选目录、页面或按钮权限标识，保存后立即对后端鉴权生效。'
        }
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setPermRole(null)}>
              关闭
            </Button>
            {permRole?.roleCode !== 'super_admin' ? (
              <Button
                disabled={savePermsMutation.isPending || permLoading}
                onClick={() =>
                  permRole &&
                  savePermsMutation.mutate({
                    roleId: permRole.id,
                    menuIds: Array.from(checkedIds),
                  })
                }
              >
                {savePermsMutation.isPending ? '保存中...' : '保存权限'}
              </Button>
            ) : null}
          </>
        }
      >
        {permLoading ? (
          <div className="py-12 text-center text-xs text-muted-foreground">正在加载权限树...</div>
        ) : (
          <div className="rounded-md border border-border p-2 space-y-0.5">
            {renderPermTree(permTree, 0)}
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除角色"
        description={`确定删除角色「${deleteTarget?.roleName ?? ''}」吗？若仍有关联用户，后端将拦截并提示先解绑。`}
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

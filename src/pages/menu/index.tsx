import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { AVAILABLE_ICON_NAMES, MenuIcon } from '@/src/components/business/icon-map';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Checkbox } from '@/src/components/ui/checkbox';
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Skeleton } from '@/src/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/src/components/ui/table';
import { apiRequest } from '@/src/lib/request';
import { menuFormSchema } from '@/src/lib/schemas';
import { useAuth } from '@/src/stores/auth-store';
import type { MenuDTO, MenuNodeType } from '@/src/types';

type MenuFormValues = z.infer<typeof menuFormSchema>;

function flattenOptions(nodes: MenuDTO[], depth = 0): Array<{ id: number; label: string }> {
  const out: Array<{ id: number; label: string }> = [];
  for (const n of nodes) {
    if (n.type === 'button') continue;
    out.push({ id: n.id, label: `${'　'.repeat(depth)}${depth > 0 ? '└ ' : ''}${n.name}` });
    if (n.children?.length) {
      out.push(...flattenOptions(n.children, depth + 1));
    }
  }
  return out;
}

export function MenuPage() {
  const queryClient = useQueryClient();
  const { refreshProfile } = useAuth();
  const [expanded, setExpanded] = useState<Set<number>>(new Set([2, 10, 20, 30, 40, 50]));
  const [formOpen, setFormOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState<MenuDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MenuDTO | null>(null);

  const form = useForm<MenuFormValues>({
    resolver: zodResolver(menuFormSchema),
    defaultValues: {
      parentId: 0,
      name: '',
      type: 'menu',
      path: '',
      component: '',
      icon: 'Circle',
      permissionKey: '',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: '1',
    },
  });

  const menusQuery = useQuery({
    queryKey: ['menus-tree'],
    queryFn: async () => {
      const res = await apiRequest<MenuDTO[]>('get', '/menus');
      return res.data;
    },
  });

  const parentOptions = useMemo(
    () => [{ id: 0, label: '顶级菜单（根目录）' }, ...flattenOptions(menusQuery.data ?? [])],
    [menusQuery.data],
  );

  const saveMutation = useMutation({
    mutationFn: (values: MenuFormValues) => {
      const payload = { ...values, status: Number(values.status) };
      if (editingMenu) {
        return apiRequest<MenuDTO>('put', `/menus/${editingMenu.id}`, { data: payload });
      }
      return apiRequest<MenuDTO>('post', '/menus', { data: payload });
    },
    onSuccess: async () => {
      toast.success(editingMenu ? '菜单已更新' : '菜单已新增');
      setFormOpen(false);
      setEditingMenu(null);
      await queryClient.invalidateQueries({ queryKey: ['menus-tree'] });
      await refreshProfile();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/menus/${id}`),
    onSuccess: async () => {
      toast.success('菜单已删除');
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['menus-tree'] });
      await refreshProfile();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = (parentId = 0, defaultType: MenuNodeType = parentId === 0 ? 'directory' : 'menu') => {
    setEditingMenu(null);
    form.reset({
      parentId,
      name: '',
      type: defaultType,
      path: '',
      component: '',
      icon: defaultType === 'button' ? '' : 'LayoutDashboard',
      permissionKey: '',
      sort: 1,
      hidden: false,
      keepAlive: false,
      status: '1',
    });
    setFormOpen(true);
  };

  const openEdit = (menu: MenuDTO) => {
    setEditingMenu(menu);
    form.reset({
      parentId: menu.parentId,
      name: menu.name,
      type: menu.type,
      path: menu.path,
      component: menu.component,
      icon: menu.icon,
      permissionKey: menu.permissionKey,
      sort: menu.sort,
      hidden: menu.hidden,
      keepAlive: menu.keepAlive,
      status: menu.status === 1 ? '1' : '0',
    });
    setFormOpen(true);
  };

  const toggleExpand = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderRows = (nodes: MenuDTO[], depth = 0): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    for (const node of nodes) {
      const hasChildren = (node.children?.length ?? 0) > 0;
      const isExpanded = expanded.has(node.id);
      const typeLabel =
        node.type === 'directory' ? '目录' : node.type === 'menu' ? '菜单' : '按钮';
      const typeTone =
        node.type === 'directory' ? 'info' : node.type === 'menu' ? 'success' : 'muted';

      rows.push(
        <TableRow key={node.id}>
          <TableCell>
            <div
              className="flex items-center gap-1.5"
              style={{ paddingLeft: `${depth * 22}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.id)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-5" />
              )}
              {node.icon && node.type !== 'button' ? (
                <MenuIcon name={node.icon} className="h-3.5 w-3.5 text-muted-foreground" />
              ) : null}
              <span className="font-medium text-foreground whitespace-nowrap">{node.name}</span>
            </div>
          </TableCell>
          <TableCell>
            <StatusText label={typeLabel} tone={typeTone} />
          </TableCell>
          <TableCell className="font-mono text-xs text-muted-foreground">
            {node.path || '-'}
          </TableCell>
          <TableCell className="font-mono text-xs text-foreground">
            {node.permissionKey || '-'}
          </TableCell>
          <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
            {node.sort}
          </TableCell>
          <TableCell>
            <StatusText
              label={node.status === 1 ? '正常' : '停用'}
              tone={node.status === 1 ? 'success' : 'muted'}
            />
          </TableCell>
          <TableCell>
            <div className="flex items-center gap-1">
              {node.type !== 'button' ? (
                <AuthButton
                  permission="system:menu:create"
                  variant="ghost"
                  size="icon-sm"
                  title="新增子节点"
                  onClick={() =>
                    openCreate(node.id, node.type === 'directory' ? 'menu' : 'button')
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                </AuthButton>
              ) : null}
              <AuthButton
                permission="system:menu:update"
                variant="ghost"
                size="icon-sm"
                title="编辑"
                onClick={() => openEdit(node)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:menu:delete"
                variant="ghost"
                size="icon-sm"
                title="删除"
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteTarget(node)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          </TableCell>
        </TableRow>,
      );

      if (hasChildren && isExpanded) {
        rows.push(...renderRows(node.children, depth + 1));
      }
    }
    return rows;
  };

  const watchType = form.watch('type');
  const watchHidden = form.watch('hidden');
  const watchKeepAlive = form.watch('keepAlive');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">菜单管理</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            管理目录、动态路由页面与按钮级权限标识（permission_key）
          </p>
        </div>

        <AuthButton
          permission="system:menu:create"
          size="sm"
          onClick={() => openCreate(0, 'directory')}
        >
          <Plus className="h-3.5 w-3.5" />
          新增顶级菜单
        </AuthButton>
      </div>

      <div className="rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>菜单名称</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>路由路径</TableHead>
              <TableHead>权限标识</TableHead>
              <TableHead>排序</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {menusQuery.isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((__, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              renderRows(menusQuery.data ?? [])
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editingMenu ? `编辑节点 · ${editingMenu.name}` : '新增菜单 / 权限节点'}
        maxWidthClass="max-w-xl"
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
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="mf-parent">上级节点</Label>
            <Select id="mf-parent" {...form.register('parentId', { valueAsNumber: true })}>
              {parentOptions.map((opt) => (
                <option key={opt.id} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-name">名称 *</Label>
            <Input id="mf-name" placeholder="如 用户管理" {...form.register('name')} />
            {form.formState.errors.name ? (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-type">节点类型</Label>
            <Select id="mf-type" {...form.register('type')}>
              <option value="directory">目录 (directory)</option>
              <option value="menu">页面菜单 (menu)</option>
              <option value="button">按钮权限 (button)</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-perm">权限标识 (permission_key)</Label>
            <Input
              id="mf-perm"
              placeholder="如 system:user:create"
              {...form.register('permissionKey')}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mf-sort">排序</Label>
            <Input id="mf-sort" type="number" {...form.register('sort', { valueAsNumber: true })} />
          </div>

          {watchType !== 'button' ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="mf-path">路由路径</Label>
                <Input id="mf-path" placeholder="/system/users" {...form.register('path')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mf-component">组件路径</Label>
                <Input id="mf-component" placeholder="pages/user" {...form.register('component')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mf-icon">菜单图标</Label>
                <Select id="mf-icon" {...form.register('icon')}>
                  <option value="">无图标</option>
                  {AVAILABLE_ICON_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
            </>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="mf-status">状态</Label>
            <Select id="mf-status" {...form.register('status')}>
              <option value="1">正常</option>
              <option value="0">停用</option>
            </Select>
          </div>

          {watchType !== 'button' ? (
            <div className="flex items-center gap-6 sm:col-span-2 pt-1">
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={watchHidden}
                  onCheckedChange={(v) => form.setValue('hidden', v)}
                />
                <span>在侧边栏隐藏</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={watchKeepAlive}
                  onCheckedChange={(v) => form.setValue('keepAlive', v)}
                />
                <span>缓存页面状态</span>
              </label>
            </div>
          ) : null}
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除菜单节点"
        description={`确定删除「${deleteTarget?.name ?? ''}」吗？若该节点下仍存在子节点，服务端将拒绝删除。`}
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

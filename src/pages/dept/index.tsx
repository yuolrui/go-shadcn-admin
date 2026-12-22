import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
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
import { Textarea } from '@/src/components/ui/textarea';
import { apiRequest } from '@/src/lib/request';
import { deptFormSchema } from '@/src/lib/schemas';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { DeptDTO } from '@/src/types';

type DeptFormValues = z.infer<typeof deptFormSchema>;

const DEPTH_PAD_CLASSES = ['pl-0', 'pl-5', 'pl-10', 'pl-14', 'pl-20', 'pl-24'];

function collectAllIds(nodes: DeptDTO[]): number[] {
  const ids: number[] = [];
  for (const n of nodes) {
    ids.push(n.id);
    if (n.children?.length) {
      ids.push(...collectAllIds(n.children));
    }
  }
  return ids;
}

function collectSubtreeIds(node: DeptDTO): Set<number> {
  const set = new Set<number>([node.id]);
  for (const child of node.children ?? []) {
    for (const id of collectSubtreeIds(child)) {
      set.add(id);
    }
  }
  return set;
}

function flattenOptions(
  nodes: DeptDTO[],
  excludeIds: Set<number>,
  depth = 0,
): Array<{ id: number; label: string }> {
  const out: Array<{ id: number; label: string }> = [];
  for (const n of nodes) {
    if (excludeIds.has(n.id)) continue;
    out.push({ id: n.id, label: `${'　'.repeat(depth)}${depth > 0 ? '└ ' : ''}${n.deptName}` });
    if (n.children?.length) {
      out.push(...flattenOptions(n.children, excludeIds, depth + 1));
    }
  }
  return out;
}

function filterDeptTree(nodes: DeptDTO[], keyword: string): DeptDTO[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return nodes;
  const result: DeptDTO[] = [];
  for (const node of nodes) {
    const filteredChildren = filterDeptTree(node.children ?? [], q);
    const selfHit =
      node.deptName.toLowerCase().includes(q) ||
      node.deptCode.toLowerCase().includes(q) ||
      node.leader.toLowerCase().includes(q);
    if (selfHit || filteredChildren.length > 0) {
      result.push({
        ...node,
        children: filteredChildren,
      });
    }
  }
  return result;
}

export function DeptPage() {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<Set<number>>(new Set([1, 2, 6]));
  const [keyword, setKeyword] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DeptDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeptDTO | null>(null);

  const form = useForm<DeptFormValues>({
    resolver: zodResolver(deptFormSchema),
    defaultValues: {
      parentId: 0,
      deptName: '',
      deptCode: '',
      leader: '',
      phone: '',
      sort: 1,
      status: '1',
      remark: '',
    },
  });

  const deptsQuery = useQuery({
    queryKey: ['depts-tree'],
    queryFn: async () => {
      const res = await apiRequest<DeptDTO[]>('get', '/depts');
      return res.data;
    },
  });

  const visibleTree = useMemo(
    () => filterDeptTree(deptsQuery.data ?? [], keyword),
    [deptsQuery.data, keyword],
  );

  const totalCount = useMemo(
    () => collectAllIds(deptsQuery.data ?? []).length,
    [deptsQuery.data],
  );

  const excludedParentIds = useMemo(
    () => (editingDept ? collectSubtreeIds(editingDept) : new Set<number>()),
    [editingDept],
  );

  const parentOptions = useMemo(
    () => [
      { id: 0, label: '顶级组织（根部门）' },
      ...flattenOptions(deptsQuery.data ?? [], excludedParentIds),
    ],
    [deptsQuery.data, excludedParentIds],
  );

  const saveMutation = useMutation({
    mutationFn: (values: DeptFormValues) => {
      const payload = { ...values, status: Number(values.status) };
      if (editingDept) {
        return apiRequest<DeptDTO>('put', `/depts/${editingDept.id}`, { data: payload });
      }
      return apiRequest<DeptDTO>('post', '/depts', { data: payload });
    },
    onSuccess: async () => {
      toast.success(editingDept ? '部门已更新' : '部门已创建');
      setFormOpen(false);
      setEditingDept(null);
      await queryClient.invalidateQueries({ queryKey: ['depts-tree'] });
      await queryClient.invalidateQueries({ queryKey: ['dept-options'] });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/depts/${id}`),
    onSuccess: async () => {
      toast.success('部门已删除');
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['depts-tree'] });
      await queryClient.invalidateQueries({ queryKey: ['dept-options'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = (parentId = 0) => {
    setEditingDept(null);
    form.reset({
      parentId,
      deptName: '',
      deptCode: '',
      leader: '',
      phone: '',
      sort: 1,
      status: '1',
      remark: '',
    });
    if (parentId !== 0) {
      setExpanded((prev) => new Set(prev).add(parentId));
    }
    setFormOpen(true);
  };

  const openEdit = (dept: DeptDTO) => {
    setEditingDept(dept);
    form.reset({
      parentId: dept.parentId,
      deptName: dept.deptName,
      deptCode: dept.deptCode,
      leader: dept.leader,
      phone: dept.phone,
      sort: dept.sort,
      status: dept.status === 1 ? '1' : '0',
      remark: dept.remark,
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

  const expandAll = () => {
    setExpanded(new Set(collectAllIds(deptsQuery.data ?? [])));
  };

  const collapseAll = () => {
    setExpanded(new Set());
  };

  const renderRows = (nodes: DeptDTO[], depth = 0): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    const forceExpand = keyword.trim().length > 0;

    for (const node of nodes) {
      const hasChildren = (node.children?.length ?? 0) > 0;
      const isExpanded = forceExpand || expanded.has(node.id);
      const padClass = DEPTH_PAD_CLASSES[Math.min(depth, DEPTH_PAD_CLASSES.length - 1)];

      rows.push(
        <TableRow key={node.id}>
          <TableCell>
            <div className={cn('flex items-center gap-1.5', padClass)}>
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.id)}
                  aria-label={isExpanded ? '折叠子部门' : '展开子部门'}
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-5 shrink-0" />
              )}
              <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="font-medium text-foreground whitespace-nowrap">{node.deptName}</span>
            </div>
          </TableCell>
          <TableCell className="font-mono text-xs text-muted-foreground">{node.deptCode}</TableCell>
          <TableCell className="text-xs text-foreground whitespace-nowrap">
            {node.leader || '-'}
          </TableCell>
          <TableCell className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {node.phone || '-'}
          </TableCell>
          <TableCell>
            <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums">
              <Users className="h-3 w-3 text-muted-foreground" />
              <span className="text-foreground">{node.userCount ?? 0}</span>
              {hasChildren ? (
                <span className="text-muted-foreground">/ 含下级 {node.totalUserCount ?? 0}</span>
              ) : null}
            </div>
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
          <TableCell className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(node.createdAt)}
          </TableCell>
          <TableCell>
            <div className="flex items-center gap-1">
              <AuthButton
                permission="system:dept:create"
                variant="ghost"
                size="icon-sm"
                title="新增子部门"
                onClick={() => openCreate(node.id)}
              >
                <Plus className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:dept:update"
                variant="ghost"
                size="icon-sm"
                title="编辑部门"
                onClick={() => openEdit(node)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:dept:delete"
                variant="ghost"
                size="icon-sm"
                title="删除部门"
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">部门管理</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            维护企业树形组织架构、负责人信息与人员归属统计（共 {totalCount} 个部门）
          </p>
        </div>

        <AuthButton permission="system:dept:create" size="sm" onClick={() => openCreate(0)}>
          <Plus className="h-3.5 w-3.5" />
          新增顶级部门
        </AuthButton>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 pl-8 text-xs"
            placeholder="搜索部门名称 / 编码 / 负责人"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={expandAll}>
            全部展开
          </Button>
          <Button variant="outline" size="sm" onClick={collapseAll}>
            全部折叠
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>部门名称</TableHead>
              <TableHead>部门编码</TableHead>
              <TableHead>负责人</TableHead>
              <TableHead>联系电话</TableHead>
              <TableHead>成员人数</TableHead>
              <TableHead>排序</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>创建时间</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {deptsQuery.isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 9 }).map((__, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-16" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : visibleTree.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="h-32 text-center text-xs text-muted-foreground">
                  没有匹配的部门节点
                </TableCell>
              </TableRow>
            ) : (
              renderRows(visibleTree)
            )}
          </TableBody>
        </Table>
      </div>

      {/* Create / Edit Dialog */}
      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={editingDept ? `编辑部门 · ${editingDept.deptName}` : '新增部门'}
        description="部门编码在系统内保持唯一，禁止将上级部门设置为自身或其子部门。"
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
            <Label htmlFor="df-parent">上级部门</Label>
            <Select id="df-parent" {...form.register('parentId', { valueAsNumber: true })}>
              {parentOptions.map((opt) => (
                <option key={opt.id} value={String(opt.id)}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-name">部门名称 *</Label>
            <Input id="df-name" placeholder="如 数据平台组" {...form.register('deptName')} />
            {form.formState.errors.deptName ? (
              <p className="text-xs text-destructive">{form.formState.errors.deptName.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-code">部门编码 *</Label>
            <Input id="df-code" placeholder="如 data_platform" {...form.register('deptCode')} />
            {form.formState.errors.deptCode ? (
              <p className="text-xs text-destructive">{form.formState.errors.deptCode.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-leader">负责人</Label>
            <Input id="df-leader" placeholder="可选" {...form.register('leader')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-phone">联系电话</Label>
            <Input id="df-phone" placeholder="可选" {...form.register('phone')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-sort">排序</Label>
            <Input id="df-sort" type="number" {...form.register('sort', { valueAsNumber: true })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="df-status">状态</Label>
            <Select id="df-status" {...form.register('status')}>
              <option value="1">正常</option>
              <option value="0">停用</option>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="df-remark">备注</Label>
            <Textarea id="df-remark" placeholder="职责范围或说明" {...form.register('remark')} />
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除部门"
        description={`确定删除「${deleteTarget?.deptName ?? ''}」吗？若该部门下仍存在子部门或关联用户，服务端将拒绝删除。`}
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

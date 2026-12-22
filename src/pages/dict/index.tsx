import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
import { dictItemFormSchema, dictTypeFormSchema } from '@/src/lib/schemas';
import { cn } from '@/src/lib/utils';
import type { DictItemDTO, DictTypeDTO } from '@/src/types';

type DictTypeValues = z.infer<typeof dictTypeFormSchema>;
type DictItemValues = z.infer<typeof dictItemFormSchema>;

export function DictPage() {
  const queryClient = useQueryClient();
  const [selectedCode, setSelectedCode] = useState<string>('sys_user_status');
  const [keyword, setKeyword] = useState('');

  // Dict Type dialogs
  const [typeOpen, setTypeOpen] = useState(false);
  const [editingType, setEditingType] = useState<DictTypeDTO | null>(null);
  const [deleteTypeTarget, setDeleteTypeTarget] = useState<DictTypeDTO | null>(null);

  // Dict Item dialogs
  const [itemOpen, setItemOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<DictItemDTO | null>(null);
  const [deleteItemTarget, setDeleteItemTarget] = useState<DictItemDTO | null>(null);

  const typeForm = useForm<DictTypeValues>({
    resolver: zodResolver(dictTypeFormSchema),
    defaultValues: { dictCode: '', dictName: '', status: '1', remark: '' },
  });

  const itemForm = useForm<DictItemValues>({
    resolver: zodResolver(dictItemFormSchema),
    defaultValues: { label: '', value: '', sort: 1, status: '1', tagStyle: 'default' },
  });

  const dictTypesQuery = useQuery({
    queryKey: ['dict-types', keyword],
    queryFn: async () => {
      const res = await apiRequest<DictTypeDTO[]>('get', '/dicts', {
        params: { keyword: keyword || undefined },
      });
      return res.data;
    },
  });

  const activeDict =
    dictTypesQuery.data?.find((d) => d.dictCode === selectedCode) ??
    dictTypesQuery.data?.[0] ??
    null;

  const activeCode = activeDict?.dictCode ?? '';

  const itemsQuery = useQuery({
    queryKey: ['dict-items', activeCode],
    enabled: Boolean(activeCode),
    queryFn: async () => {
      const res = await apiRequest<DictItemDTO[]>('get', `/dicts/${activeCode}/items`);
      return res.data;
    },
  });

  const saveTypeMutation = useMutation({
    mutationFn: (values: DictTypeValues) => {
      const payload = { ...values, status: Number(values.status) };
      if (editingType) {
        return apiRequest<DictTypeDTO>('put', `/dicts/${editingType.id}`, { data: payload });
      }
      return apiRequest<DictTypeDTO>('post', '/dicts', { data: payload });
    },
    onSuccess: (res) => {
      toast.success(editingType ? '字典类型已更新' : '字典类型已创建');
      setSelectedCode(res.data.dictCode);
      setTypeOpen(false);
      setEditingType(null);
      void queryClient.invalidateQueries({ queryKey: ['dict-types'] });
      void queryClient.invalidateQueries({ queryKey: ['dict'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteTypeMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/dicts/${id}`),
    onSuccess: () => {
      toast.success('字典类型已删除');
      setDeleteTypeTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['dict-types'] });
      void queryClient.invalidateQueries({ queryKey: ['dict'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveItemMutation = useMutation({
    mutationFn: (values: DictItemValues) => {
      const payload = { ...values, status: Number(values.status) };
      if (editingItem) {
        return apiRequest<DictItemDTO>('put', `/dicts/${activeCode}/items/${editingItem.id}`, {
          data: payload,
        });
      }
      return apiRequest<DictItemDTO>('post', `/dicts/${activeCode}/items`, { data: payload });
    },
    onSuccess: () => {
      toast.success(editingItem ? '字典项已更新' : '字典项已新增');
      setItemOpen(false);
      setEditingItem(null);
      void queryClient.invalidateQueries({ queryKey: ['dict-items', activeCode] });
      void queryClient.invalidateQueries({ queryKey: ['dict-types'] });
      void queryClient.invalidateQueries({ queryKey: ['dict'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteItemMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/dicts/${activeCode}/items/${id}`),
    onSuccess: () => {
      toast.success('字典项已删除');
      setDeleteItemTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['dict-items', activeCode] });
      void queryClient.invalidateQueries({ queryKey: ['dict-types'] });
      void queryClient.invalidateQueries({ queryKey: ['dict'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">字典管理</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            维护全局数据字典与下拉选项，前端通过 useDict 统一缓存读取
          </p>
        </div>

        <AuthButton
          permission="system:dict:create"
          size="sm"
          onClick={() => {
            setEditingType(null);
            typeForm.reset({ dictCode: '', dictName: '', status: '1', remark: '' });
            setTypeOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          新增字典类型
        </AuthButton>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left column: Dict types */}
        <div className="lg:col-span-4 rounded-lg border border-border bg-card">
          <div className="border-b border-border p-3">
            <Input
              className="h-8 text-xs"
              placeholder="搜索字典编码或名称"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </div>

          <div className="divide-y divide-border">
            {dictTypesQuery.isLoading ? (
              <div className="space-y-2 p-4">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : !dictTypesQuery.data?.length ? (
              <div className="p-6 text-center text-xs text-muted-foreground">暂无字典类型</div>
            ) : (
              dictTypesQuery.data.map((d) => {
                const isActive = d.dictCode === activeCode;
                return (
                  <div
                    key={d.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedCode(d.dictCode)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') setSelectedCode(d.dictCode);
                    }}
                    className={cn(
                      'flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors cursor-pointer',
                      isActive ? 'bg-muted/80' : 'hover:bg-muted/40',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {d.dictName}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {d.itemCount ?? 0}
                        </span>
                      </div>
                      <div className="truncate font-mono text-xs text-muted-foreground">
                        {d.dictCode}
                      </div>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <AuthButton
                        permission="system:dict:update"
                        variant="ghost"
                        size="icon-sm"
                        title="编辑字典类型"
                        onClick={() => {
                          setEditingType(d);
                          typeForm.reset({
                            dictCode: d.dictCode,
                            dictName: d.dictName,
                            status: d.status === 1 ? '1' : '0',
                            remark: d.remark,
                          });
                          setTypeOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </AuthButton>
                      <AuthButton
                        permission="system:dict:delete"
                        variant="ghost"
                        size="icon-sm"
                        title="删除字典类型"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDeleteTypeTarget(d)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </AuthButton>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right column: Dict items */}
        <div className="lg:col-span-8 rounded-lg border border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-foreground">
                {activeDict ? activeDict.dictName : '请选择字典类型'}
              </div>
              {activeDict ? (
                <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {activeDict.dictCode}
                  {activeDict.remark ? ` · ${activeDict.remark}` : ''}
                </div>
              ) : null}
            </div>

            {activeDict ? (
              <AuthButton
                permission="system:dict:create"
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditingItem(null);
                  itemForm.reset({
                    label: '',
                    value: '',
                    sort: (itemsQuery.data?.length ?? 0) + 1,
                    status: '1',
                    tagStyle: 'default',
                  });
                  setItemOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                新增字典项
              </AuthButton>
            ) : null}
          </div>

          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>排序</TableHead>
                <TableHead>标签</TableHead>
                <TableHead>键值</TableHead>
                <TableHead>样式</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itemsQuery.isLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 6 }).map((__, j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-4 w-16" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : !itemsQuery.data?.length ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-32 text-center text-xs text-muted-foreground">
                    当前字典类型下暂无字典项
                  </TableCell>
                </TableRow>
              ) : (
                itemsQuery.data.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                      {item.sort}
                    </TableCell>
                    <TableCell>
                      <StatusText label={item.label} tone={item.tagStyle} />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">{item.value}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {item.tagStyle}
                    </TableCell>
                    <TableCell>
                      <StatusText
                        label={item.status === 1 ? '正常' : '停用'}
                        tone={item.status === 1 ? 'success' : 'muted'}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <AuthButton
                          permission="system:dict:update"
                          variant="ghost"
                          size="icon-sm"
                          title="编辑字典项"
                          onClick={() => {
                            setEditingItem(item);
                            itemForm.reset({
                              label: item.label,
                              value: item.value,
                              sort: item.sort,
                              status: item.status === 1 ? '1' : '0',
                              tagStyle: (
                                ['default', 'success', 'warning', 'danger', 'info', 'muted'].includes(
                                  item.tagStyle,
                                )
                                  ? item.tagStyle
                                  : 'default'
                              ) as DictItemValues['tagStyle'],
                            });
                            setItemOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </AuthButton>
                        <AuthButton
                          permission="system:dict:delete"
                          variant="ghost"
                          size="icon-sm"
                          title="删除字典项"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteItemTarget(item)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </AuthButton>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Dict Type Dialog */}
      <Dialog
        open={typeOpen}
        onOpenChange={setTypeOpen}
        title={editingType ? '编辑字典类型' : '新增字典类型'}
        footer={
          <>
            <Button variant="outline" onClick={() => setTypeOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saveTypeMutation.isPending}
              onClick={typeForm.handleSubmit((v) => saveTypeMutation.mutate(v))}
            >
              {saveTypeMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      >
        <form className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="dt-code">字典编码 *</Label>
            <Input id="dt-code" placeholder="如 sys_order_status" {...typeForm.register('dictCode')} />
            {typeForm.formState.errors.dictCode ? (
              <p className="text-xs text-destructive">{typeForm.formState.errors.dictCode.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dt-name">字典名称 *</Label>
            <Input id="dt-name" placeholder="如 订单状态" {...typeForm.register('dictName')} />
            {typeForm.formState.errors.dictName ? (
              <p className="text-xs text-destructive">{typeForm.formState.errors.dictName.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dt-status">状态</Label>
            <Select id="dt-status" {...typeForm.register('status')}>
              <option value="1">正常</option>
              <option value="0">停用</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dt-remark">备注</Label>
            <Textarea id="dt-remark" {...typeForm.register('remark')} />
          </div>
        </form>
      </Dialog>

      {/* Dict Item Dialog */}
      <Dialog
        open={itemOpen}
        onOpenChange={setItemOpen}
        title={editingItem ? '编辑字典项' : '新增字典项'}
        footer={
          <>
            <Button variant="outline" onClick={() => setItemOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saveItemMutation.isPending}
              onClick={itemForm.handleSubmit((v) => saveItemMutation.mutate(v))}
            >
              {saveItemMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      >
        <form className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="di-label">标签 *</Label>
            <Input id="di-label" placeholder="如 已发布" {...itemForm.register('label')} />
            {itemForm.formState.errors.label ? (
              <p className="text-xs text-destructive">{itemForm.formState.errors.label.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="di-value">键值 *</Label>
            <Input id="di-value" placeholder="如 1" {...itemForm.register('value')} />
            {itemForm.formState.errors.value ? (
              <p className="text-xs text-destructive">{itemForm.formState.errors.value.message}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="di-sort">排序</Label>
            <Input id="di-sort" type="number" {...itemForm.register('sort', { valueAsNumber: true })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="di-style">语义样式</Label>
            <Select id="di-style" {...itemForm.register('tagStyle')}>
              <option value="default">default</option>
              <option value="success">success</option>
              <option value="warning">warning</option>
              <option value="danger">danger</option>
              <option value="info">info</option>
              <option value="muted">muted</option>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="di-status">状态</Label>
            <Select id="di-status" {...itemForm.register('status')}>
              <option value="1">正常</option>
              <option value="0">停用</option>
            </Select>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTypeTarget)}
        onOpenChange={(open) => !open && setDeleteTypeTarget(null)}
        title="删除字典类型"
        description={`确定删除字典类型「${deleteTypeTarget?.dictName ?? ''}」及其全部字典项吗？`}
        confirmLabel="删除"
        destructive
        loading={deleteTypeMutation.isPending}
        onConfirm={() => {
          if (deleteTypeTarget) deleteTypeMutation.mutate(deleteTypeTarget.id);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteItemTarget)}
        onOpenChange={(open) => !open && setDeleteItemTarget(null)}
        title="删除字典项"
        description={`确定删除字典项「${deleteItemTarget?.label ?? ''}」吗？`}
        confirmLabel="删除"
        destructive
        loading={deleteItemMutation.isPending}
        onConfirm={() => {
          if (deleteItemTarget) deleteItemMutation.mutate(deleteItemTarget.id);
        }}
      />
    </div>
  );
}

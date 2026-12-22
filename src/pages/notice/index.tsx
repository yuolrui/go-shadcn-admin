import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { NOTICE_LEVEL_META, NOTICE_TYPE_META } from '@/src/components/business/notice-bell';
import { Pagination } from '@/src/components/business/pagination';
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
import { usePermission } from '@/src/hooks/use-permission';
import { apiRequest } from '@/src/lib/request';
import { noticeFormSchema } from '@/src/lib/schemas';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { DeptDTO, DeptOptionDTO, NoticeDTO } from '@/src/types';

type NoticeFormValues = z.infer<typeof noticeFormSchema>;

export function NoticePage() {
  const queryClient = useQueryClient();
  const { hasPermission } = usePermission();
  const canPublish = hasPermission('system:notice:publish');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<NoticeDTO | null>(null);
  const [previewTarget, setPreviewTarget] = useState<NoticeDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoticeDTO | null>(null);

  const form = useForm<NoticeFormValues>({
    resolver: zodResolver(noticeFormSchema),
    defaultValues: {
      title: '',
      content: '',
      type: 'notice',
      level: 'normal',
      targetType: 'all',
      targetDeptIds: [],
      status: '0',
    },
  });

  const targetType = form.watch('targetType');
  const selectedDeptIds = form.watch('targetDeptIds');

  const noticesQuery = useQuery({
    queryKey: ['notices', page, pageSize, keyword, typeFilter, levelFilter, statusFilter],
    queryFn: async () => {
      const res = await apiRequest<NoticeDTO[]>('get', '/notices', {
        params: {
          page,
          pageSize,
          keyword: keyword.trim() || undefined,
          type: typeFilter || undefined,
          level: levelFilter || undefined,
          status: statusFilter || undefined,
        },
      });
      return { list: res.data, total: res.total ?? 0 };
    },
  });

  const deptsQuery = useQuery({
    queryKey: ['dept-options'],
    queryFn: async () => {
      const res = await apiRequest<{ list: DeptOptionDTO[]; tree: DeptDTO[] }>('get', '/depts/options');
      return res.data;
    },
    enabled: dialogOpen,
  });

  const saveMutation = useMutation({
    mutationFn: (values: NoticeFormValues) => {
      const payload = {
        ...values,
        status: Number(values.status) as 0 | 1,
        targetDeptIds: values.targetType === 'dept' ? values.targetDeptIds : [],
      };
      if (editing) {
        return apiRequest<NoticeDTO>('put', `/notices/${editing.id}`, { data: payload });
      }
      return apiRequest<NoticeDTO>('post', '/notices', { data: payload });
    },
    onSuccess: async (res) => {
      toast.success(res.msg || (editing ? '公告已更新' : '公告已保存'));
      setDialogOpen(false);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
      await queryClient.invalidateQueries({ queryKey: ['notices-inbox'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      apiRequest<NoticeDTO>('patch', `/notices/${id}/status`, { data: { status } }),
    onSuccess: async (res) => {
      toast.success(res.msg);
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
      await queryClient.invalidateQueries({ queryKey: ['notices-inbox'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/notices/${id}`),
    onSuccess: async () => {
      toast.success('公告已删除');
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
      await queryClient.invalidateQueries({ queryKey: ['notices-inbox'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      title: '',
      content: '',
      type: 'notice',
      level: 'normal',
      targetType: 'all',
      targetDeptIds: [],
      status: canPublish ? '1' : '0',
    });
    setDialogOpen(true);
  };

  const openEdit = (notice: NoticeDTO) => {
    setEditing(notice);
    form.reset({
      title: notice.title,
      content: notice.content,
      type: notice.type,
      level: notice.level,
      targetType: notice.targetType,
      targetDeptIds: notice.targetDeptIds ?? [],
      status: notice.status === 1 ? '1' : '0',
    });
    setDialogOpen(true);
  };

  const toggleDeptSelection = (deptId: number) => {
    const current = form.getValues('targetDeptIds');
    if (current.includes(deptId)) {
      form.setValue(
        'targetDeptIds',
        current.filter((id) => id !== deptId),
        { shouldDirty: true },
      );
    } else {
      form.setValue('targetDeptIds', [...current, deptId], { shouldDirty: true });
    }
  };

  const renderDeptCheckboxes = (nodes: DeptDTO[], depth = 0) =>
    nodes.map((node) => (
      <div key={node.id}>
        <label
          className="flex items-center gap-2 rounded px-2 py-1 text-xs hover:bg-accent cursor-pointer"
          style={{ paddingLeft: `${depth * 18 + 8}px` }}
        >
          <input
            type="checkbox"
            checked={selectedDeptIds.includes(node.id)}
            onChange={() => toggleDeptSelection(node.id)}
            className="h-3.5 w-3.5 rounded border-input accent-primary"
          />
          <span className="text-foreground">{node.deptName}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{node.deptCode}</span>
        </label>
        {node.children?.length ? renderDeptCheckboxes(node.children, depth + 1) : null}
      </div>
    ));

  const resetFilters = () => {
    setKeyword('');
    setTypeFilter('');
    setLevelFilter('');
    setStatusFilter('');
    setPage(1);
  };

  const list = noticesQuery.data?.list ?? [];
  const total = noticesQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">通知公告</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            面向全员或指定部门发布系统通知、公告与维护告警，并跟踪阅读触达进度。
          </p>
        </div>
        <AuthButton permission="system:notice:create" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          新增公告
        </AuthButton>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-card p-3">
        <Input
          placeholder="搜索标题或正文..."
          value={keyword}
          onChange={(e) => {
            setKeyword(e.target.value);
            setPage(1);
          }}
          className="h-8 w-full sm:w-56"
        />
        <Select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 w-28"
        >
          <option value="">全部类型</option>
          <option value="notice">通知</option>
          <option value="announcement">公告</option>
          <option value="alert">告警</option>
        </Select>
        <Select
          value={levelFilter}
          onChange={(e) => {
            setLevelFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 w-28"
        >
          <option value="">全部级别</option>
          <option value="normal">普通</option>
          <option value="important">重要</option>
          <option value="urgent">紧急</option>
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="h-8 w-28"
        >
          <option value="">全部状态</option>
          <option value="1">已发布</option>
          <option value="0">草稿</option>
        </Select>
        {(keyword || typeFilter || levelFilter || statusFilter) ? (
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" />
            重置
          </Button>
        ) : null}
      </div>

      {/* Table */}
      <div className="rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[240px]">标题</TableHead>
              <TableHead className="w-20">类型</TableHead>
              <TableHead className="w-20">级别</TableHead>
              <TableHead className="w-40">接收范围</TableHead>
              <TableHead className="w-32">已读进度</TableHead>
              <TableHead className="w-24">状态</TableHead>
              <TableHead className="w-40">发布时间</TableHead>
              <TableHead className="w-40 text-right">操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {noticesQuery.isLoading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <TableRow key={idx}>
                  <TableCell colSpan={8}>
                    <Skeleton className="h-7 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : list.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-sm text-muted-foreground">
                  暂无符合条件的通知公告
                </TableCell>
              </TableRow>
            ) : (
              list.map((item) => {
                const typeMeta = NOTICE_TYPE_META[item.type] ?? NOTICE_TYPE_META.notice;
                const levelMeta = NOTICE_LEVEL_META[item.level] ?? NOTICE_LEVEL_META.normal;
                const pct =
                  item.totalCount > 0 ? Math.min(100, Math.round((item.readCount / item.totalCount) * 100)) : 0;

                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <button
                        type="button"
                        onClick={() => setPreviewTarget(item)}
                        className="text-left font-medium text-foreground hover:text-primary hover:underline line-clamp-1 cursor-pointer"
                      >
                        {item.title}
                      </button>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        发布人：{item.publisherName}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          'inline-flex rounded px-1.5 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap',
                          typeMeta.className,
                        )}
                      >
                        {typeMeta.label}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className={cn('text-xs whitespace-nowrap', levelMeta.className)}>
                        {levelMeta.label}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.targetType === 'all' ? (
                        '全员可见'
                      ) : (
                        <span className="line-clamp-1" title={item.targetDeptNames.join('、')}>
                          {item.targetDeptNames.join('、') || '指定部门'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span>
                          {item.readCount}/{item.totalCount}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusText
                        tone={item.status === 1 ? 'success' : 'muted'}
                        label={item.status === 1 ? '已发布' : '草稿'}
                      />
                    </TableCell>
                    <TableCell className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                      {item.publishedAt ? formatDateTime(item.publishedAt) : '-'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="预览"
                          onClick={() => setPreviewTarget(item)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <AuthButton
                          permission="system:notice:update"
                          variant="ghost"
                          size="icon-sm"
                          title="编辑"
                          onClick={() => openEdit(item)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </AuthButton>
                        <AuthButton
                          permission="system:notice:publish"
                          variant="ghost"
                          size="icon-sm"
                          title={item.status === 1 ? '撤回为草稿' : '立即发布'}
                          disabled={toggleStatusMutation.isPending}
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              id: item.id,
                              status: item.status === 1 ? 0 : 1,
                            })
                          }
                        >
                          {item.status === 1 ? (
                            <Undo2 className="h-3.5 w-3.5 text-amber-600" />
                          ) : (
                            <Send className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                        </AuthButton>
                        <AuthButton
                          permission="system:notice:delete"
                          variant="ghost"
                          size="icon-sm"
                          title="删除"
                          onClick={() => setDeleteTarget(item)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </AuthButton>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
        <div className="border-t border-border px-4 py-3">
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => {
          setDialogOpen(next);
          if (!next) setEditing(null);
        }}
        title={editing ? '编辑通知公告' : '新增通知公告'}
        description="支持面向全员或指定部门（含下级部门）精准触达，内容以纯文本安全展示。"
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="notice-title">公告标题</Label>
            <Input
              id="notice-title"
              placeholder="例如：系统例行维护窗口通知"
              {...form.register('title')}
            />
            {form.formState.errors.title ? (
              <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="notice-type">类型</Label>
              <Select id="notice-type" {...form.register('type')}>
                <option value="notice">通知</option>
                <option value="announcement">公告</option>
                <option value="alert">告警</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-level">优先级</Label>
              <Select id="notice-level" {...form.register('level')}>
                <option value="normal">普通</option>
                <option value="important">重要</option>
                <option value="urgent">紧急</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="notice-target">接收范围</Label>
              <Select id="notice-target" {...form.register('targetType')}>
                <option value="all">全员可见</option>
                <option value="dept">指定部门及下级</option>
              </Select>
            </div>
          </div>

          {targetType === 'dept' ? (
            <div className="space-y-1.5">
              <Label>选择目标部门</Label>
              <div className="max-h-44 overflow-y-auto rounded-md border border-border bg-muted/20 p-1.5">
                {deptsQuery.isLoading ? (
                  <div className="p-2 text-xs text-muted-foreground">正在加载部门树...</div>
                ) : (
                  renderDeptCheckboxes(deptsQuery.data?.tree ?? [])
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                已选择 {selectedDeptIds.length} 个部门（自动包含其下级子部门成员）
              </p>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="notice-content">正文内容</Label>
            <Textarea
              id="notice-content"
              rows={6}
              placeholder="请输入公告正文内容..."
              {...form.register('content')}
            />
            {form.formState.errors.content ? (
              <p className="text-xs text-destructive">{form.formState.errors.content.message}</p>
            ) : null}
          </div>

          {!editing && canPublish ? (
            <div className="space-y-1.5">
              <Label htmlFor="notice-status">创建后状态</Label>
              <Select id="notice-status" {...form.register('status')} className="sm:w-48">
                <option value="1">立即发布</option>
                <option value="0">先存为草稿</option>
              </Select>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog
        open={Boolean(previewTarget)}
        onOpenChange={(next) => {
          if (!next) setPreviewTarget(null);
        }}
        title={previewTarget?.title ?? '公告预览'}
        description={
          previewTarget
            ? `${NOTICE_TYPE_META[previewTarget.type]?.label ?? '通知'} · ${NOTICE_LEVEL_META[previewTarget.level]?.label ?? '普通'} · ${previewTarget.publisherName}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {previewTarget ? (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/30 px-4 py-3 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words">
              {previewTarget.content}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                接收范围：
                {previewTarget.targetType === 'all'
                  ? '全员可见'
                  : previewTarget.targetDeptNames.join('、') || '指定部门'}
              </span>
              <span className="tabular-nums">
                已读 {previewTarget.readCount} / {previewTarget.totalCount}
              </span>
            </div>
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setPreviewTarget(null)}>
                关闭
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Delete Confirm */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!next) setDeleteTarget(null);
        }}
        title="确认删除公告？"
        description={`将删除「${deleteTarget?.title ?? ''}」及其已读记录，该操作不可恢复。`}
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

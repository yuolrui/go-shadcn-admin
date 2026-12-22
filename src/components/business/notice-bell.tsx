import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Megaphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Dialog } from '@/src/components/ui/dialog';
import { usePermission } from '@/src/hooks/use-permission';
import { apiRequest } from '@/src/lib/request';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { NoticeDTO, NoticeInboxDTO, NoticeLevel, NoticeType } from '@/src/types';

export const NOTICE_TYPE_META: Record<NoticeType, { label: string; className: string }> = {
  notice: { label: '通知', className: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  announcement: { label: '公告', className: 'bg-primary/12 text-primary' },
  alert: { label: '告警', className: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
};

export const NOTICE_LEVEL_META: Record<NoticeLevel, { label: string; className: string }> = {
  normal: { label: '普通', className: 'text-muted-foreground' },
  important: { label: '重要', className: 'text-amber-600 dark:text-amber-400 font-medium' },
  urgent: { label: '紧急', className: 'text-rose-600 dark:text-rose-400 font-semibold' },
};

export function NoticeBell() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hasPermission } = usePermission();
  const [open, setOpen] = useState(false);
  const [activeNotice, setActiveNotice] = useState<NoticeDTO | null>(null);

  const inboxQuery = useQuery({
    queryKey: ['notices-inbox'],
    queryFn: async () => {
      const res = await apiRequest<NoticeInboxDTO>('get', '/notices/inbox', {
        params: { limit: 15 },
      });
      return res.data;
    },
    refetchInterval: 60_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => apiRequest<NoticeDTO>('post', `/notices/${id}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notices-inbox'] });
      void queryClient.invalidateQueries({ queryKey: ['notices'] });
    },
  });

  const readAllMutation = useMutation({
    mutationFn: () => apiRequest<{ markedCount: number }>('post', '/notices/read-all'),
    onSuccess: (res) => {
      if (res.data.markedCount > 0) {
        toast.success(`已将 ${res.data.markedCount} 条消息标为已读`);
      } else {
        toast.info('当前没有未读消息');
      }
      void queryClient.invalidateQueries({ queryKey: ['notices-inbox'] });
      void queryClient.invalidateQueries({ queryKey: ['notices'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const unreadCount = inboxQuery.data?.unreadCount ?? 0;
  const items = inboxQuery.data?.items ?? [];

  const handleOpenNotice = (notice: NoticeDTO) => {
    setOpen(false);
    setActiveNotice(notice);
    if (!notice.isRead) {
      markReadMutation.mutate(notice.id);
    }
  };

  return (
    <>
      <div className="relative">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="通知中心"
          onClick={() => setOpen((prev) => !prev)}
          className="relative"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-none text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          ) : null}
        </Button>

        {open ? (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <div className="absolute right-0 top-full z-40 mt-1.5 w-[340px] max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover shadow-xl">
              <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Megaphone className="h-4 w-4 text-primary" />
                  <span>通知公告</span>
                  {unreadCount > 0 ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      {unreadCount} 条未读
                    </span>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={readAllMutation.isPending || unreadCount === 0}
                  onClick={() => readAllMutation.mutate()}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  全部已读
                </button>
              </div>

              <div className="max-h-[340px] divide-y divide-border overflow-y-auto">
                {items.length === 0 ? (
                  <div className="px-4 py-10 text-center text-xs text-muted-foreground">
                    暂无发布的通知或公告
                  </div>
                ) : (
                  items.map((item) => {
                    const typeMeta = NOTICE_TYPE_META[item.type] ?? NOTICE_TYPE_META.notice;
                    const levelMeta = NOTICE_LEVEL_META[item.level] ?? NOTICE_LEVEL_META.normal;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleOpenNotice(item)}
                        className={cn(
                          'flex w-full flex-col gap-1 px-3.5 py-2.5 text-left transition-colors hover:bg-accent/70 cursor-pointer',
                          !item.isRead && 'bg-primary/[0.04]',
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {!item.isRead ? (
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                                aria-label="未读"
                              />
                            ) : null}
                            <span
                              className={cn(
                                'truncate text-xs',
                                item.isRead ? 'text-muted-foreground font-normal' : 'text-foreground font-medium',
                              )}
                            >
                              {item.title}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium leading-none',
                              typeMeta.className,
                            )}
                          >
                            {typeMeta.label}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className={levelMeta.className}>{levelMeta.label}</span>
                          <span className="tabular-nums">
                            {formatDateTime(item.publishedAt || item.createdAt)}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {hasPermission('system:notice:list') ? (
                <div className="border-t border-border px-3.5 py-2 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate('/system/notices');
                    }}
                    className="text-xs font-medium text-primary hover:underline cursor-pointer"
                  >
                    进入公告管理
                  </button>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <Dialog
        open={Boolean(activeNotice)}
        onOpenChange={(next) => {
          if (!next) setActiveNotice(null);
        }}
        title={activeNotice?.title ?? '公告详情'}
        description={
          activeNotice
            ? `${NOTICE_TYPE_META[activeNotice.type]?.label ?? '通知'} · ${NOTICE_LEVEL_META[activeNotice.level]?.label ?? '普通'} · ${activeNotice.publisherName} · ${formatDateTime(activeNotice.publishedAt || activeNotice.createdAt)}`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {activeNotice ? (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-muted/30 px-4 py-3 text-sm leading-relaxed text-foreground whitespace-pre-wrap break-words">
              {activeNotice.content}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                范围：
                {activeNotice.targetType === 'all'
                  ? '全员可见'
                  : activeNotice.targetDeptNames.join('、') || '指定部门'}
              </span>
              <span className="tabular-nums">
                已读 {activeNotice.readCount} / {activeNotice.totalCount}
              </span>
            </div>
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => setActiveNotice(null)}>
                关闭
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}

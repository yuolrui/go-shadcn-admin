import { useMemo, useState } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, RefreshCw, RotateCcw, Search, UsersRound } from 'lucide-react';
import { toast } from 'sonner';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { DataTable } from '@/src/components/business/data-table';
import { StatCard } from '@/src/components/business/stat-card';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Select } from '@/src/components/ui/select';
import { apiRequest } from '@/src/lib/request';
import { formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { SessionDTO, SessionStatsDTO, SessionStatus } from '@/src/types';

type PendingAction =
  | { type: 'single'; session: SessionDTO }
  | { type: 'user'; session: SessionDTO }
  | null;

const SESSION_STATUS_META: Record<SessionStatus, { label: string; tone: 'success' | 'danger' | 'muted' }> = {
  active: { label: '在线中', tone: 'success' },
  revoked: { label: '已强退', tone: 'danger' },
  expired: { label: '已过期', tone: 'muted' },
};

export function SessionPage() {
  const queryClient = useQueryClient();
  const { logout } = useAuth();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keywordInput, setKeywordInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const statsQuery = useQuery({
    queryKey: ['sessions', 'stats'],
    queryFn: () => apiRequest<SessionStatsDTO>('get', '/sessions/stats'),
  });

  const sessionsQuery = useQuery({
    queryKey: ['sessions', 'list', page, pageSize, keyword, statusFilter],
    queryFn: () =>
      apiRequest<SessionDTO[]>('get', '/sessions', {
        params: {
          page,
          pageSize,
          ...(keyword ? { keyword } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
        },
      }),
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sessions'] }),
      queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] }),
    ]);
  };

  const revokeSingleMutation = useMutation({
    mutationFn: (session: SessionDTO) =>
      apiRequest<null>('delete', `/sessions/${encodeURIComponent(session.jti)}`),
    onSuccess: async (_res, session) => {
      setPendingAction(null);
      if (session.isCurrent) {
        toast.success('当前会话已下线，请重新登录');
        await logout();
        return;
      }
      toast.success(`已强制下线 ${session.nickname || session.username} 的会话`);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const revokeUserMutation = useMutation({
    mutationFn: (session: SessionDTO) =>
      apiRequest<{ revokedCount: number }>('post', `/sessions/user/${session.userId}/revoke-all`),
    onSuccess: async (res, session) => {
      setPendingAction(null);
      const count = res?.data?.revokedCount ?? 0;
      toast.success(`已强制下线 ${session.nickname || session.username} 的 ${count} 个会话`);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setKeyword(keywordInput.trim());
    setPage(1);
  };

  const handleReset = () => {
    setKeywordInput('');
    setKeyword('');
    setStatusFilter('');
    setPage(1);
  };

  const columns = useMemo<ColumnDef<SessionDTO>[]>(
    () => [
      {
        accessorKey: 'username',
        header: '用户',
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="min-w-[140px]">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">{s.nickname || s.username}</span>
                {s.isCurrent ? (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary whitespace-nowrap">
                    当前会话
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 font-mono text-xs text-muted-foreground">{s.username}</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'deptName',
        header: '部门',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {row.original.deptName || '未分配'}
          </span>
        ),
      },
      {
        accessorKey: 'jtiShort',
        header: '会话标识',
        cell: ({ row }) => (
          <span
            className="font-mono text-xs text-muted-foreground whitespace-nowrap"
            title={row.original.jti}
          >
            {row.original.jtiShort}
          </span>
        ),
      },
      {
        id: 'client',
        header: '客户端',
        cell: ({ row }) => (
          <div className="min-w-[120px] text-xs">
            <div className="font-medium text-foreground">{row.original.browser || '未知浏览器'}</div>
            <div className="mt-0.5 text-muted-foreground">{row.original.os || '未知系统'}</div>
          </div>
        ),
      },
      {
        accessorKey: 'ip',
        header: '登录 IP',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground tabular-nums whitespace-nowrap">
            {row.original.ip || '-'}
          </span>
        ),
      },
      {
        accessorKey: 'lastActiveAt',
        header: '最近活跃',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.lastActiveAt)}
          </span>
        ),
      },
      {
        accessorKey: 'expiresAt',
        header: '到期时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.expiresAt)}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => {
          const s = row.original;
          const meta = SESSION_STATUS_META[s.status] ?? SESSION_STATUS_META.expired;
          return (
            <div className="min-w-[84px]">
              <StatusText label={meta.label} tone={meta.tone} />
              {s.status === 'revoked' && s.revokedBy ? (
                <div className="mt-0.5 text-[11px] text-muted-foreground whitespace-nowrap">
                  操作人: {s.revokedBy}
                </div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        cell: ({ row }) => {
          const s = row.original;
          if (s.status !== 'active') {
            return <span className="text-xs text-muted-foreground">-</span>;
          }
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <AuthButton
                permission="system:session:revoke"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                onClick={() => setPendingAction({ type: 'single', session: s })}
              >
                <LogOut className="h-3 w-3" />
                强退
              </AuthButton>
              <AuthButton
                permission="system:session:revoke"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setPendingAction({ type: 'user', session: s })}
              >
                <UsersRound className="h-3 w-3" />
                下线全部
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [],
  );

  const stats = statsQuery.data?.data;
  const rows = sessionsQuery.data?.data ?? [];
  const total = sessionsQuery.data?.total ?? 0;
  const isMutating = revokeSingleMutation.isPending || revokeUserMutation.isPending;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">在线会话</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            监控当前数据权限范围内的活跃登录会话，支持单设备强制下线与按账号批量踢下线
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={sessionsQuery.isFetching || statsQuery.isFetching}
          onClick={() => void refreshAll()}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${sessionsQuery.isFetching ? 'animate-spin' : ''}`} />
          刷新
        </Button>
      </div>

      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="当前在线会话"
          value={stats?.activeSessions ?? 0}
          hint="状态为在线且未过期"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="在线账号数"
          value={stats?.activeUsers ?? 0}
          hint="去重后的活跃登录账号"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="已强退会话"
          value={stats?.revokedSessions ?? 0}
          hint="含主动退出与管理员强退"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="已过期会话"
          value={stats?.expiredSessions ?? 0}
          hint="令牌超过有效期自动失效"
          loading={statsQuery.isLoading}
        />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={sessionsQuery.isLoading}
        emptyTitle="暂无匹配会话"
        emptyDescription="尝试调整关键词或状态筛选条件"
        enableColumnToggle
        toolbar={
          <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="搜索账号 / 昵称 / IP / 客户端"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select
              aria-label="会话状态"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-32 text-xs"
            >
              <option value="">全部状态</option>
              <option value="active">在线中</option>
              <option value="revoked">已强退</option>
              <option value="expired">已过期</option>
            </Select>
            <Button type="submit" size="sm" className="h-8">
              查询
            </Button>
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              重置
            </Button>
          </form>
        }
        pagination={{
          page,
          pageSize,
          total,
          onPageChange: setPage,
          onPageSizeChange: (next) => {
            setPageSize(next);
            setPage(1);
          },
        }}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !isMutating) setPendingAction(null);
        }}
        destructive
        loading={isMutating}
        title={pendingAction?.type === 'user' ? '下线该账号全部会话' : '强制下线会话'}
        confirmLabel={pendingAction?.type === 'user' ? '确认全部下线' : '确认强退'}
        description={
          pendingAction?.type === 'user'
            ? `确定要强制下线用户「${pendingAction.session.nickname || pendingAction.session.username}」的所有其他活跃会话吗？若该账号为本人，将保留当前浏览器会话。`
            : pendingAction?.session.isCurrent
              ? '你正在强制下线当前浏览器会话，操作后将立即退出登录并返回登录页。确定继续吗？'
              : `确定要强制下线「${pendingAction?.session.nickname || pendingAction?.session.username}」在 ${pendingAction?.session.browser || '未知客户端'} (${pendingAction?.session.ip || '-'}) 上的会话吗？`
        }
        onConfirm={() => {
          if (!pendingAction) return;
          if (pendingAction.type === 'single') {
            revokeSingleMutation.mutate(pendingAction.session);
          } else {
            revokeUserMutation.mutate(pendingAction.session);
          }
        }}
      />
    </div>
  );
}

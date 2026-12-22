import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { AuthButton } from '@/src/components/business/auth-button';
import { DataTable } from '@/src/components/business/data-table';
import { StatCard } from '@/src/components/business/stat-card';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Input } from '@/src/components/ui/input';
import { Select } from '@/src/components/ui/select';
import { apiRequest, http } from '@/src/lib/request';
import { downloadBlob, formatDateTime } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { LoginLogDTO, LoginLogStatsDTO, LoginLogStatus } from '@/src/types';

const STATUS_META: Record<
  LoginLogStatus,
  { label: string; tone: 'success' | 'danger' | 'warning' | 'info' | 'muted' }
> = {
  success: { label: '登录成功', tone: 'success' },
  failed: { label: '密码错误', tone: 'warning' },
  locked: { label: '触发锁定', tone: 'danger' },
  disabled: { label: '账号禁用', tone: 'danger' },
  logout: { label: '退出登录', tone: 'muted' },
};

export function LoginLogPage() {
  const { dataScope } = useAuth();
  const [draft, setDraft] = useState({
    keyword: '',
    status: '',
    startDate: '',
    endDate: '',
  });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [exporting, setExporting] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['login-logs', 'stats'],
    queryFn: () => apiRequest<LoginLogStatsDTO>('get', '/login-logs/stats'),
  });

  const logsQuery = useQuery({
    queryKey: ['login-logs', 'list', filters, page, pageSize],
    queryFn: () =>
      apiRequest<LoginLogDTO[]>('get', '/login-logs', {
        params: {
          page,
          pageSize,
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
          startDate: filters.startDate || undefined,
          endDate: filters.endDate || undefined,
        },
      }),
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await http.get<Blob>('/login-logs/export', {
        params: {
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
          startDate: filters.startDate || undefined,
          endDate: filters.endDate || undefined,
        },
        responseType: 'blob',
      });
      downloadBlob(res.data, `login-logs_${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success('登录日志 CSV 已导出');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters({ ...draft, keyword: draft.keyword.trim() });
    setPage(1);
  };

  const handleReset = () => {
    const empty = { keyword: '', status: '', startDate: '', endDate: '' };
    setDraft(empty);
    setFilters(empty);
    setPage(1);
  };

  const columns = useMemo<ColumnDef<LoginLogDTO>[]>(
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
        header: '账号',
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="min-w-[130px] whitespace-nowrap">
              <div className="text-xs font-medium text-foreground">
                {item.nickname || '未知账号'}
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">{item.username}</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'deptName',
        header: '部门',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {row.original.deptName || '-'}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '事件状态',
        cell: ({ row }) => {
          const meta = STATUS_META[row.original.status] ?? {
            label: row.original.status,
            tone: 'muted' as const,
          };
          return <StatusText label={meta.label} tone={meta.tone} />;
        },
      },
      {
        accessorKey: 'message',
        header: '结果说明',
        cell: ({ row }) => (
          <span className="text-xs text-foreground">{row.original.message || '-'}</span>
        ),
      },
      {
        accessorKey: 'ip',
        header: '来源 IP',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-foreground tabular-nums whitespace-nowrap">
            {row.original.ip || '-'}
          </span>
        ),
      },
      {
        id: 'client',
        header: '客户端',
        cell: ({ row }) => (
          <div className="min-w-[110px] text-xs whitespace-nowrap">
            <div className="font-medium text-foreground">{row.original.browser || '未知'}</div>
            <div className="text-[11px] text-muted-foreground">{row.original.os || '未知系统'}</div>
          </div>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: '记录时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const stats = statsQuery.data?.data;
  const rows = logsQuery.data?.data ?? [];
  const total = logsQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">登录日志</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            只读安全审计流水，记录登录成功、密码错误、账号禁用、暴力破解锁定与退出登录事件
            {dataScope?.summaryLabel ? ` · 当前范围：${dataScope.summaryLabel}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={logsQuery.isFetching || statsQuery.isFetching}
            onClick={() => {
              void statsQuery.refetch();
              void logsQuery.refetch();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${logsQuery.isFetching ? 'animate-spin' : ''}`} />
            刷新
          </Button>
          <AuthButton
            permission="system:login_log:export"
            variant="outline"
            size="sm"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? '导出中...' : '导出 CSV'}
          </AuthButton>
        </div>
      </div>

      {/* Security KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="今日登录尝试"
          value={stats?.todayTotal ?? 0}
          hint={`成功 ${stats?.todaySuccess ?? 0} · 异常 ${stats?.todayFailed ?? 0}`}
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="今日登录成功"
          value={stats?.todaySuccess ?? 0}
          hint="正常通过身份校验"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="触发锁定次数"
          value={stats?.lockedCount ?? 0}
          hint="累计防暴力破解告警"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="去重来源 IP"
          value={stats?.uniqueIps ?? 0}
          hint="当前权限范围内来源地址"
          loading={statsQuery.isLoading}
        />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={logsQuery.isLoading}
        emptyTitle="暂无匹配登录记录"
        emptyDescription="尝试调整筛选条件或时间范围"
        enableColumnToggle
        toolbar={
          <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={draft.keyword}
                onChange={(e) => setDraft((prev) => ({ ...prev, keyword: e.target.value }))}
                placeholder="账号 / 昵称 / IP / 说明"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select
              aria-label="事件状态"
              value={draft.status}
              onChange={(e) => {
                const next = { ...draft, status: e.target.value };
                setDraft(next);
                setFilters(next);
                setPage(1);
              }}
              className="h-8 w-32 text-xs"
            >
              <option value="">全部状态</option>
              <option value="success">登录成功</option>
              <option value="failed">密码错误</option>
              <option value="locked">触发锁定</option>
              <option value="disabled">账号禁用</option>
              <option value="logout">退出登录</option>
            </Select>
            <Input
              type="date"
              aria-label="开始日期"
              value={draft.startDate}
              onChange={(e) => setDraft((prev) => ({ ...prev, startDate: e.target.value }))}
              className="h-8 w-36 text-xs"
            />
            <Input
              type="date"
              aria-label="结束日期"
              value={draft.endDate}
              onChange={(e) => setDraft((prev) => ({ ...prev, endDate: e.target.value }))}
              className="h-8 w-36 text-xs"
            />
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
    </div>
  );
}

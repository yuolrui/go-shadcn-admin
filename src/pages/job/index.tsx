import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  History,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { DataTable } from '@/src/components/business/data-table';
import { StatCard } from '@/src/components/business/stat-card';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Textarea } from '@/src/components/ui/textarea';
import { apiRequest } from '@/src/lib/request';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { JobDTO, JobGroup, JobLogDTO, JobStatsDTO } from '@/src/types';

const GROUP_LABELS: Record<JobGroup, string> = {
  system: '系统巡检',
  security: '安全防护',
  audit: '审计治理',
  notify: '通知消息',
};

const CRON_PRESETS = [
  { label: '每 15 分钟', value: '*/15 * * * *' },
  { label: '每 30 分钟', value: '*/30 * * * *' },
  { label: '每小时整点', value: '0 * * * *' },
  { label: '每日 03:00', value: '0 3 * * *' },
  { label: '每日 09:00', value: '0 9 * * *' },
];

interface JobFormState {
  jobName: string;
  jobGroup: JobGroup;
  invokeTarget: string;
  cronExpr: string;
  status: number;
  remark: string;
}

const DEFAULT_FORM: JobFormState = {
  jobName: '',
  jobGroup: 'system',
  invokeTarget: 'system.healthCheck',
  cronExpr: '*/15 * * * *',
  status: 1,
  remark: '',
};

export function JobPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'jobs' | 'logs'>('jobs');

  // Jobs list state
  const [jobDraft, setJobDraft] = useState({ keyword: '', jobGroup: '', status: '' });
  const [jobFilters, setJobFilters] = useState(jobDraft);
  const [jobPage, setJobPage] = useState(1);
  const [jobPageSize, setJobPageSize] = useState(10);

  // Logs list state
  const [logDraft, setLogDraft] = useState({
    keyword: '',
    jobId: '',
    status: '',
    triggerType: '',
  });
  const [logFilters, setLogFilters] = useState(logDraft);
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(10);

  // Dialogs
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobDTO | null>(null);
  const [form, setForm] = useState<JobFormState>(DEFAULT_FORM);
  const [deleteTarget, setDeleteTarget] = useState<JobDTO | null>(null);
  const [clearLogsOpen, setClearLogsOpen] = useState(false);

  const statsQuery = useQuery({
    queryKey: ['jobs', 'stats'],
    queryFn: () => apiRequest<JobStatsDTO>('get', '/jobs/stats'),
  });

  const jobsQuery = useQuery({
    queryKey: ['jobs', 'list', jobFilters, jobPage, jobPageSize],
    queryFn: () =>
      apiRequest<JobDTO[]>('get', '/jobs', {
        params: {
          page: jobPage,
          pageSize: jobPageSize,
          keyword: jobFilters.keyword || undefined,
          jobGroup: jobFilters.jobGroup || undefined,
          status: jobFilters.status || undefined,
        },
      }),
  });

  const logsQuery = useQuery({
    queryKey: ['jobs', 'logs', logFilters, logPage, logPageSize],
    queryFn: () =>
      apiRequest<JobLogDTO[]>('get', '/jobs/logs', {
        params: {
          page: logPage,
          pageSize: logPageSize,
          keyword: logFilters.keyword || undefined,
          jobId: logFilters.jobId || undefined,
          status: logFilters.status || undefined,
          triggerType: logFilters.triggerType || undefined,
        },
      }),
  });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['jobs'] });
  };

  const targets = statsQuery.data?.data?.targets ?? [];
  const targetLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of targets) {
      map.set(t.target, t.label);
    }
    return map;
  }, [targets]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        jobName: form.jobName.trim(),
        jobGroup: form.jobGroup,
        invokeTarget: form.invokeTarget,
        cronExpr: form.cronExpr.trim(),
        status: form.status === 0 ? 0 : 1,
        remark: form.remark.trim(),
      };
      if (editingJob) {
        return apiRequest<JobDTO>('put', `/jobs/${editingJob.id}`, { data: payload });
      }
      return apiRequest<JobDTO>('post', '/jobs', { data: payload });
    },
    onSuccess: async () => {
      toast.success(editingJob ? '定时任务已更新' : '定时任务已创建');
      setDialogOpen(false);
      setEditingJob(null);
      setForm(DEFAULT_FORM);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      apiRequest<JobDTO>('patch', `/jobs/${id}/status`, { data: { status } }),
    onSuccess: async (_res, vars) => {
      toast.success(vars.status === 1 ? '任务已启用调度' : '任务已暂停调度');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const runMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest<{ job: JobDTO; log: JobLogDTO }>('post', `/jobs/${id}/run`),
    onSuccess: async (res) => {
      if (res.data?.log?.status === 'failed') {
        toast.error(res.msg || '任务执行失败');
      } else {
        toast.success(res.msg || '任务执行完成');
      }
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest<null>('delete', `/jobs/${id}`),
    onSuccess: async () => {
      toast.success('定时任务已删除');
      setDeleteTarget(null);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const clearLogsMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ removed: number }>('delete', '/jobs/logs/clear', {
        params: { jobId: logFilters.jobId || undefined },
      }),
    onSuccess: async (res) => {
      toast.success(res.msg || '执行日志已清空');
      setClearLogsOpen(false);
      setLogPage(1);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditingJob(null);
    const first = targets[0];
    setForm(
      first
        ? {
            jobName: '',
            jobGroup: first.group,
            invokeTarget: first.target,
            cronExpr: first.defaultCron,
            status: 1,
            remark: '',
          }
        : DEFAULT_FORM,
    );
    setDialogOpen(true);
  };

  const openEdit = (job: JobDTO) => {
    setEditingJob(job);
    setForm({
      jobName: job.jobName,
      jobGroup: job.jobGroup,
      invokeTarget: job.invokeTarget,
      cronExpr: job.cronExpr,
      status: job.status,
      remark: job.remark,
    });
    setDialogOpen(true);
  };

  const openLogsForJob = (jobId: number) => {
    const next = { keyword: '', jobId: String(jobId), status: '', triggerType: '' };
    setLogDraft(next);
    setLogFilters(next);
    setLogPage(1);
    setActiveTab('logs');
  };

  const jobColumns = useMemo<ColumnDef<JobDTO>[]>(
    () => [
      {
        accessorKey: 'jobName',
        header: '任务名称',
        cell: ({ row }) => {
          const j = row.original;
          return (
            <div className="min-w-[180px]">
              <div className="text-sm font-medium text-foreground">{j.jobName}</div>
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {j.invokeTarget}
                {targetLabelMap.get(j.invokeTarget)
                  ? ` · ${targetLabelMap.get(j.invokeTarget)}`
                  : ''}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'jobGroup',
        header: '分组',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {GROUP_LABELS[row.original.jobGroup] ?? row.original.jobGroup}
          </span>
        ),
      },
      {
        accessorKey: 'cronExpr',
        header: 'Cron 表达式 / 下次执行',
        cell: ({ row }) => {
          const j = row.original;
          return (
            <div className="min-w-[155px] font-mono text-xs tabular-nums">
              <div className="font-medium text-foreground">{j.cronExpr}</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {j.status === 1
                  ? j.nextRunAt
                    ? `下次：${formatDateTime(j.nextRunAt)}`
                    : '计算中'
                  : '已暂停'}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '调度状态',
        cell: ({ row }) => (
          <StatusText
            label={row.original.status === 1 ? '运行中' : '已暂停'}
            tone={row.original.status === 1 ? 'success' : 'muted'}
          />
        ),
      },
      {
        accessorKey: 'runCount',
        header: '执行统计',
        cell: ({ row }) => (
          <div className="font-mono text-xs tabular-nums whitespace-nowrap">
            <span className="text-foreground">{row.original.runCount} 次</span>
            {row.original.failCount > 0 ? (
              <span className="ml-1.5 text-destructive">失败 {row.original.failCount}</span>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: 'lastRunAt',
        header: '最近执行',
        cell: ({ row }) => {
          const j = row.original;
          if (!j.lastRunAt) {
            return <span className="text-xs text-muted-foreground">尚未执行</span>;
          }
          return (
            <div className="min-w-[180px] max-w-[260px]">
              <div className="flex items-center gap-2 text-[11px]">
                <StatusText
                  label={j.lastRunStatus === 'failed' ? '失败' : '成功'}
                  tone={j.lastRunStatus === 'failed' ? 'danger' : 'success'}
                />
                <span className="font-mono text-muted-foreground tabular-nums">
                  {formatDateTime(j.lastRunAt)}
                </span>
              </div>
              {j.lastRunMessage ? (
                <div className="mt-0.5 truncate text-[11px] text-muted-foreground" title={j.lastRunMessage}>
                  {j.lastRunMessage}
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
          const j = row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              <AuthButton
                permission="system:job:run"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={runMutation.isPending}
                onClick={() => runMutation.mutate(j.id)}
              >
                <Zap className="h-3 w-3" />
                执行
              </AuthButton>
              <AuthButton
                permission="system:job:update"
                variant="ghost"
                size="icon-sm"
                aria-label={j.status === 1 ? '暂停任务' : '启用任务'}
                disabled={toggleStatusMutation.isPending}
                onClick={() => toggleStatusMutation.mutate({ id: j.id, status: j.status === 1 ? 0 : 1 })}
              >
                {j.status === 1 ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </AuthButton>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="查看执行日志"
                onClick={() => openLogsForJob(j.id)}
              >
                <History className="h-3.5 w-3.5" />
              </Button>
              <AuthButton
                permission="system:job:update"
                variant="ghost"
                size="icon-sm"
                aria-label="编辑任务"
                onClick={() => openEdit(j)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:job:delete"
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:text-destructive"
                aria-label="删除任务"
                onClick={() => setDeleteTarget(j)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [runMutation, targetLabelMap, toggleStatusMutation],
  );

  const logColumns = useMemo<ColumnDef<JobLogDTO>[]>(
    () => [
      {
        accessorKey: 'executedAt',
        header: '执行时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.executedAt)}
          </span>
        ),
      },
      {
        accessorKey: 'jobName',
        header: '任务 / 处理器',
        cell: ({ row }) => (
          <div className="min-w-[160px]">
            <div className="text-xs font-medium text-foreground">{row.original.jobName}</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {row.original.invokeTarget}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'triggerType',
        header: '触发方式',
        cell: ({ row }) => (
          <div className="text-xs whitespace-nowrap">
            <span className="text-foreground">
              {row.original.triggerType === 'manual' ? '手动执行' : '定时调度'}
            </span>
            <div className="font-mono text-[11px] text-muted-foreground">
              {row.original.triggeredBy}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: '结果',
        cell: ({ row }) => (
          <StatusText
            label={row.original.status === 'success' ? '成功' : '失败'}
            tone={row.original.status === 'success' ? 'success' : 'danger'}
          />
        ),
      },
      {
        accessorKey: 'durationMs',
        header: '耗时',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {row.original.durationMs} ms
          </span>
        ),
      },
      {
        accessorKey: 'message',
        header: '执行摘要',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">{row.original.message || '-'}</span>
        ),
      },
    ],
    [],
  );

  const stats = statsQuery.data?.data;
  const jobs = jobsQuery.data?.data ?? [];
  const jobsTotal = jobsQuery.data?.total ?? 0;
  const logs = logsQuery.data?.data ?? [];
  const logsTotal = logsQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">定时任务</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            管理后台周期巡检与治理任务（标准 5 段 Cron 表达式、白名单安全处理器），支持手动触发与执行日志审计
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={jobsQuery.isFetching || logsQuery.isFetching || statsQuery.isFetching}
            onClick={() => void refreshAll()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${jobsQuery.isFetching || logsQuery.isFetching ? 'animate-spin' : ''}`}
            />
            刷新
          </Button>
          <AuthButton permission="system:job:create" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            新增任务
          </AuthButton>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="任务总数"
          value={stats?.totalJobs ?? 0}
          hint="全部受管后台调度任务"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="运行中"
          value={stats?.activeJobs ?? 0}
          hint="按 Cron 表达式自动调度"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="已暂停"
          value={stats?.pausedJobs ?? 0}
          hint="仅保留手动执行能力"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="今日执行次数"
          value={stats?.todayRuns ?? 0}
          hint={`今日异常失败：${stats?.todayFailed ?? 0} 次`}
          loading={statsQuery.isLoading}
        />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-border">
        <button
          type="button"
          onClick={() => setActiveTab('jobs')}
          className={cn(
            'relative pb-2.5 text-sm font-medium transition-colors',
            activeTab === 'jobs'
              ? 'text-foreground after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          任务列表
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={cn(
            'relative pb-2.5 text-sm font-medium transition-colors',
            activeTab === 'logs'
              ? 'text-foreground after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          执行日志
        </button>
      </div>

      {activeTab === 'jobs' ? (
        <DataTable
          columns={jobColumns}
          data={jobs}
          loading={jobsQuery.isLoading}
          emptyTitle="暂无定时任务"
          emptyDescription="点击右上角新增定时任务"
          toolbar={
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setJobFilters({ ...jobDraft, keyword: jobDraft.keyword.trim() });
                setJobPage(1);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={jobDraft.keyword}
                  onChange={(e) => setJobDraft((p) => ({ ...p, keyword: e.target.value }))}
                  placeholder="搜索任务名称 / 处理器 / Cron"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Select
                aria-label="任务分组"
                value={jobDraft.jobGroup}
                onChange={(e) => {
                  const next = { ...jobDraft, jobGroup: e.target.value };
                  setJobDraft(next);
                  setJobFilters(next);
                  setJobPage(1);
                }}
                className="h-8 w-32 text-xs"
              >
                <option value="">全部分组</option>
                <option value="system">系统巡检</option>
                <option value="security">安全防护</option>
                <option value="audit">审计治理</option>
                <option value="notify">通知消息</option>
              </Select>
              <Select
                aria-label="调度状态"
                value={jobDraft.status}
                onChange={(e) => {
                  const next = { ...jobDraft, status: e.target.value };
                  setJobDraft(next);
                  setJobFilters(next);
                  setJobPage(1);
                }}
                className="h-8 w-28 text-xs"
              >
                <option value="">全部状态</option>
                <option value="1">运行中</option>
                <option value="0">已暂停</option>
              </Select>
              <Button type="submit" size="sm" className="h-8">
                查询
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                onClick={() => {
                  const empty = { keyword: '', jobGroup: '', status: '' };
                  setJobDraft(empty);
                  setJobFilters(empty);
                  setJobPage(1);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </Button>
            </form>
          }
          pagination={{
            page: jobPage,
            pageSize: jobPageSize,
            total: jobsTotal,
            onPageChange: setJobPage,
            onPageSizeChange: (next) => {
              setJobPageSize(next);
              setJobPage(1);
            },
          }}
        />
      ) : (
        <DataTable
          columns={logColumns}
          data={logs}
          loading={logsQuery.isLoading}
          emptyTitle="暂无执行日志"
          emptyDescription="当任务自动调度或手动执行后，记录将展示在此处"
          toolbar={
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setLogFilters({ ...logDraft, keyword: logDraft.keyword.trim() });
                  setLogPage(1);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <div className="relative w-52">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={logDraft.keyword}
                    onChange={(e) => setLogDraft((p) => ({ ...p, keyword: e.target.value }))}
                    placeholder="搜索任务 / 摘要 / 执行人"
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <Select
                  aria-label="筛选任务"
                  value={logDraft.jobId}
                  onChange={(e) => {
                    const next = { ...logDraft, jobId: e.target.value };
                    setLogDraft(next);
                    setLogFilters(next);
                    setLogPage(1);
                  }}
                  className="h-8 w-44 text-xs"
                >
                  <option value="">全部任务</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={String(j.id)}>
                      {j.jobName}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="执行结果"
                  value={logDraft.status}
                  onChange={(e) => {
                    const next = { ...logDraft, status: e.target.value };
                    setLogDraft(next);
                    setLogFilters(next);
                    setLogPage(1);
                  }}
                  className="h-8 w-28 text-xs"
                >
                  <option value="">全部结果</option>
                  <option value="success">成功</option>
                  <option value="failed">失败</option>
                </Select>
                <Select
                  aria-label="触发方式"
                  value={logDraft.triggerType}
                  onChange={(e) => {
                    const next = { ...logDraft, triggerType: e.target.value };
                    setLogDraft(next);
                    setLogFilters(next);
                    setLogPage(1);
                  }}
                  className="h-8 w-28 text-xs"
                >
                  <option value="">全部方式</option>
                  <option value="auto">定时调度</option>
                  <option value="manual">手动执行</option>
                </Select>
                <Button type="submit" size="sm" className="h-8">
                  查询
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    const empty = { keyword: '', jobId: '', status: '', triggerType: '' };
                    setLogDraft(empty);
                    setLogFilters(empty);
                    setLogPage(1);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置
                </Button>
              </form>
              <AuthButton
                permission="system:job:delete"
                variant="outline"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                disabled={logsTotal === 0}
                onClick={() => setClearLogsOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空日志
              </AuthButton>
            </div>
          }
          pagination={{
            page: logPage,
            pageSize: logPageSize,
            total: logsTotal,
            onPageChange: setLogPage,
            onPageSizeChange: (next) => {
              setLogPageSize(next);
              setLogPage(1);
            },
          }}
        />
      )}

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setDialogOpen(false);
        }}
        title={editingJob ? '编辑定时任务' : '新增定时任务'}
        description="仅允许绑定系统内置的白名单安全处理器，杜绝任意命令执行风险。Cron 按 UTC 时间解析。"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button
              variant="outline"
              disabled={saveMutation.isPending}
              onClick={() => setDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              disabled={saveMutation.isPending || !form.jobName.trim() || !form.cronExpr.trim()}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? '保存中...' : '保存任务'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="job-name">任务名称 *</Label>
            <Input
              id="job-name"
              value={form.jobName}
              onChange={(e) => setForm((p) => ({ ...p, jobName: e.target.value }))}
              placeholder="例如：每日核心状态巡检"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="job-target">内置处理器 *</Label>
            <Select
              id="job-target"
              value={form.invokeTarget}
              onChange={(e) => {
                const selected = targets.find((t) => t.target === e.target.value);
                setForm((p) => ({
                  ...p,
                  invokeTarget: e.target.value,
                  jobGroup: selected ? selected.group : p.jobGroup,
                  cronExpr: editingJob ? p.cronExpr : selected?.defaultCron ?? p.cronExpr,
                }));
              }}
            >
              {targets.map((t) => (
                <option key={t.target} value={t.target}>
                  {t.label}（{t.target}）
                </option>
              ))}
            </Select>
            {targets.find((t) => t.target === form.invokeTarget)?.description ? (
              <p className="text-[11px] text-muted-foreground">
                {targets.find((t) => t.target === form.invokeTarget)?.description}
              </p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-group">任务分组</Label>
              <Select
                id="job-group"
                value={form.jobGroup}
                onChange={(e) =>
                  setForm((p) => ({ ...p, jobGroup: e.target.value as JobGroup }))
                }
              >
                <option value="system">系统巡检</option>
                <option value="security">安全防护</option>
                <option value="audit">审计治理</option>
                <option value="notify">通知消息</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-status">调度状态</Label>
              <Select
                id="job-status"
                value={String(form.status)}
                onChange={(e) =>
                  setForm((p) => ({ ...p, status: Number(e.target.value) === 0 ? 0 : 1 }))
                }
              >
                <option value="1">运行中</option>
                <option value="0">已暂停</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="job-cron">Cron 表达式（分 时 日 月 周，UTC）*</Label>
            <Input
              id="job-cron"
              value={form.cronExpr}
              onChange={(e) => setForm((p) => ({ ...p, cronExpr: e.target.value }))}
              placeholder="*/15 * * * *"
              className="font-mono"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {CRON_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, cronExpr: preset.value }))}
                  className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="job-remark">备注说明</Label>
            <Textarea
              id="job-remark"
              rows={2}
              value={form.remark}
              onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
              placeholder="说明调度频率及维护目的"
            />
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
        destructive
        loading={deleteMutation.isPending}
        title="删除定时任务"
        confirmLabel="确认删除"
        description={`确定要删除定时任务「${deleteTarget?.jobName ?? ''}」及其全部关联执行日志吗？`}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />

      <ConfirmDialog
        open={clearLogsOpen}
        onOpenChange={(open) => {
          if (!open && !clearLogsMutation.isPending) setClearLogsOpen(false);
        }}
        destructive
        loading={clearLogsMutation.isPending}
        title="清空执行日志"
        confirmLabel="确认清空"
        description={
          logFilters.jobId
            ? '确定要清空当前筛选任务的全部执行日志吗？此操作不可撤销。'
            : '确定要清空所有定时任务的执行日志吗？此操作不可撤销。'
        }
        onConfirm={() => clearLogsMutation.mutate()}
      />
    </div>
  );
}

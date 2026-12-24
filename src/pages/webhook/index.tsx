import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Copy,
  Eye,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Trash2,
  Webhook,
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
import { formatDateTime } from '@/src/lib/utils';
import type {
  WebhookDTO,
  WebhookDeliveryDTO,
  WebhookSecretResultDTO,
  WebhookStatsDTO,
} from '@/src/types';

type ActiveTab = 'subscriptions' | 'deliveries';

interface WebhookFormState {
  name: string;
  url: string;
  events: string[];
  remark: string;
}

const DEFAULT_FORM: WebhookFormState = {
  name: '',
  url: '',
  events: ['webhook.ping'],
  remark: '',
};

const TRIGGER_LABELS: Record<string, string> = {
  event: '事件触发',
  test: '手动测试',
  retry: '失败重试',
};

export function WebhookPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<ActiveTab>('subscriptions');

  // Subscriptions filters
  const [subDraft, setSubDraft] = useState({ keyword: '', status: '' });
  const [subFilters, setSubFilters] = useState(subDraft);
  const [subPage, setSubPage] = useState(1);
  const [subPageSize, setSubPageSize] = useState(10);

  // Deliveries filters
  const [delivDraft, setDelivDraft] = useState({
    webhookId: '',
    event: '',
    status: '',
    keyword: '',
  });
  const [delivFilters, setDelivFilters] = useState(delivDraft);
  const [delivPage, setDelivPage] = useState(1);
  const [delivPageSize, setDelivPageSize] = useState(10);

  // Dialogs
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookDTO | null>(null);
  const [form, setForm] = useState<WebhookFormState>(DEFAULT_FORM);

  const [revealSecret, setRevealSecret] = useState<WebhookSecretResultDTO | null>(null);
  const [copied, setCopied] = useState(false);

  const [rotateTarget, setRotateTarget] = useState<WebhookDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WebhookDTO | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [detailDelivery, setDetailDelivery] = useState<WebhookDeliveryDTO | null>(null);

  const statsQuery = useQuery({
    queryKey: ['webhooks', 'stats'],
    queryFn: () => apiRequest<WebhookStatsDTO>('get', '/webhooks/stats'),
  });

  const listQuery = useQuery({
    queryKey: ['webhooks', 'list', subFilters, subPage, subPageSize],
    queryFn: () =>
      apiRequest<WebhookDTO[]>('get', '/webhooks', {
        params: {
          page: subPage,
          pageSize: subPageSize,
          keyword: subFilters.keyword || undefined,
          status: subFilters.status || undefined,
        },
      }),
  });

  const deliveriesQuery = useQuery({
    queryKey: ['webhooks', 'deliveries', delivFilters, delivPage, delivPageSize],
    queryFn: () =>
      apiRequest<WebhookDeliveryDTO[]>('get', '/webhooks/deliveries', {
        params: {
          page: delivPage,
          pageSize: delivPageSize,
          webhookId: delivFilters.webhookId || undefined,
          event: delivFilters.event || undefined,
          status: delivFilters.status || undefined,
          keyword: delivFilters.keyword || undefined,
        },
      }),
  });

  const availableEvents = statsQuery.data?.data?.availableEvents ?? [];
  const allSubscriptions = listQuery.data?.data ?? [];

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['webhooks'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (): Promise<
      { mode: 'edit'; data: WebhookDTO } | { mode: 'create'; data: WebhookSecretResultDTO }
    > => {
      const payload = {
        name: form.name.trim(),
        url: form.url.trim(),
        events: form.events,
        remark: form.remark.trim(),
      };
      if (editing) {
        const res = await apiRequest<WebhookDTO>('put', `/webhooks/${editing.id}`, {
          data: payload,
        });
        return { mode: 'edit', data: res.data };
      }
      const res = await apiRequest<WebhookSecretResultDTO>('post', '/webhooks', { data: payload });
      return { mode: 'create', data: res.data };
    },
    onSuccess: async (result) => {
      setDialogOpen(false);
      if (result.mode === 'edit') {
        toast.success('Webhook 订阅配置已更新');
        setEditing(null);
      } else {
        setRevealSecret(result.data);
        setCopied(false);
      }
      setForm(DEFAULT_FORM);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      apiRequest<WebhookDTO>('patch', `/webhooks/${id}/status`, { data: { status } }),
    onSuccess: async (_res, vars) => {
      toast.success(vars.status === 1 ? 'Webhook 订阅已启用' : 'Webhook 订阅已停用');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotateSecretMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest<WebhookSecretResultDTO>('post', `/webhooks/${id}/rotate-secret`),
    onSuccess: async (res) => {
      setRotateTarget(null);
      setRevealSecret(res.data);
      setCopied(false);
      toast.success('签名密钥已轮换，请立即保存');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testMutation = useMutation({
    mutationFn: (id: number) => apiRequest<WebhookDeliveryDTO>('post', `/webhooks/${id}/test`),
    onSuccess: async (res) => {
      if (res.data.status === 'success') {
        toast.success(`测试投递成功（HTTP ${res.data.statusCode ?? '-'}，${res.data.durationMs}ms）`);
      } else {
        toast.error(res.msg || '测试投递失败');
      }
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const retryMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest<WebhookDeliveryDTO>('post', `/webhooks/deliveries/${id}/retry`),
    onSuccess: async (res) => {
      if (res.data.status === 'success') {
        toast.success(`重试投递成功（HTTP ${res.data.statusCode ?? '-'}）`);
      } else {
        toast.error(res.msg || '重试投递失败');
      }
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest<null>('delete', `/webhooks/${id}`),
    onSuccess: async () => {
      toast.success('Webhook 订阅已删除');
      setDeleteTarget(null);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const clearDeliveriesMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ removed: number }>('delete', '/webhooks/deliveries/clear', {
        params: { webhookId: delivFilters.webhookId || undefined },
      }),
    onSuccess: async (res) => {
      toast.success(res.msg || '投递日志已清空');
      setClearConfirmOpen(false);
      setDelivPage(1);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    setForm(DEFAULT_FORM);
    setDialogOpen(true);
  };

  const openEdit = (w: WebhookDTO) => {
    setEditing(w);
    setForm({
      name: w.name,
      url: w.url,
      events: [...w.events],
      remark: w.remark,
    });
    setDialogOpen(true);
  };

  const toggleEvent = (key: string) => {
    setForm((prev) => ({
      ...prev,
      events: prev.events.includes(key)
        ? prev.events.filter((e) => e !== key)
        : [...prev.events, key],
    }));
  };

  const handleCopySecret = async () => {
    if (!revealSecret?.plainSecret) return;
    try {
      await navigator.clipboard.writeText(revealSecret.plainSecret);
      setCopied(true);
      toast.success('已复制签名密钥到剪贴板');
    } catch {
      toast.error('剪贴板写入失败，请手动选中复制');
    }
  };

  const viewWebhookDeliveries = (webhookId: number) => {
    const next = { webhookId: String(webhookId), event: '', status: '', keyword: '' };
    setDelivDraft(next);
    setDelivFilters(next);
    setDelivPage(1);
    setActiveTab('deliveries');
  };

  const subColumns = useMemo<ColumnDef<WebhookDTO>[]>(
    () => [
      {
        accessorKey: 'name',
        header: '订阅名称 / 回调地址',
        cell: ({ row }) => {
          const w = row.original;
          return (
            <div className="min-w-[220px] max-w-[320px]">
              <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Webhook className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate">{w.name}</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground truncate" title={w.url}>
                {w.url}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'events',
        header: '订阅事件',
        cell: ({ row }) => {
          const evs = row.original.events;
          const preview = evs.slice(0, 2).join(', ');
          const extra = evs.length > 2 ? ` +${evs.length - 2}` : '';
          return (
            <div className="min-w-[150px] max-w-[230px]" title={evs.join('\n')}>
              <div className="font-mono text-[11px] text-foreground truncate">
                {preview}
                {extra ? <span className="text-muted-foreground">{extra}</span> : null}
              </div>
              <div className="text-[11px] text-muted-foreground">共 {evs.length} 类事件</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'secretMasked',
        header: '签名密钥',
        cell: ({ row }) => {
          const w = row.original;
          return (
            <div className="min-w-[130px]">
              <div className="font-mono text-[11px] text-foreground">{w.secretMasked}</div>
              {!w.hasSecret ? (
                <div className="text-[10px] text-amber-600 dark:text-amber-400">待轮换后启用</div>
              ) : null}
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => (
          <StatusText
            label={row.original.status === 1 ? '启用中' : '已停用'}
            tone={row.original.status === 1 ? 'success' : 'muted'}
          />
        ),
      },
      {
        accessorKey: 'deliveryCount',
        header: '投递统计',
        cell: ({ row }) => {
          const w = row.original;
          return (
            <div className="min-w-[130px] font-mono text-xs tabular-nums">
              <div className="text-foreground">
                {w.deliveryCount} 次
                {w.failCount > 0 ? (
                  <span className="ml-1.5 text-destructive">失败 {w.failCount}</span>
                ) : null}
              </div>
              <div className="text-[11px] text-muted-foreground">
                {w.lastDeliveryAt ? formatDateTime(w.lastDeliveryAt) : '尚未投递'}
              </div>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        cell: ({ row }) => {
          const w = row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              <AuthButton
                permission="system:webhook:update"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={toggleStatusMutation.isPending}
                onClick={() =>
                  toggleStatusMutation.mutate({ id: w.id, status: w.status === 1 ? 0 : 1 })
                }
              >
                {w.status === 1 ? '停用' : '启用'}
              </AuthButton>
              <AuthButton
                permission="system:webhook:update"
                variant="ghost"
                size="icon-sm"
                aria-label="发送测试"
                disabled={testMutation.isPending}
                onClick={() => testMutation.mutate(w.id)}
              >
                <Send className="h-3.5 w-3.5" />
              </AuthButton>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="投递日志"
                onClick={() => viewWebhookDeliveries(w.id)}
              >
                <History className="h-3.5 w-3.5" />
              </Button>
              <AuthButton
                permission="system:webhook:update"
                variant="ghost"
                size="icon-sm"
                aria-label="轮换密钥"
                onClick={() => setRotateTarget(w)}
              >
                <RotateCw className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:webhook:update"
                variant="ghost"
                size="icon-sm"
                aria-label="编辑订阅"
                onClick={() => openEdit(w)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:webhook:delete"
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:text-destructive"
                aria-label="删除订阅"
                onClick={() => setDeleteTarget(w)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [testMutation, toggleStatusMutation],
  );

  const delivColumns = useMemo<ColumnDef<WebhookDeliveryDTO>[]>(
    () => [
      {
        accessorKey: 'deliveredAt',
        header: '投递时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.deliveredAt)}
          </span>
        ),
      },
      {
        accessorKey: 'webhookName',
        header: '订阅 / 事件',
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="min-w-[170px]">
              <div className="text-xs font-medium text-foreground">{d.webhookName}</div>
              <div className="font-mono text-[11px] text-muted-foreground">{d.event}</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'triggerType',
        header: '触发方式',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {TRIGGER_LABELS[row.original.triggerType] ?? row.original.triggerType}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: '结果 / 状态码',
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <StatusText
                label={d.status === 'success' ? '成功' : '失败'}
                tone={d.status === 'success' ? 'success' : 'danger'}
              />
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {d.statusCode !== null ? `HTTP ${d.statusCode}` : '网络错误'}
              </span>
            </div>
          );
        },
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
        accessorKey: 'errorMessage',
        header: '响应 / 错误摘要',
        cell: ({ row }) => {
          const d = row.original;
          const text = d.errorMessage || d.responseSnippet || '-';
          return (
            <div className="max-w-[260px] truncate text-xs text-muted-foreground" title={text}>
              {text}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="查看详情"
                onClick={() => setDetailDelivery(d)}
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
              <AuthButton
                permission="system:webhook:update"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={retryMutation.isPending}
                onClick={() => retryMutation.mutate(d.id)}
              >
                重试
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [retryMutation],
  );

  const stats = statsQuery.data?.data;
  const subRows = listQuery.data?.data ?? [];
  const subTotal = listQuery.data?.total ?? 0;
  const delivRows = deliveriesQuery.data?.data ?? [];
  const delivTotal = deliveriesQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Webhook 订阅</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            向外部系统推送管理事件并记录投递回执，所有请求附带{' '}
            <span className="font-mono">HMAC-SHA256</span> 签名，并强制拦截内网与重定向目标
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={listQuery.isFetching || deliveriesQuery.isFetching || statsQuery.isFetching}
            onClick={() => void refreshAll()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                listQuery.isFetching || deliveriesQuery.isFetching ? 'animate-spin' : ''
              }`}
            />
            刷新
          </Button>
          <AuthButton permission="system:webhook:create" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            新建订阅
          </AuthButton>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="订阅总数"
          value={stats?.totalWebhooks ?? 0}
          hint="已登记的外部回调端点"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="启用中"
          value={stats?.activeWebhooks ?? 0}
          hint="监听并推送已订阅事件"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="今日投递"
          value={stats?.todayDeliveries ?? 0}
          hint="含事件触发、测试与重试"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="今日失败"
          value={stats?.todayFailed ?? 0}
          hint="可在投递日志中一键重试"
          loading={statsQuery.isLoading}
        />
      </div>

      <div className="flex items-center gap-2 border-b border-border">
        <button
          type="button"
          onClick={() => setActiveTab('subscriptions')}
          className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
            activeTab === 'subscriptions'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          订阅列表
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('deliveries')}
          className={`border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
            activeTab === 'deliveries'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          投递日志
        </button>
      </div>

      {activeTab === 'subscriptions' ? (
        <DataTable
          columns={subColumns}
          data={subRows}
          loading={listQuery.isLoading}
          emptyTitle="暂无 Webhook 订阅"
          emptyDescription="点击右上角新建订阅以接收平台管理事件推送"
          toolbar={
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSubFilters({ ...subDraft, keyword: subDraft.keyword.trim() });
                setSubPage(1);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative w-60">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={subDraft.keyword}
                  onChange={(e) => setSubDraft((p) => ({ ...p, keyword: e.target.value }))}
                  placeholder="搜索名称 / URL / 事件"
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Select
                aria-label="订阅状态"
                value={subDraft.status}
                onChange={(e) => {
                  const next = { ...subDraft, status: e.target.value };
                  setSubDraft(next);
                  setSubFilters(next);
                  setSubPage(1);
                }}
                className="h-8 w-28 text-xs"
              >
                <option value="">全部状态</option>
                <option value="1">启用中</option>
                <option value="0">已停用</option>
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
                  const empty = { keyword: '', status: '' };
                  setSubDraft(empty);
                  setSubFilters(empty);
                  setSubPage(1);
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </Button>
            </form>
          }
          pagination={{
            page: subPage,
            pageSize: subPageSize,
            total: subTotal,
            onPageChange: setSubPage,
            onPageSizeChange: (next) => {
              setSubPageSize(next);
              setSubPage(1);
            },
          }}
        />
      ) : (
        <DataTable
          columns={delivColumns}
          data={delivRows}
          loading={deliveriesQuery.isLoading}
          emptyTitle="暂无投递记录"
          emptyDescription="触发事件或点击订阅列表中的发送测试按钮后将在此显示"
          toolbar={
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setDelivFilters({ ...delivDraft, keyword: delivDraft.keyword.trim() });
                  setDelivPage(1);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <Select
                  aria-label="筛选订阅"
                  value={delivDraft.webhookId}
                  onChange={(e) => {
                    const next = { ...delivDraft, webhookId: e.target.value };
                    setDelivDraft(next);
                    setDelivFilters(next);
                    setDelivPage(1);
                  }}
                  className="h-8 w-40 text-xs"
                >
                  <option value="">全部订阅</option>
                  {allSubscriptions.map((w) => (
                    <option key={w.id} value={String(w.id)}>
                      {w.name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="筛选事件"
                  value={delivDraft.event}
                  onChange={(e) => {
                    const next = { ...delivDraft, event: e.target.value };
                    setDelivDraft(next);
                    setDelivFilters(next);
                    setDelivPage(1);
                  }}
                  className="h-8 w-40 text-xs"
                >
                  <option value="">全部事件</option>
                  {availableEvents.map((ev) => (
                    <option key={ev.key} value={ev.key}>
                      {ev.label}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="投递结果"
                  value={delivDraft.status}
                  onChange={(e) => {
                    const next = { ...delivDraft, status: e.target.value };
                    setDelivDraft(next);
                    setDelivFilters(next);
                    setDelivPage(1);
                  }}
                  className="h-8 w-28 text-xs"
                >
                  <option value="">全部结果</option>
                  <option value="success">成功</option>
                  <option value="failed">失败</option>
                </Select>
                <Input
                  value={delivDraft.keyword}
                  onChange={(e) => setDelivDraft((p) => ({ ...p, keyword: e.target.value }))}
                  placeholder="搜索 URL / 错误信息"
                  className="h-8 w-44 text-xs"
                />
                <Button type="submit" size="sm" className="h-8">
                  查询
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  onClick={() => {
                    const empty = { webhookId: '', event: '', status: '', keyword: '' };
                    setDelivDraft(empty);
                    setDelivFilters(empty);
                    setDelivPage(1);
                  }}
                >
                  重置
                </Button>
              </form>
              <AuthButton
                permission="system:webhook:delete"
                variant="outline"
                size="sm"
                className="h-8 text-destructive hover:text-destructive"
                disabled={delivRows.length === 0}
                onClick={() => setClearConfirmOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空日志
              </AuthButton>
            </div>
          }
          pagination={{
            page: delivPage,
            pageSize: delivPageSize,
            total: delivTotal,
            onPageChange: setDelivPage,
            onPageSizeChange: (next) => {
              setDelivPageSize(next);
              setDelivPage(1);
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
        title={editing ? '编辑 Webhook 订阅' : '新建 Webhook 订阅'}
        description="仅允许公网 HTTP/HTTPS 回调地址，系统会自动拦截回环、私网、元数据及重定向目标。"
        maxWidthClass="max-w-xl"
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
              disabled={
                saveMutation.isPending ||
                !form.name.trim() ||
                !form.url.trim() ||
                form.events.length === 0
              }
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? '保存中...' : editing ? '保存修改' : '创建订阅'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="wh-name">订阅名称 *</Label>
            <Input
              id="wh-name"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="例如：安全告警网关"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wh-url">回调 URL *</Label>
            <Input
              id="wh-url"
              value={form.url}
              onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
              placeholder="https://hooks.your-domain.com/events"
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>订阅事件（已选 {form.events.length} 类）*</Label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setForm((p) => ({ ...p, events: availableEvents.map((e) => e.key) }))
                  }
                  className="text-primary hover:underline"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, events: [] }))}
                  className="text-muted-foreground hover:text-foreground"
                >
                  清空
                </button>
              </div>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2 rounded-md border border-border p-2 max-h-56 overflow-y-auto">
              {availableEvents.map((ev) => {
                const checked = form.events.includes(ev.key);
                return (
                  <label
                    key={ev.key}
                    className={`flex cursor-pointer items-start gap-2 rounded-sm px-2 py-1.5 text-xs transition-colors ${
                      checked
                        ? 'bg-primary/10 text-foreground'
                        : 'text-muted-foreground hover:bg-muted/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleEvent(ev.key)}
                      className="mt-0.5 rounded border-input accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium text-foreground">{ev.label}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground truncate">
                        {ev.key}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wh-remark">备注说明</Label>
            <Textarea
              id="wh-remark"
              rows={2}
              value={form.remark}
              onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
              placeholder="记录接收方系统、值班群或对接说明"
            />
          </div>
        </div>
      </Dialog>

      {/* One-time Signing Secret Reveal Dialog */}
      <Dialog
        open={revealSecret !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevealSecret(null);
            setCopied(false);
          }
        }}
        title="请立即保存您的签名密钥"
        description="该密钥用于校验 X-Webhook-Signature 请求头，明文仅在此处展示一次，关闭后无法再次找回。"
        maxWidthClass="max-w-lg"
        footer={
          <Button
            onClick={() => {
              setRevealSecret(null);
              setCopied(false);
            }}
          >
            我已安全保存，关闭
          </Button>
        }
      >
        {revealSecret ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>订阅名称</Label>
              <div className="text-sm font-medium text-foreground">{revealSecret.webhook.name}</div>
            </div>
            <div className="space-y-1.5">
              <Label>签名密钥（仅显示一次）</Label>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={revealSecret.plainSecret}
                  className="bg-muted/50 font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" size="sm" onClick={() => void handleCopySecret()}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '已复制' : '复制'}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>验签方式</Label>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] text-muted-foreground">
                {`expected = "sha256=" + hmac_sha256(secret, timestamp + "." + rawBody)\n// 校验请求头 X-Webhook-Signature 与 X-Webhook-Timestamp`}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>

      {/* Delivery Detail Dialog */}
      <Dialog
        open={detailDelivery !== null}
        onOpenChange={(open) => {
          if (!open) setDetailDelivery(null);
        }}
        title="投递详情"
        description={detailDelivery ? `${detailDelivery.webhookName} · ${detailDelivery.event}` : ''}
        maxWidthClass="max-w-xl"
        footer={
          <Button variant="outline" onClick={() => setDetailDelivery(null)}>
            关闭
          </Button>
        }
      >
        {detailDelivery ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 p-3">
              <div>
                <div className="text-muted-foreground">Delivery ID</div>
                <div className="mt-0.5 font-mono text-foreground break-all">
                  {detailDelivery.deliveryId}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">状态 / 耗时</div>
                <div className="mt-0.5 font-mono text-foreground">
                  {detailDelivery.status === 'success' ? '成功' : '失败'} /{' '}
                  {detailDelivery.statusCode !== null ? `HTTP ${detailDelivery.statusCode}` : '网络错误'} /{' '}
                  {detailDelivery.durationMs}ms
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-muted-foreground">目标 URL</div>
                <div className="mt-0.5 font-mono text-foreground break-all">{detailDelivery.url}</div>
              </div>
            </div>
            {detailDelivery.errorMessage ? (
              <div className="space-y-1">
                <Label>错误说明</Label>
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-destructive">
                  {detailDelivery.errorMessage}
                </div>
              </div>
            ) : null}
            <div className="space-y-1">
              <Label>请求载荷</Label>
              <pre className="max-h-40 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px] text-foreground">
                {detailDelivery.requestPayload}
              </pre>
            </div>
            <div className="space-y-1">
              <Label>响应摘要</Label>
              <pre className="max-h-32 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-[11px] text-muted-foreground">
                {detailDelivery.responseSnippet || '（无响应体）'}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={rotateTarget !== null}
        onOpenChange={(open) => {
          if (!open && !rotateSecretMutation.isPending) setRotateTarget(null);
        }}
        destructive
        loading={rotateSecretMutation.isPending}
        title="轮换签名密钥"
        confirmLabel="确认轮换"
        description={`确定要轮换「${rotateTarget?.name ?? ''}」的签名密钥吗？轮换后请及时更新接收端的验签密钥。`}
        onConfirm={() => {
          if (rotateTarget) rotateSecretMutation.mutate(rotateTarget.id);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
        destructive
        loading={deleteMutation.isPending}
        title="删除 Webhook 订阅"
        confirmLabel="确认删除"
        description={`确定要删除「${deleteTarget?.name ?? ''}」及其全部关联投递日志吗？`}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />

      <ConfirmDialog
        open={clearConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !clearDeliveriesMutation.isPending) setClearConfirmOpen(false);
        }}
        destructive
        loading={clearDeliveriesMutation.isPending}
        title="清空投递日志"
        confirmLabel="确认清空"
        description={
          delivFilters.webhookId
            ? '确定清空当前筛选订阅下的所有投递日志吗？'
            : '确定清空全部 Webhook 投递日志吗？'
        }
        onConfirm={() => clearDeliveriesMutation.mutate()}
      />
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  FlaskConical,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuthButton } from '@/src/components/business/auth-button';
import { ConfirmDialog } from '@/src/components/business/confirm-dialog';
import { DataTable } from '@/src/components/business/data-table';
import { StatCard } from '@/src/components/business/stat-card';
import { StatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent } from '@/src/components/ui/card';
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Textarea } from '@/src/components/ui/textarea';
import { apiRequest } from '@/src/lib/request';
import { formatDateTime } from '@/src/lib/utils';
import type {
  IpRuleDTO,
  IpRuleStatsDTO,
  IpRuleTestResultDTO,
  IpRuleType,
} from '@/src/types';

interface RuleFormState {
  ipCidr: string;
  ruleType: IpRuleType;
  status: number;
  expiresAt: string;
  remark: string;
}

const DEFAULT_FORM: RuleFormState = {
  ipCidr: '',
  ruleType: 'deny',
  status: 1,
  expiresAt: '',
  remark: '',
};

function toDateTimeLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function IpRulePage() {
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState({ keyword: '', ruleType: '', status: '' });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<IpRuleDTO | null>(null);
  const [form, setForm] = useState<RuleFormState>(DEFAULT_FORM);
  const [deleteTarget, setDeleteTarget] = useState<IpRuleDTO | null>(null);

  const [testIp, setTestIp] = useState('');
  const [testResult, setTestResult] = useState<IpRuleTestResultDTO | null>(null);

  const statsQuery = useQuery({
    queryKey: ['ip-rules', 'stats'],
    queryFn: () => apiRequest<IpRuleStatsDTO>('get', '/ip-rules/stats'),
  });

  const rulesQuery = useQuery({
    queryKey: ['ip-rules', 'list', filters, page, pageSize],
    queryFn: () =>
      apiRequest<IpRuleDTO[]>('get', '/ip-rules', {
        params: {
          page,
          pageSize,
          keyword: filters.keyword || undefined,
          ruleType: filters.ruleType || undefined,
          status: filters.status || undefined,
        },
      }),
  });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ip-rules'] });
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ipCidr: form.ipCidr.trim(),
        ruleType: form.ruleType,
        status: form.status === 0 ? 0 : 1,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        remark: form.remark.trim(),
      };
      if (editingRule) {
        return apiRequest<IpRuleDTO>('put', `/ip-rules/${editingRule.id}`, { data: payload });
      }
      return apiRequest<IpRuleDTO>('post', '/ip-rules', { data: payload });
    },
    onSuccess: async () => {
      toast.success(editingRule ? 'IP 规则已更新' : 'IP 规则已创建');
      setDialogOpen(false);
      setEditingRule(null);
      setForm(DEFAULT_FORM);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: 0 | 1 }) =>
      apiRequest<IpRuleDTO>('patch', `/ip-rules/${id}/status`, { data: { status } }),
    onSuccess: async (_res, vars) => {
      toast.success(vars.status === 1 ? '规则已启用' : '规则已停用');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest<null>('delete', `/ip-rules/${id}`),
    onSuccess: async () => {
      toast.success('IP 规则已删除');
      setDeleteTarget(null);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const testMutation = useMutation({
    mutationFn: (ip: string) =>
      apiRequest<IpRuleTestResultDTO>('post', '/ip-rules/test', { data: { ip } }),
    onSuccess: (res) => {
      setTestResult(res.data);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditingRule(null);
    setForm(DEFAULT_FORM);
    setDialogOpen(true);
  };

  const openEdit = (rule: IpRuleDTO) => {
    setEditingRule(rule);
    setForm({
      ipCidr: rule.ipCidr,
      ruleType: rule.ruleType,
      status: rule.status,
      expiresAt: toDateTimeLocal(rule.expiresAt),
      remark: rule.remark,
    });
    setDialogOpen(true);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters({ ...draft, keyword: draft.keyword.trim() });
    setPage(1);
  };

  const handleReset = () => {
    const empty = { keyword: '', ruleType: '', status: '' };
    setDraft(empty);
    setFilters(empty);
    setPage(1);
  };

  const columns = useMemo<ColumnDef<IpRuleDTO>[]>(
    () => [
      {
        accessorKey: 'ipCidr',
        header: 'IP / CIDR 网段',
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-foreground whitespace-nowrap">
            {row.original.ipCidr}
          </span>
        ),
      },
      {
        accessorKey: 'ruleType',
        header: '规则类型',
        cell: ({ row }) =>
          row.original.ruleType === 'allow' ? (
            <StatusText label="白名单放行" tone="success" />
          ) : (
            <StatusText label="黑名单拦截" tone="danger" />
          ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => {
          const r = row.original;
          const expired = Boolean(r.expiresAt && new Date(r.expiresAt).getTime() <= Date.now());
          if (expired) {
            return <StatusText label="已过期" tone="muted" />;
          }
          return (
            <StatusText
              label={r.status === 1 ? '启用中' : '已停用'}
              tone={r.status === 1 ? 'info' : 'muted'}
            />
          );
        },
      },
      {
        accessorKey: 'hitCount',
        header: '命中次数',
        cell: ({ row }) => (
          <div className="min-w-[90px] font-mono text-xs tabular-nums">
            <div className="text-foreground">{row.original.hitCount}</div>
            {row.original.lastHitAt ? (
              <div className="text-[11px] text-muted-foreground">
                {formatDateTime(row.original.lastHitAt)}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: 'expiresAt',
        header: '有效期',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {row.original.expiresAt ? formatDateTime(row.original.expiresAt) : '永久生效'}
          </span>
        ),
      },
      {
        accessorKey: 'remark',
        header: '备注',
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">{row.original.remark || '-'}</span>
        ),
      },
      {
        accessorKey: 'createdBy',
        header: '创建人',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground whitespace-nowrap">
            {row.original.createdBy || '-'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              <AuthButton
                permission="system:ip_rule:update"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={toggleStatusMutation.isPending}
                onClick={() =>
                  toggleStatusMutation.mutate({ id: r.id, status: r.status === 1 ? 0 : 1 })
                }
              >
                {r.status === 1 ? '停用' : '启用'}
              </AuthButton>
              <AuthButton
                permission="system:ip_rule:update"
                variant="ghost"
                size="icon-sm"
                aria-label="编辑规则"
                onClick={() => openEdit(r)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:ip_rule:delete"
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:text-destructive"
                aria-label="删除规则"
                onClick={() => setDeleteTarget(r)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </AuthButton>
            </div>
          );
        },
      },
    ],
    [toggleStatusMutation],
  );

  const stats = statsQuery.data?.data;
  const rows = rulesQuery.data?.data ?? [];
  const total = rulesQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">IP 访问控制</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            管理接口层白名单与黑名单规则（支持 IPv4 / CIDR / IPv6），白名单优先级高于黑名单，并内置防误锁保护
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={rulesQuery.isFetching || statsQuery.isFetching}
            onClick={() => void refreshAll()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${rulesQuery.isFetching ? 'animate-spin' : ''}`} />
            刷新
          </Button>
          <AuthButton permission="system:ip_rule:create" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            新增规则
          </AuthButton>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="规则总数"
          value={stats?.totalRules ?? 0}
          hint="包含已停用与已过期规则"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="生效白名单"
          value={stats?.activeAllow ?? 0}
          hint="优先放行，覆盖黑名单"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="生效黑名单"
          value={stats?.activeDeny ?? 0}
          hint="命中后直接返回 403 拦截"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="累计命中次数"
          value={stats?.totalHits ?? 0}
          hint={stats?.clientIp ? `当前请求 IP：${stats.clientIp}` : '按当前生效规则统计'}
          loading={statsQuery.isLoading}
        />
      </div>

      {/* Live IP Strategy Simulator */}
      <Card>
        <CardContent className="p-4">
          <form
            className="flex flex-wrap items-center gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!testIp.trim()) return;
              testMutation.mutate(testIp.trim());
            }}
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-foreground whitespace-nowrap">
              <FlaskConical className="h-3.5 w-3.5 text-primary" />
              IP 命中测试
            </div>
            <Input
              value={testIp}
              onChange={(e) => setTestIp(e.target.value)}
              placeholder="输入 IPv4 / IPv6 地址，如 198.51.100.23 或 10.24.1.8"
              className="h-8 w-72 font-mono text-xs"
            />
            <Button type="submit" variant="outline" size="sm" className="h-8" disabled={testMutation.isPending}>
              {testMutation.isPending ? '检测中...' : '测试匹配'}
            </Button>
            {testResult ? (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <StatusText
                  label={testResult.allowed ? '放行' : '拦截 (403)'}
                  tone={testResult.allowed ? 'success' : 'danger'}
                />
                <span className="text-muted-foreground">{testResult.reason}</span>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={rows}
        loading={rulesQuery.isLoading}
        emptyTitle="暂无 IP 访问规则"
        emptyDescription="点击右上角新增白名单或黑名单规则"
        toolbar={
          <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={draft.keyword}
                onChange={(e) => setDraft((prev) => ({ ...prev, keyword: e.target.value }))}
                placeholder="搜索 IP / 网段 / 备注"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select
              aria-label="规则类型"
              value={draft.ruleType}
              onChange={(e) => {
                const next = { ...draft, ruleType: e.target.value };
                setDraft(next);
                setFilters(next);
                setPage(1);
              }}
              className="h-8 w-32 text-xs"
            >
              <option value="">全部类型</option>
              <option value="allow">白名单</option>
              <option value="deny">黑名单</option>
            </Select>
            <Select
              aria-label="状态"
              value={draft.status}
              onChange={(e) => {
                const next = { ...draft, status: e.target.value };
                setDraft(next);
                setFilters(next);
                setPage(1);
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

      {/* Create / Edit dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setDialogOpen(false);
        }}
        title={editingRule ? '编辑 IP 访问规则' : '新增 IP 访问规则'}
        description="支持单个 IPv4/IPv6 或 IPv4 CIDR 网段；保存黑名单前将自动校验避免误锁当前管理 IP。"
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
              disabled={saveMutation.isPending || !form.ipCidr.trim()}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? '保存中...' : '保存规则'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ip-cidr">IP 或 CIDR 网段 *</Label>
            <Input
              id="ip-cidr"
              value={form.ipCidr}
              onChange={(e) => setForm((prev) => ({ ...prev, ipCidr: e.target.value }))}
              placeholder="例如 198.51.100.23 或 10.24.0.0/16"
              className="font-mono"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ip-type">规则类型</Label>
              <Select
                id="ip-type"
                value={form.ruleType}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, ruleType: e.target.value as IpRuleType }))
                }
              >
                <option value="deny">黑名单（拦截 403）</option>
                <option value="allow">白名单（优先放行）</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ip-status">规则状态</Label>
              <Select
                id="ip-status"
                value={String(form.status)}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, status: Number(e.target.value) === 0 ? 0 : 1 }))
                }
              >
                <option value="1">启用</option>
                <option value="0">停用</option>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ip-expires">过期时间（留空表示永久生效）</Label>
            <Input
              id="ip-expires"
              type="datetime-local"
              value={form.expiresAt}
              onChange={(e) => setForm((prev) => ({ ...prev, expiresAt: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ip-remark">备注说明</Label>
            <Textarea
              id="ip-remark"
              rows={3}
              value={form.remark}
              onChange={(e) => setForm((prev) => ({ ...prev, remark: e.target.value }))}
              placeholder="记录封禁原因、工单号或办公网段归属"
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
        title="删除 IP 访问规则"
        confirmLabel="确认删除"
        description={`确定要删除规则「${deleteTarget?.ipCidr ?? ''}」（${deleteTarget?.ruleType === 'allow' ? '白名单' : '黑名单'}）吗？删除后将立即生效。`}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

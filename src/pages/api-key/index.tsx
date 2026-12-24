import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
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
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { Textarea } from '@/src/components/ui/textarea';
import { apiRequest } from '@/src/lib/request';
import { formatDateTime } from '@/src/lib/utils';
import type { ApiKeyDTO, ApiKeySecretResultDTO, ApiKeyStatsDTO } from '@/src/types';

interface ApiKeyFormState {
  name: string;
  scopes: string[];
  allowedIpsText: string;
  expiresAt: string;
  remark: string;
}

const DEFAULT_FORM: ApiKeyFormState = {
  name: '',
  scopes: ['dashboard:view'],
  allowedIpsText: '',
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

export function ApiKeyPage() {
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState({ keyword: '', status: '' });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<ApiKeyDTO | null>(null);
  const [form, setForm] = useState<ApiKeyFormState>(DEFAULT_FORM);
  const [scopeQuery, setScopeQuery] = useState('');

  const [revealSecret, setRevealSecret] = useState<ApiKeySecretResultDTO | null>(null);
  const [copied, setCopied] = useState(false);

  const [rotateTarget, setRotateTarget] = useState<ApiKeyDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiKeyDTO | null>(null);

  const statsQuery = useQuery({
    queryKey: ['api-keys', 'stats'],
    queryFn: () => apiRequest<ApiKeyStatsDTO>('get', '/api-keys/stats'),
  });

  const listQuery = useQuery({
    queryKey: ['api-keys', 'list', filters, page, pageSize],
    queryFn: () =>
      apiRequest<ApiKeyDTO[]>('get', '/api-keys', {
        params: {
          page,
          pageSize,
          keyword: filters.keyword || undefined,
          status: filters.status || undefined,
        },
      }),
  });

  const availableScopes = statsQuery.data?.data?.availableScopes ?? [];
  const filteredScopes = useMemo(() => {
    const q = scopeQuery.trim().toLowerCase();
    if (!q) return availableScopes;
    return availableScopes.filter(
      (s) => s.key.toLowerCase().includes(q) || s.label.toLowerCase().includes(q),
    );
  }, [availableScopes, scopeQuery]);

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['api-keys'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (): Promise<
      { mode: 'edit'; data: ApiKeyDTO } | { mode: 'create'; data: ApiKeySecretResultDTO }
    > => {
      const allowedIps = form.allowedIpsText
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: form.name.trim(),
        scopes: form.scopes,
        allowedIps,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        remark: form.remark.trim(),
      };
      if (editingKey) {
        const res = await apiRequest<ApiKeyDTO>('put', `/api-keys/${editingKey.id}`, {
          data: payload,
        });
        return { mode: 'edit', data: res.data };
      }
      const res = await apiRequest<ApiKeySecretResultDTO>('post', '/api-keys', { data: payload });
      return { mode: 'create', data: res.data };
    },
    onSuccess: async (result) => {
      setDialogOpen(false);
      if (result.mode === 'edit') {
        toast.success('API 密钥配置已更新');
        setEditingKey(null);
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
      apiRequest<ApiKeyDTO>('patch', `/api-keys/${id}/status`, { data: { status } }),
    onSuccess: async (_res, vars) => {
      toast.success(vars.status === 1 ? 'API 密钥已启用' : 'API 密钥已停用');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const rotateMutation = useMutation({
    mutationFn: (id: number) =>
      apiRequest<ApiKeySecretResultDTO>('post', `/api-keys/${id}/rotate`),
    onSuccess: async (res) => {
      setRotateTarget(null);
      setRevealSecret(res.data);
      setCopied(false);
      toast.success('密钥已轮换，请立即复制保存新密钥');
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest<null>('delete', `/api-keys/${id}`),
    onSuccess: async () => {
      toast.success('API 密钥已永久删除');
      setDeleteTarget(null);
      await refreshAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditingKey(null);
    setForm(DEFAULT_FORM);
    setScopeQuery('');
    setDialogOpen(true);
  };

  const openEdit = (k: ApiKeyDTO) => {
    setEditingKey(k);
    setForm({
      name: k.name,
      scopes: [...k.scopes],
      allowedIpsText: k.allowedIps.join('\n'),
      expiresAt: toDateTimeLocal(k.expiresAt),
      remark: k.remark,
    });
    setScopeQuery('');
    setDialogOpen(true);
  };

  const toggleScope = (key: string) => {
    setForm((prev) => ({
      ...prev,
      scopes: prev.scopes.includes(key)
        ? prev.scopes.filter((s) => s !== key)
        : [...prev.scopes, key],
    }));
  };

  const selectReadOnlyScopes = () => {
    const readKeys = availableScopes
      .filter((s) => s.key.endsWith(':list') || s.key.endsWith(':view'))
      .map((s) => s.key);
    setForm((prev) => ({ ...prev, scopes: readKeys }));
  };

  const handleCopyPlainKey = async () => {
    if (!revealSecret?.plainKey) return;
    try {
      await navigator.clipboard.writeText(revealSecret.plainKey);
      setCopied(true);
      toast.success('已复制明文密钥到剪贴板');
    } catch {
      toast.error('剪贴板写入失败，请手动选中复制');
    }
  };

  const columns = useMemo<ColumnDef<ApiKeyDTO>[]>(
    () => [
      {
        accessorKey: 'name',
        header: '名称 / 密钥前缀',
        cell: ({ row }) => {
          const k = row.original;
          return (
            <div className="min-w-[190px]">
              <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <KeyRound className="h-3.5 w-3.5 text-primary" />
                {k.name}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                {k.keyMasked}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'scopes',
        header: '授权权限范围',
        cell: ({ row }) => {
          const scopes = row.original.scopes;
          const preview = scopes.slice(0, 2).join(', ');
          const extra = scopes.length > 2 ? ` +${scopes.length - 2}` : '';
          return (
            <div className="min-w-[160px] max-w-[240px]" title={scopes.join('\n')}>
              <div className="font-mono text-[11px] text-foreground truncate">
                {preview}
                {extra ? <span className="text-muted-foreground">{extra}</span> : null}
              </div>
              <div className="text-[11px] text-muted-foreground">共 {scopes.length} 项权限</div>
            </div>
          );
        },
      },
      {
        accessorKey: 'allowedIps',
        header: 'IP 限制',
        cell: ({ row }) => {
          const ips = row.original.allowedIps;
          if (!ips || ips.length === 0) {
            return <span className="text-xs text-muted-foreground">不限制</span>;
          }
          return (
            <span
              className="font-mono text-xs text-foreground whitespace-nowrap"
              title={ips.join('\n')}
            >
              {ips[0]}
              {ips.length > 1 ? ` +${ips.length - 1}` : ''}
            </span>
          );
        },
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => {
          const k = row.original;
          const expired = Boolean(k.expiresAt && new Date(k.expiresAt).getTime() <= Date.now());
          if (expired) return <StatusText label="已过期" tone="muted" />;
          return (
            <StatusText
              label={k.status === 1 ? '生效中' : '已停用'}
              tone={k.status === 1 ? 'success' : 'danger'}
            />
          );
        },
      },
      {
        accessorKey: 'usageCount',
        header: '调用统计',
        cell: ({ row }) => {
          const k = row.original;
          return (
            <div className="min-w-[120px] font-mono text-xs tabular-nums">
              <div className="text-foreground">{k.usageCount} 次</div>
              <div className="text-[11px] text-muted-foreground">
                {k.lastUsedAt ? formatDateTime(k.lastUsedAt) : '尚未调用'}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'expiresAt',
        header: '有效期',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {row.original.expiresAt ? formatDateTime(row.original.expiresAt) : '永久有效'}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        enableSorting: false,
        cell: ({ row }) => {
          const k = row.original;
          return (
            <div className="flex items-center gap-1 whitespace-nowrap">
              <AuthButton
                permission="system:api_key:update"
                variant="outline"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={toggleStatusMutation.isPending}
                onClick={() =>
                  toggleStatusMutation.mutate({ id: k.id, status: k.status === 1 ? 0 : 1 })
                }
              >
                {k.status === 1 ? '停用' : '启用'}
              </AuthButton>
              <AuthButton
                permission="system:api_key:update"
                variant="ghost"
                size="icon-sm"
                aria-label="轮换密钥"
                onClick={() => setRotateTarget(k)}
              >
                <RotateCw className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:api_key:update"
                variant="ghost"
                size="icon-sm"
                aria-label="编辑密钥"
                onClick={() => openEdit(k)}
              >
                <Pencil className="h-3.5 w-3.5" />
              </AuthButton>
              <AuthButton
                permission="system:api_key:delete"
                variant="ghost"
                size="icon-sm"
                className="text-destructive hover:text-destructive"
                aria-label="删除密钥"
                onClick={() => setDeleteTarget(k)}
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
  const rows = listQuery.data?.data ?? [];
  const total = listQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">API 密钥</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            管理用于开放接口与外部系统集成的访问密钥（请求头 <span className="font-mono">X-API-Key</span>），数据库仅保存 SHA-256 摘要，遵循最小权限原则
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={listQuery.isFetching || statsQuery.isFetching}
            onClick={() => void refreshAll()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${listQuery.isFetching ? 'animate-spin' : ''}`} />
            刷新
          </Button>
          <AuthButton permission="system:api_key:create" size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            新建密钥
          </AuthButton>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="密钥总数"
          value={stats?.totalKeys ?? 0}
          hint="全部受管开放接口密钥"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="生效中"
          value={stats?.activeKeys ?? 0}
          hint="可用于 X-API-Key 鉴权"
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="已停用"
          value={stats?.revokedKeys ?? 0}
          hint={`已过期密钥：${stats?.expiredKeys ?? 0} 个`}
          loading={statsQuery.isLoading}
        />
        <StatCard
          label="累计调用次数"
          value={stats?.totalUsage ?? 0}
          hint="按每次 API 密钥鉴权实时统计"
          loading={statsQuery.isLoading}
        />
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={listQuery.isLoading}
        emptyTitle="暂无 API 密钥"
        emptyDescription="点击右上角新建密钥用于外部系统集成"
        toolbar={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFilters({ ...draft, keyword: draft.keyword.trim() });
              setPage(1);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative w-60">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={draft.keyword}
                onChange={(e) => setDraft((p) => ({ ...p, keyword: e.target.value }))}
                placeholder="搜索名称 / 前缀 / 权限标识"
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select
              aria-label="密钥状态"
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
              <option value="1">生效中</option>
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
                setDraft(empty);
                setFilters(empty);
                setPage(1);
              }}
            >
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

      {/* Create / Edit Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setDialogOpen(false);
        }}
        title={editingKey ? '编辑 API 密钥' : '新建 API 密钥'}
        description="密钥不会继承超管绕过权限，实际生效权限为所选范围与所属账号权限的交集。"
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
              disabled={saveMutation.isPending || !form.name.trim() || form.scopes.length === 0}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? '保存中...' : editingKey ? '保存修改' : '生成密钥'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ak-name">密钥名称 *</Label>
              <Input
                id="ak-name"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="例如：SIEM 日志采集器"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ak-expires">过期时间（留空永久有效）</Label>
              <Input
                id="ak-expires"
                type="datetime-local"
                value={form.expiresAt}
                onChange={(e) => setForm((p) => ({ ...p, expiresAt: e.target.value }))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>授权权限范围（已选 {form.scopes.length} 项）*</Label>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={selectReadOnlyScopes}
                  className="text-primary hover:underline"
                >
                  仅选只读
                </button>
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, scopes: [] }))}
                  className="text-muted-foreground hover:text-foreground"
                >
                  清空
                </button>
              </div>
            </div>
            <Input
              value={scopeQuery}
              onChange={(e) => setScopeQuery(e.target.value)}
              placeholder="筛选权限标识或名称..."
              className="h-8 text-xs"
            />
            <div className="max-h-48 overflow-y-auto rounded-md border border-border p-2 grid gap-1.5 sm:grid-cols-2">
              {filteredScopes.map((s) => {
                const checked = form.scopes.includes(s.key);
                return (
                  <label
                    key={s.key}
                    className={`flex cursor-pointer items-start gap-2 rounded-sm px-2 py-1.5 text-xs transition-colors ${
                      checked ? 'bg-primary/10 text-foreground' : 'hover:bg-muted/60 text-muted-foreground'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScope(s.key)}
                      className="mt-0.5 rounded border-input accent-primary"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium text-foreground truncate">{s.label}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground truncate">
                        {s.key}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ak-ips">允许来源 IP / CIDR（可选，每行一个）</Label>
            <Textarea
              id="ak-ips"
              rows={2}
              value={form.allowedIpsText}
              onChange={(e) => setForm((p) => ({ ...p, allowedIpsText: e.target.value }))}
              placeholder={'留空表示不限制来源 IP\n示例：10.24.0.0/16'}
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="ak-remark">备注说明</Label>
            <Textarea
              id="ak-remark"
              rows={2}
              value={form.remark}
              onChange={(e) => setForm((p) => ({ ...p, remark: e.target.value }))}
              placeholder="记录对接系统名称、负责人或变更单号"
            />
          </div>
        </div>
      </Dialog>

      {/* One-time Plaintext Reveal Dialog */}
      <Dialog
        open={revealSecret !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevealSecret(null);
            setCopied(false);
          }
        }}
        title="请立即保存您的 API 密钥"
        description="出于安全考量，明文密钥仅在此处展示一次，关闭弹窗后系统将无法再次找回。"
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
              <Label>密钥名称</Label>
              <div className="text-sm font-medium text-foreground">{revealSecret.apiKey.name}</div>
            </div>
            <div className="space-y-1.5">
              <Label>明文密钥（仅显示一次）</Label>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={revealSecret.plainKey}
                  className="font-mono text-xs bg-muted/50"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" size="sm" onClick={() => void handleCopyPlainKey()}>
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '已复制' : '复制'}
                </Button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>调用示例</Label>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-[11px] text-muted-foreground">
                {`curl -H "X-API-Key: ${revealSecret.plainKey}" \\\n  ${window.location.origin}/api/v1/dashboard/summary`}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={rotateTarget !== null}
        onOpenChange={(open) => {
          if (!open && !rotateMutation.isPending) setRotateTarget(null);
        }}
        destructive
        loading={rotateMutation.isPending}
        title="轮换 API 密钥"
        confirmLabel="确认轮换"
        description={`确定要轮换「${rotateTarget?.name ?? ''}」的密钥吗？轮换后旧密钥将立即失效，调用方需更新为新密钥。`}
        onConfirm={() => {
          if (rotateTarget) rotateMutation.mutate(rotateTarget.id);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null);
        }}
        destructive
        loading={deleteMutation.isPending}
        title="删除 API 密钥"
        confirmLabel="确认删除"
        description={`确定要永久删除 API 密钥「${deleteTarget?.name ?? ''}」吗？使用该密钥的集成请求将立即返回 401。`}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

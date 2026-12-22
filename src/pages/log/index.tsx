import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, Eye } from 'lucide-react';
import { toast } from 'sonner';
import { AuthButton } from '@/src/components/business/auth-button';
import { DataTable } from '@/src/components/business/data-table';
import { SearchBar } from '@/src/components/business/search-bar';
import { HttpMethodText, HttpStatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Dialog } from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { Label } from '@/src/components/ui/label';
import { Select } from '@/src/components/ui/select';
import { apiRequest, http } from '@/src/lib/request';
import { downloadBlob, formatDateTime, formatPrettyParams } from '@/src/lib/utils';
import { useAuth } from '@/src/stores/auth-store';
import type { OperationLogDTO } from '@/src/types';

export function LogPage() {
  const { dataScope } = useAuth();
  const [draft, setDraft] = useState({
    username: '',
    path: '',
    method: '',
    statusCode: '',
    startDate: '',
    endDate: '',
  });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [detailLog, setDetailLog] = useState<OperationLogDTO | null>(null);
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await http.get<Blob>('/logs/export', {
        params: {
          username: filters.username || undefined,
          path: filters.path || undefined,
          method: filters.method || undefined,
          statusCode: filters.statusCode || undefined,
          startDate: filters.startDate || undefined,
          endDate: filters.endDate || undefined,
        },
        responseType: 'blob',
      });
      downloadBlob(res.data, `operation-logs_${new Date().toISOString().slice(0, 10)}.csv`);
      toast.success('操作日志 CSV 已导出');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  };

  const logsQuery = useQuery({
    queryKey: ['operation-logs', filters, page, pageSize],
    queryFn: () =>
      apiRequest<OperationLogDTO[]>('get', '/logs', {
        params: {
          page,
          pageSize,
          username: filters.username || undefined,
          path: filters.path || undefined,
          method: filters.method || undefined,
          statusCode: filters.statusCode || undefined,
          startDate: filters.startDate || undefined,
          endDate: filters.endDate || undefined,
        },
      }),
  });

  const columns = useMemo<ColumnDef<OperationLogDTO>[]>(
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
        header: '操作人',
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <div className="text-xs font-medium text-foreground">{row.original.nickname}</div>
            <div className="font-mono text-[11px] text-muted-foreground">
              {row.original.username}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'action',
        header: '动作',
        cell: ({ row }) => (
          <span className="text-xs text-foreground whitespace-nowrap">{row.original.action}</span>
        ),
      },
      {
        accessorKey: 'method',
        header: '方法',
        cell: ({ row }) => <HttpMethodText method={row.original.method} />,
      },
      {
        accessorKey: 'path',
        header: '请求路径',
        cell: ({ row }) => (
          <span className="block max-w-[230px] truncate font-mono text-xs text-muted-foreground">
            {row.original.path}
          </span>
        ),
      },
      {
        accessorKey: 'statusCode',
        header: '状态码',
        cell: ({ row }) => <HttpStatusText statusCode={row.original.statusCode} />,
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
        accessorKey: 'ip',
        header: 'IP',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {row.original.ip}
          </span>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: '操作时间',
        cell: ({ row }) => (
          <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: 'detail',
        header: '详情',
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon-sm"
            title="查看请求参数与详情"
            onClick={() => setDetailLog(row.original)}
          >
            <Eye className="h-3.5 w-3.5" />
          </Button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">操作日志</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            只读审计日志 · 敏感字段已脱敏为 ***
            {dataScope ? ` · 当前数据范围：${dataScope.summaryLabel}` : ''}
          </p>
        </div>

        <AuthButton
          permission="system:log:export"
          variant="outline"
          size="sm"
          disabled={exporting}
          onClick={() => void handleExport()}
        >
          <Download className="h-3.5 w-3.5" />
          {exporting ? '导出中...' : '导出 CSV'}
        </AuthButton>
      </div>

      <SearchBar
        onSearch={() => {
          setPage(1);
          setFilters(draft);
        }}
        onReset={() => {
          const empty = {
            username: '',
            path: '',
            method: '',
            statusCode: '',
            startDate: '',
            endDate: '',
          };
          setDraft(empty);
          setFilters(empty);
          setPage(1);
        }}
      >
        <div className="w-36 space-y-1">
          <Label htmlFor="log-user" className="text-xs text-muted-foreground">
            操作人
          </Label>
          <Input
            id="log-user"
            className="h-8 text-xs"
            placeholder="账号或昵称"
            value={draft.username}
            onChange={(e) => setDraft((p) => ({ ...p, username: e.target.value }))}
          />
        </div>
        <div className="w-44 space-y-1">
          <Label htmlFor="log-path" className="text-xs text-muted-foreground">
            路径 / 动作
          </Label>
          <Input
            id="log-path"
            className="h-8 text-xs"
            placeholder="/api/v1/users"
            value={draft.path}
            onChange={(e) => setDraft((p) => ({ ...p, path: e.target.value }))}
          />
        </div>
        <div className="w-28 space-y-1">
          <Label htmlFor="log-method" className="text-xs text-muted-foreground">
            方法
          </Label>
          <Select
            id="log-method"
            className="h-8 text-xs"
            value={draft.method}
            onChange={(e) => setDraft((p) => ({ ...p, method: e.target.value }))}
          >
            <option value="">全部</option>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="PATCH">PATCH</option>
            <option value="DELETE">DELETE</option>
          </Select>
        </div>
        <div className="w-28 space-y-1">
          <Label htmlFor="log-status" className="text-xs text-muted-foreground">
            状态码
          </Label>
          <Input
            id="log-status"
            className="h-8 text-xs font-mono"
            placeholder="200 / 403"
            value={draft.statusCode}
            onChange={(e) => setDraft((p) => ({ ...p, statusCode: e.target.value }))}
          />
        </div>
        <div className="w-36 space-y-1">
          <Label htmlFor="log-start" className="text-xs text-muted-foreground">
            开始日期
          </Label>
          <Input
            id="log-start"
            type="date"
            className="h-8 text-xs"
            value={draft.startDate}
            onChange={(e) => setDraft((p) => ({ ...p, startDate: e.target.value }))}
          />
        </div>
        <div className="w-36 space-y-1">
          <Label htmlFor="log-end" className="text-xs text-muted-foreground">
            结束日期
          </Label>
          <Input
            id="log-end"
            type="date"
            className="h-8 text-xs"
            value={draft.endDate}
            onChange={(e) => setDraft((p) => ({ ...p, endDate: e.target.value }))}
          />
        </div>
      </SearchBar>

      <DataTable
        columns={columns}
        data={logsQuery.data?.data ?? []}
        loading={logsQuery.isLoading}
        emptyTitle="没有匹配的日志记录"
        pagination={{
          page,
          pageSize,
          total: logsQuery.data?.total ?? 0,
          onPageChange: setPage,
          onPageSizeChange: setPageSize,
        }}
      />

      <Dialog
        open={Boolean(detailLog)}
        onOpenChange={(open) => !open && setDetailLog(null)}
        title={`日志详情 #${detailLog?.id ?? ''}`}
        maxWidthClass="max-w-xl"
        footer={
          <Button variant="outline" onClick={() => setDetailLog(null)}>
            关闭
          </Button>
        }
      >
        {detailLog ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 border-b border-border pb-4">
              <div>
                <div className="text-muted-foreground">操作人</div>
                <div className="mt-0.5 font-medium text-foreground">
                  {detailLog.nickname} ({detailLog.username})
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">操作时间</div>
                <div className="mt-0.5 font-mono text-foreground tabular-nums">
                  {formatDateTime(detailLog.createdAt)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">请求</div>
                <div className="mt-0.5 flex items-center gap-2 font-mono">
                  <HttpMethodText method={detailLog.method} />
                  <span className="truncate text-foreground">{detailLog.path}</span>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">响应与耗时</div>
                <div className="mt-0.5 flex items-center gap-2 font-mono">
                  <HttpStatusText statusCode={detailLog.statusCode} />
                  <span className="text-muted-foreground">· {detailLog.durationMs} ms</span>
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">来源 IP</div>
                <div className="mt-0.5 font-mono text-foreground">{detailLog.ip}</div>
              </div>
              <div>
                <div className="text-muted-foreground">动作描述</div>
                <div className="mt-0.5 text-foreground">{detailLog.action}</div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-muted-foreground">请求参数（已脱敏）</div>
              <pre className="max-h-52 overflow-auto rounded-md border border-border bg-muted/50 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {formatPrettyParams(detailLog.params)}
              </pre>
            </div>

            <div>
              <div className="mb-1 text-muted-foreground">User-Agent</div>
              <div className="break-all font-mono text-[11px] text-foreground">
                {detailLog.userAgent || '-'}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}

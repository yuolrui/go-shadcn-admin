import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { configFormSchema } from '@/src/lib/schemas';
import { cn, formatDateTime } from '@/src/lib/utils';
import type { ConfigDTO, ConfigGroup } from '@/src/types';

type ConfigFormValues = z.infer<typeof configFormSchema>;

const GROUP_TABS: Array<{ key: '' | ConfigGroup; label: string }> = [
  { key: '', label: '全部配置' },
  { key: 'site', label: '站点设置' },
  { key: 'security', label: '安全策略' },
  { key: 'system', label: '系统参数' },
];

const GROUP_LABELS: Record<ConfigGroup, { label: string; tone: 'info' | 'warning' | 'muted' }> = {
  site: { label: '站点设置', tone: 'info' },
  security: { label: '安全策略', tone: 'warning' },
  system: { label: '系统参数', tone: 'muted' },
};

export function ConfigPage() {
  const queryClient = useQueryClient();
  const [groupFilter, setGroupFilter] = useState<'' | ConfigGroup>('');
  const [keyword, setKeyword] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ConfigDTO | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConfigDTO | null>(null);

  const form = useForm<ConfigFormValues>({
    resolver: zodResolver(configFormSchema),
    defaultValues: {
      configKey: '',
      configName: '',
      configValue: '',
      group: 'system',
      valueType: 'string',
      remark: '',
    },
  });

  const configsQuery = useQuery({
    queryKey: ['system-configs', groupFilter, keyword],
    queryFn: async () => {
      const res = await apiRequest<ConfigDTO[]>('get', '/configs', {
        params: {
          group: groupFilter || undefined,
          keyword: keyword.trim() || undefined,
        },
      });
      return res.data;
    },
  });

  const saveMutation = useMutation({
    mutationFn: (values: ConfigFormValues) => {
      if (editing) {
        return apiRequest<ConfigDTO>('put', `/configs/${editing.id}`, { data: values });
      }
      return apiRequest<ConfigDTO>('post', '/configs', { data: values });
    },
    onSuccess: async () => {
      toast.success(editing ? '配置已更新并生效' : '自定义配置已新增');
      setDialogOpen(false);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ['system-configs'] });
      await queryClient.invalidateQueries({ queryKey: ['public-site-config'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiRequest('delete', `/configs/${id}`),
    onSuccess: () => {
      toast.success('配置已删除');
      setDeleteTarget(null);
      void queryClient.invalidateQueries({ queryKey: ['system-configs'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreate = () => {
    setEditing(null);
    form.reset({
      configKey: '',
      configName: '',
      configValue: '',
      group: groupFilter || 'system',
      valueType: 'string',
      remark: '',
    });
    setDialogOpen(true);
  };

  const openEdit = (cfg: ConfigDTO) => {
    setEditing(cfg);
    form.reset({
      configKey: cfg.configKey,
      configName: cfg.configName,
      configValue: cfg.configValue,
      group: cfg.group,
      valueType: cfg.valueType,
      remark: cfg.remark,
    });
    setDialogOpen(true);
  };

  const watchValueType = form.watch('valueType');
  const watchKey = form.watch('configKey');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">系统配置</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            动态调整站点品牌信息、登录失败锁定阈值、密码强度及日志保留策略，保存后即时生效
          </p>
        </div>

        <AuthButton permission="system:config:create" size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          新增配置
        </AuthButton>
      </div>

      {/* Segmented group filter + search */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
        <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
          {GROUP_TABS.map((tab) => {
            const active = groupFilter === tab.key;
            return (
              <button
                key={tab.key || 'all'}
                type="button"
                onClick={() => setGroupFilter(tab.key)}
                className={cn(
                  'rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                  active
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <Input
          className="h-8 w-full sm:w-64 text-xs"
          placeholder="搜索配置键名、名称或说明"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <div className="rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>配置名称 / 键名</TableHead>
              <TableHead>当前值</TableHead>
              <TableHead>分组</TableHead>
              <TableHead>类型</TableHead>
              <TableHead>说明</TableHead>
              <TableHead>更新时间</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {configsQuery.isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  {Array.from({ length: 7 }).map((__, j) => (
                    <TableCell key={j}>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : !configsQuery.data?.length ? (
              <TableRow>
                <TableCell colSpan={7} className="h-32 text-center text-xs text-muted-foreground">
                  没有匹配的配置项
                </TableCell>
              </TableRow>
            ) : (
              configsQuery.data.map((cfg) => {
                const groupMeta = GROUP_LABELS[cfg.group];
                return (
                  <TableRow key={cfg.id}>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-foreground whitespace-nowrap">
                          {cfg.configName}
                        </span>
                        {cfg.isSystem ? (
                          <span title="系统内置参数，不可删除">
                            <Lock className="h-3 w-3 text-muted-foreground" />
                          </span>
                        ) : null}
                      </div>
                      <div className="font-mono text-xs text-muted-foreground">{cfg.configKey}</div>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs font-medium text-foreground">
                        {cfg.configValue || '-'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusText label={groupMeta.label} tone={groupMeta.tone} />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {cfg.valueType}
                    </TableCell>
                    <TableCell className="max-w-[260px] text-xs text-muted-foreground">
                      {cfg.remark || '-'}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {formatDateTime(cfg.updatedAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <AuthButton
                          permission="system:config:update"
                          variant="ghost"
                          size="icon-sm"
                          title="编辑配置"
                          onClick={() => openEdit(cfg)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </AuthButton>
                        <AuthButton
                          permission="system:config:delete"
                          variant="ghost"
                          size="icon-sm"
                          title={cfg.isSystem ? '内置参数不可删除' : '删除配置'}
                          disabled={cfg.isSystem}
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(cfg)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </AuthButton>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={editing ? `修改配置 · ${editing.configName}` : '新增自定义配置'}
        description={
          editing?.isSystem
            ? '系统内置参数仅允许修改名称、配置值与说明，安全策略类参数保存后立即对新请求生效。'
            : '自定义参数可供二期业务模块通过 /api/v1/configs 统一读取。'
        }
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button
              disabled={saveMutation.isPending}
              onClick={form.handleSubmit((values) => saveMutation.mutate(values))}
            >
              {saveMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      >
        <form className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cf-key">配置键名 *</Label>
            <Input
              id="cf-key"
              placeholder="如 biz.export.maxRows"
              disabled={Boolean(editing?.isSystem)}
              {...form.register('configKey')}
            />
            {form.formState.errors.configKey ? (
              <p className="text-xs text-destructive">{form.formState.errors.configKey.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cf-name">配置名称 *</Label>
            <Input id="cf-name" placeholder="如 导出最大行数" {...form.register('configName')} />
            {form.formState.errors.configName ? (
              <p className="text-xs text-destructive">{form.formState.errors.configName.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cf-group">所属分组</Label>
            <Select id="cf-group" disabled={Boolean(editing?.isSystem)} {...form.register('group')}>
              <option value="site">站点设置</option>
              <option value="security">安全策略</option>
              <option value="system">系统参数</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cf-type">值类型</Label>
            <Select
              id="cf-type"
              disabled={Boolean(editing?.isSystem)}
              {...form.register('valueType')}
            >
              <option value="string">string（文本）</option>
              <option value="number">number（数值）</option>
              <option value="boolean">boolean（布尔）</option>
              <option value="select">select（选项）</option>
            </Select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cf-val">配置值 *</Label>
            {watchKey === 'sys.ui.defaultRange' ? (
              <Select id="cf-val" {...form.register('configValue')}>
                <option value="7d">7d（近 7 天）</option>
                <option value="30d">30d（近 30 天）</option>
              </Select>
            ) : watchValueType === 'boolean' ? (
              <Select id="cf-val" {...form.register('configValue')}>
                <option value="true">true（开启）</option>
                <option value="false">false（关闭）</option>
              </Select>
            ) : (
              <Input
                id="cf-val"
                type={watchValueType === 'number' ? 'number' : 'text'}
                placeholder="请输入配置值"
                {...form.register('configValue')}
              />
            )}
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="cf-remark">说明</Label>
            <Textarea id="cf-remark" placeholder="参数作用与取值说明" {...form.register('remark')} />
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="确认删除配置"
        description={`确定删除自定义配置「${deleteTarget?.configName ?? ''}」（${deleteTarget?.configKey ?? ''}）吗？`}
        confirmLabel="删除"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}

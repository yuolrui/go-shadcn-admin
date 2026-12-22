import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatCard } from '@/src/components/business/stat-card';
import { HttpMethodText, HttpStatusText } from '@/src/components/business/status-text';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Skeleton } from '@/src/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/src/components/ui/table';
import { useSiteConfig } from '@/src/hooks/use-site-config';
import { useTheme } from '@/src/hooks/use-theme';
import { apiRequest } from '@/src/lib/request';
import { cn, formatShortTime } from '@/src/lib/utils';
import type { DashboardSummaryDTO } from '@/src/types';

export function DashboardPage() {
  const { config: siteConfig } = useSiteConfig();
  const [range, setRange] = useState<'7d' | '30d'>(siteConfig.defaultRange);
  const { primaryColor, chartPalette } = useTheme();

  useEffect(() => {
    setRange(siteConfig.defaultRange);
  }, [siteConfig.defaultRange]);

  const { data, isLoading, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['dashboard-summary', range],
    queryFn: async () => {
      const res = await apiRequest<DashboardSummaryDTO>('get', '/dashboard/summary', {
        params: { range },
      });
      return res.data;
    },
    refetchInterval: 60_000,
  });

  const lastUpdatedText = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })
    : '-';

  return (
    <div className="space-y-6">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">数据大盘</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            系统运行概览 · 自动每 60 秒刷新 · 上次更新 {lastUpdatedText}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-border bg-muted/60 p-0.5">
            {(['7d', '30d'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  'rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer',
                  range === r
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {r === '7d' ? '近 7 天' : '近 30 天'}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')} />
            刷新
          </Button>
        </div>
      </div>

      {/* 4 KPI Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="用户总数"
          value={data?.stats.totalUsers ?? 0}
          hint="系统内未删除账号总数"
          loading={isLoading}
        />
        <StatCard
          label="启用用户数"
          value={data?.stats.enabledUsers ?? 0}
          hint={
            data?.stats.totalUsers
              ? `启用占比 ${Math.round((data.stats.enabledUsers / data.stats.totalUsers) * 100)}%`
              : '可正常登录后台'
          }
          loading={isLoading}
        />
        <StatCard
          label="角色总数"
          value={data?.stats.totalRoles ?? 0}
          hint="RBAC 权限分组数量"
          loading={isLoading}
        />
        <StatCard
          label="今日操作次数"
          value={data?.stats.todayOperations ?? 0}
          hint="当日写操作与导出审计记录"
          loading={isLoading}
        />
      </div>

      {/* Charts row */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>每日操作趋势</CardTitle>
              <CardDescription className="mt-1">
                {range === '7d' ? '最近 7 天' : '最近 30 天'}后台审计操作数量变化
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[260px] w-full" />
            ) : !data?.trend?.length ? (
              <div className="flex h-[260px] items-center justify-center text-xs text-muted-foreground">
                暂无趋势数据
              </div>
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={data.trend}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="trendAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={primaryColor} stopOpacity={0.28} />
                        <stop offset="95%" stopColor={primaryColor} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      tickLine={false}
                      axisLine={{ stroke: 'var(--border)' }}
                      minTickGap={16}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--popover)',
                        border: '1px solid var(--border)',
                        borderRadius: '6px',
                        fontSize: '12px',
                        color: 'var(--popover-foreground)',
                      }}
                      formatter={(val: unknown) => [`${String(val)} 次`, '操作量']}
                      labelFormatter={(label) => `日期：${String(label)}`}
                    />
                    <Area
                      type="monotone"
                      dataKey="count"
                      stroke={primaryColor}
                      strokeWidth={2.2}
                      fill="url(#trendAreaFill)"
                      dot={{ r: 2.5, fill: primaryColor, strokeWidth: 0 }}
                      activeDot={{ r: 5, fill: primaryColor }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>角色用户占比</CardTitle>
            <CardDescription className="mt-1">按当前已分配角色统计账号分布</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-[260px] w-full" />
            ) : !data?.roleDistribution?.length ? (
              <div className="flex h-[260px] items-center justify-center text-xs text-muted-foreground">
                暂无分布数据
              </div>
            ) : (
              <div className="flex flex-col">
                <div className="h-[175px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.roleDistribution}
                        dataKey="count"
                        nameKey="roleName"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={74}
                        paddingAngle={2}
                        stroke="var(--card)"
                        strokeWidth={2}
                      >
                        {data.roleDistribution.map((entry, idx) => (
                          <Cell
                            key={entry.roleId}
                            fill={chartPalette[idx % chartPalette.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--popover)',
                          border: '1px solid var(--border)',
                          borderRadius: '6px',
                          fontSize: '12px',
                          color: 'var(--popover-foreground)',
                        }}
                        formatter={(val: unknown) => [`${String(val)} 人`, '关联账号']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-2 space-y-2 border-t border-border pt-3">
                  {data.roleDistribution.map((item, idx) => (
                    <div
                      key={item.roleId}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                          style={{ backgroundColor: chartPalette[idx % chartPalette.length] }}
                        />
                        <span className="truncate text-foreground">{item.roleName}</span>
                      </div>
                      <span className="font-mono text-muted-foreground tabular-nums">
                        {item.count} 人
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent 10 operation logs */}
      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>最近操作日志</CardTitle>
          <CardDescription className="mt-1">展示最新 10 条系统审计记录</CardDescription>
        </CardHeader>
        <div className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>操作人</TableHead>
                <TableHead>动作</TableHead>
                <TableHead>方法</TableHead>
                <TableHead>请求路径</TableHead>
                <TableHead>状态码</TableHead>
                <TableHead>来源 IP</TableHead>
                <TableHead className="text-right">时间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    {Array.from({ length: 7 }).map((__, j) => (
                      <TableCell key={j}>
                        <Skeleton className="h-4 w-20" />
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : !data?.recentLogs?.length ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-28 text-center text-xs text-muted-foreground">
                    暂无操作日志记录
                  </TableCell>
                </TableRow>
              ) : (
                data.recentLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-medium text-foreground">{log.nickname}</span>
                      <span className="ml-1.5 font-mono text-xs text-muted-foreground">
                        {log.username}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-foreground">
                      {log.action}
                    </TableCell>
                    <TableCell>
                      <HttpMethodText method={log.method} />
                    </TableCell>
                    <TableCell className="max-w-[260px] truncate font-mono text-xs text-muted-foreground">
                      {log.path}
                    </TableCell>
                    <TableCell>
                      <HttpStatusText statusCode={log.statusCode} />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                      {log.ip}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {formatShortTime(log.createdAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}

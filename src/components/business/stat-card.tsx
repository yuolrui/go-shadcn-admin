import { Card } from '@/src/components/ui/card';
import { Skeleton } from '@/src/components/ui/skeleton';

export interface StatCardProps {
  label: string;
  value: number | string;
  hint?: string;
  loading?: boolean;
}

export function StatCard({ label, value, hint, loading }: StatCardProps) {
  return (
    <Card className="p-5">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      {loading ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-3 w-32" />
        </div>
      ) : (
        <>
          <div className="mt-2.5 text-3xl font-semibold tracking-tight text-foreground tabular-nums font-mono">
            {value}
          </div>
          {hint ? <div className="mt-1.5 text-xs text-muted-foreground">{hint}</div> : null}
        </>
      )}
    </Card>
  );
}

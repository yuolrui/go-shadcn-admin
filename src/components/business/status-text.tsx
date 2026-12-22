import { cn } from '@/src/lib/utils';

type Tone = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

const toneClasses: Record<Tone, string> = {
  default: 'text-foreground',
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-rose-700 dark:text-rose-400',
  info: 'text-sky-700 dark:text-sky-400',
  muted: 'text-muted-foreground',
};

export function StatusText({
  label,
  tone = 'default',
  className,
}: {
  label: string;
  tone?: Tone | string;
  className?: string;
}) {
  const safeTone = (tone in toneClasses ? tone : 'default') as Tone;
  return (
    <span className={cn('text-xs font-medium whitespace-nowrap', toneClasses[safeTone], className)}>
      {label}
    </span>
  );
}

export function HttpMethodText({ method }: { method: string }) {
  const m = method.toUpperCase();
  const tone: Tone =
    m === 'GET'
      ? 'info'
      : m === 'POST'
        ? 'success'
        : m === 'PUT' || m === 'PATCH'
          ? 'warning'
          : m === 'DELETE'
            ? 'danger'
            : 'muted';
  return <StatusText label={m} tone={tone} className="font-mono" />;
}

export function HttpStatusText({ statusCode }: { statusCode: number }) {
  const tone: Tone =
    statusCode >= 200 && statusCode < 300
      ? 'success'
      : statusCode >= 400 && statusCode < 500
        ? 'warning'
        : statusCode >= 500
          ? 'danger'
          : 'muted';
  return <StatusText label={String(statusCode)} tone={tone} className="font-mono tabular-nums" />;
}

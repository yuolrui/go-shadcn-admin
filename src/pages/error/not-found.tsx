import { useNavigate } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button } from '@/src/components/ui/button';

export function NotFoundPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <Compass className="h-6 w-6" />
      </div>
      <div className="mt-5 font-mono text-sm text-muted-foreground">HTTP 404</div>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
        页面不存在
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        您访问的路由地址不存在或已被移除，请检查地址或返回数据大盘。
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Button variant="outline" onClick={() => navigate(-1)}>
          返回上一页
        </Button>
        <Button onClick={() => navigate('/dashboard')}>回到数据大盘</Button>
      </div>
    </div>
  );
}

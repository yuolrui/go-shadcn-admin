import { useNavigate } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/src/components/ui/button';

export function ForbiddenPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <div className="mt-5 font-mono text-sm text-muted-foreground">HTTP 403</div>
      <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground">
        无访问权限
      </h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        当前账号的角色未获授访问该页面的权限标识。如需开通权限，请联系超级管理员在「角色管理」中分配。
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

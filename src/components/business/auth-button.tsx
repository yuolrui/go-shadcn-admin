import { Button, type ButtonProps } from '@/src/components/ui/button';
import { usePermission } from '@/src/hooks/use-permission';

export interface AuthButtonProps extends ButtonProps {
  permission: string;
}

export function AuthButton({ permission, ...props }: AuthButtonProps) {
  const { hasPermission } = usePermission();
  if (!hasPermission(permission)) {
    return null;
  }
  return <Button {...props} />;
}

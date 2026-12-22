import { useAuth } from '@/src/stores/auth-store';

export function usePermission() {
  const { permissions, isSuperAdmin } = useAuth();

  const hasPermission = (permissionKey?: string): boolean => {
    if (!permissionKey) return true;
    if (isSuperAdmin) return true;
    return permissions.includes(permissionKey);
  };

  const hasAnyPermission = (keys: string[]): boolean => {
    if (isSuperAdmin) return true;
    return keys.some((k) => permissions.includes(k));
  };

  return { hasPermission, hasAnyPermission, isSuperAdmin, permissions };
}

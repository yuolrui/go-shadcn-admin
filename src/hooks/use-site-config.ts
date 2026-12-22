import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/src/lib/request';
import type { PublicSiteConfigDTO } from '@/src/types';

const FALLBACK_CONFIG: PublicSiteConfigDTO = {
  siteName: 'go-shadcn-admin',
  siteSubtitle: '企业通用后台管理平台',
  defaultRange: '7d',
  passwordMinLength: 6,
};

export function useSiteConfig() {
  const query = useQuery({
    queryKey: ['public-site-config'],
    queryFn: async () => {
      const res = await apiRequest<PublicSiteConfigDTO>('get', '/public/site-config');
      return res.data;
    },
    staleTime: 60_000,
  });

  const config = query.data ?? FALLBACK_CONFIG;

  useEffect(() => {
    if (config.siteName) {
      document.title = `${config.siteName} · ${config.siteSubtitle}`;
    }
  }, [config.siteName, config.siteSubtitle]);

  return { config, isLoading: query.isLoading, refetch: query.refetch };
}

import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/src/lib/request';
import type { DictItemDTO } from '@/src/types';

export function useDict(code: string) {
  const query = useQuery({
    queryKey: ['dict', code],
    queryFn: async () => {
      const res = await apiRequest<Record<string, DictItemDTO[]>>('get', '/dicts/batch', {
        params: { codes: code },
      });
      return res.data[code] ?? [];
    },
    staleTime: 5 * 60 * 1000,
  });

  const items = query.data ?? [];
  const getLabel = (value: string | number | undefined | null): string => {
    if (value === undefined || value === null) return '-';
    const found = items.find((i) => i.value === String(value));
    return found?.label ?? String(value);
  };

  return { items, isLoading: query.isLoading, getLabel };
}

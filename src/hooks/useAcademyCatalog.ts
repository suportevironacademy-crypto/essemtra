import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "@/components/vyron/AuthProvider";
import { getCatalogFn } from "@/lib/academy/catalog.functions";

export type AcademyCatalogQuery = {
  courseId?: string;
  slug?: string;
  cursor?: string;
  limit?: number;
  enabled?: boolean;
};
export function useAcademyCatalog(query: AcademyCatalogQuery = {}) {
  const { account } = useAccount();
  const result = useQuery({
    queryKey: [
      "academy-catalog",
      account?.id,
      query.courseId,
      query.slug,
      query.cursor,
      query.limit ?? 20,
    ],
    enabled: !!account && query.enabled !== false,
    retry: false,
    queryFn: async () => {
      const response = await getCatalogFn({
        data: {
          limit: query.limit ?? 20,
          ...(query.courseId ? { courseId: query.courseId } : {}),
          ...(query.slug ? { slug: query.slug } : {}),
          ...(query.cursor ? { cursor: query.cursor } : {}),
        },
      });
      if (!response.ok) throw new Error(response.message);
      return response.data;
    },
  });
  const refresh = useCallback(() => {
    void result.refetch();
  }, [result.refetch]);
  return {
    data: result.data ?? null,
    loading: result.isFetching,
    error: result.error?.message ?? null,
    refresh,
  };
}

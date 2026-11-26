import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";
import { table, type DbResult } from "./essentra.functions";

// ---------------------------------------------------------------------------
// Community feed — brief item 14. Posts, comments, likes, moderation flags.
// RLS: everyone signed-in reads non-hidden content; authors manage their own;
// admins moderate everything.
// ---------------------------------------------------------------------------

export type CommunityPostRow = {
  id: string;
  author_id: string;
  category: string;
  title: string;
  body: string;
  image_urls: string[] | null;
  pinned: boolean;
  is_official: boolean;
  hidden: boolean;
  created_at: string;
  updated_at: string;
};

export type CommunityCommentRow = {
  id: string;
  post_id: string;
  author_id: string;
  parent_comment_id: string | null;
  body: string;
  hidden: boolean;
  created_at: string;
};

export type LikeRow = { post_id: string; user_id: string };

export const CATEGORIES = ["geral", "vitorias", "reflexoes", "duvidas", "oracao"] as const;
export type CommunityCategory = (typeof CATEGORIES)[number];

export type FeedPost = {
  id: string;
  authorId: string;
  authorName: string;
  category: string;
  title: string;
  body: string;
  imageUrls: string[];
  pinned: boolean;
  isOfficial: boolean;
  createdAt: string;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
};

export type FeedComment = {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  parentCommentId: string | null;
  body: string;
  createdAt: string;
};

// ---------------------------------------------------------------------------
// List feed (posts with counts + liked-by-me)
// ---------------------------------------------------------------------------
export const listCommunityPostsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        category: z.string().max(100).optional(),
        limit: z.number().int().min(1).max(50).default(30),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const posts = await table<CommunityPostRow>(
        context.supabase,
        "essentra_community_posts",
      ).list({
        order: { col: "created_at", ascending: false },
        limit: data.limit,
        ...(data.category ? { eq: { category: data.category } } : {}),
      });
      if (posts.error) throw posts.error;

      const visible = (posts.data ?? []).filter((p) => !p.hidden);
      const postIds = visible.map((p) => p.id);

      // Raw in-filter query over tables not fully typed. The final `.then()`
      // resolves the Postgrest builder into its { data, error } result.
      const inQuery = async <T>(
        tableName: string,
        column: string,
        values: string[],
        columns: string,
      ): Promise<T[]> => {
        const client = (context.supabase as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              in: (
                c: string,
                v: string[],
              ) => { then: (on: (r: DbResult<T>) => unknown) => Promise<unknown> };
            };
          };
        }).from(tableName);
        const result = (await client
          .select(columns)
          .in(column, values)
          .then((r: DbResult<T>) => r)) as DbResult<T>;
        if (result.error) throw result.error;
        return (result.data ?? []) as T[];
      };

      // Likes: all rows for these posts (count per post + liked-by-me).
      let likes: LikeRow[] = [];
      if (postIds.length) {
        likes = await inQuery<LikeRow>(
          "essentra_community_likes",
          "post_id",
          postIds,
          "post_id,user_id",
        );
      }

      // Author names (public display names only).
      const authorIds = [...new Set(visible.map((p) => p.author_id))];
      let profiles: { id: string; display_name: string | null }[] = [];
      if (authorIds.length) {
        profiles = await inQuery<{ id: string; display_name: string | null }>(
          "profiles",
          "id",
          authorIds,
          "id,display_name",
        );
      }

      // Comment counts.
      let comments: CommunityCommentRow[] = [];
      if (postIds.length) {
        const rows = await inQuery<CommunityCommentRow>(
          "essentra_community_comments",
          "post_id",
          postIds,
          "*",
        );
        comments = rows.filter((c) => !c.hidden);
      }

      const feed: FeedPost[] = visible.map((p) => ({
        id: p.id,
        authorId: p.author_id,
        authorName:
          profiles.find((row) => row.id === p.author_id)?.display_name ?? "Aluna Essentra",
        category: p.category,
        title: p.title,
        body: p.body,
        imageUrls: p.image_urls ?? [],
        pinned: p.pinned,
        isOfficial: p.is_official,
        createdAt: p.created_at,
        likeCount: likes.filter((l) => l.post_id === p.id).length,
        commentCount: comments.filter((c) => c.post_id === p.id).length,
        likedByMe: likes.some((l) => l.post_id === p.id && l.user_id === context.userId),
      }));

      // Pinned/official first, then newest.
      feed.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.isOfficial !== b.isOfficial) return a.isOfficial ? -1 : 1;
        return b.createdAt.localeCompare(a.createdAt);
      });
      return feed;
    }),
  );

// ---------------------------------------------------------------------------
// Create post
// ---------------------------------------------------------------------------
const createPostInput = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(20000),
    category: z.string().trim().min(1).max(100).default("geral"),
    imageUrls: z.array(z.string().url()).max(10).optional(),
  })
  .strict();
export const createCommunityPostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(createPostInput)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: result, error } = await table<CommunityPostRow>(
        context.supabase,
        "essentra_community_posts",
      ).insert({
        author_id: context.userId,
        title: data.title,
        body: data.body,
        category: data.category,
        image_urls: data.imageUrls ?? null,
      });
      if (error) throw error;
      if (!result) throw new Error("Não foi possível publicar.");
      return { id: result.id };
    }),
  );

// ---------------------------------------------------------------------------
// Delete own post (admin can via RLS too)
// ---------------------------------------------------------------------------
export const deleteCommunityPostFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      // RLS allows author or admin; the delete simply fails otherwise.
      const client = (
        context.supabase as unknown as {
          from: (t: string) => { delete: () => { eq: (c: string, v: string) => Promise<DbResult<unknown>> } };
        }
      ).from("essentra_community_posts");
      const { error } = await client.delete().eq("id", data.id);
      if (error) throw error;
      return { ok: true };
    }),
  );

// ---------------------------------------------------------------------------
// Toggle like
// ---------------------------------------------------------------------------
export const toggleCommunityLikeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ postId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const likeClient = (
        context.supabase as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (c: string, v: string) => {
                eq: (c: string, v: string) => {
                  maybeSingle: () => Promise<DbResult<LikeRow>>;
                };
              };
            };
            delete: () => {
              eq: (c: string, v: string) => {
                eq: (c: string, v: string) => Promise<DbResult<unknown>>;
              };
            };
            insert: (r: Record<string, unknown>) => Promise<DbResult<unknown>>;
          };
        }
      ).from("essentra_community_likes");
      const existing = await likeClient
        .select("post_id,user_id")
        .eq("post_id", data.postId)
        .eq("user_id", context.userId)
        .maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) {
        const { error } = await likeClient
          .delete()
          .eq("post_id", data.postId)
          .eq("user_id", context.userId);
        if (error) throw error;
        return { liked: false };
      }
      const { error } = await likeClient.insert({
        post_id: data.postId,
        user_id: context.userId,
      });
      if (error) throw error;
      return { liked: true };
    }),
  );

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------
export const listCommunityCommentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ postId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const comments = await table<CommunityCommentRow>(
        context.supabase,
        "essentra_community_comments",
      ).list({
        eq: { post_id: data.postId },
        order: { col: "created_at", ascending: true },
        limit: 200,
      });
      if (comments.error) throw comments.error;
      const visible = (comments.data ?? []).filter((c) => !c.hidden);
      const authorIds = [...new Set(visible.map((c) => c.author_id))];
      let profiles: { id: string; display_name: string | null }[] = [];
      if (authorIds.length) {
        const client = (context.supabase as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              in: (
                c: string,
                v: string[],
              ) => {
                then: (
                  on: (r: DbResult<{ id: string; display_name: string | null }>) => unknown,
                ) => Promise<unknown>;
              };
            };
          };
        }).from("profiles");
        const result = (await client
          .select("id,display_name")
          .in("id", authorIds)
          .then((r: DbResult<{ id: string; display_name: string | null }>) => r)) as DbResult<{
          id: string;
          display_name: string | null;
        }>;
        if (result.error) throw result.error;
        profiles = (result.data ?? []) as { id: string; display_name: string | null }[];
      }
      const mapped: FeedComment[] = visible.map((c) => ({
        id: c.id,
        postId: c.post_id,
        authorId: c.author_id,
        authorName:
          profiles.find((row) => row.id === c.author_id)?.display_name ?? "Aluna Essentra",
        parentCommentId: c.parent_comment_id,
        body: c.body,
        createdAt: c.created_at,
      }));
      return mapped;
    }),
  );

export const createCommunityCommentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        postId: z.string().uuid(),
        body: z.string().trim().min(1).max(5000),
        parentCommentId: z.string().uuid().nullable().optional(),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: result, error } = await table<CommunityCommentRow>(
        context.supabase,
        "essentra_community_comments",
      ).insert({
        post_id: data.postId,
        author_id: context.userId,
        body: data.body,
        parent_comment_id: data.parentCommentId ?? null,
      });
      if (error) throw error;
      if (!result) throw new Error("Não foi possível comentar.");
      return { id: result.id };
    }),
  );

// ---------------------------------------------------------------------------
// Report content (brief: denúncia)
// ---------------------------------------------------------------------------
export const reportCommunityContentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        targetType: z.enum(["post", "comment"]),
        targetId: z.string().uuid(),
        reason: z.string().trim().min(1).max(1000),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { error } = await table<{ id: string }>(
        context.supabase,
        "essentra_community_reports",
      ).insert({
        reporter_id: context.userId,
        target_type: data.targetType,
        target_id: data.targetId,
        reason: data.reason,
      });
      if (error) throw error;
      return { ok: true };
    }),
  );
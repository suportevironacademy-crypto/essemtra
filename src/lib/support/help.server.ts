import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assessmentResult } from "@/lib/assessments/repository.server";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { helpArticleDraftSchema, helpArticleSchema } from "./contracts";
import type { HelpArticle, HelpArticleDraft } from "./contracts";
const columns = "id,revision,slug,title,body,tags,status";
export async function getPublishedHelpArticle(
  ctx: AiPolicyContext,
  id: string,
): Promise<HelpArticle> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Artigo inválido.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  const row = assessmentResult(
    await ctx.supabase
      .from("ai_help_articles")
      .select(columns)
      .eq("id", id)
      .eq("status", "published")
      .limit(1),
  )[0];
  if (!row) throw new AiError("CONTENT_NOT_READY", "Este artigo não está mais publicado.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return helpArticleSchema.parse(row);
}
export async function saveHelpArticle(
  ctx: AiPolicyContext,
  input: HelpArticleDraft,
): Promise<HelpArticle> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "A publicação de ajuda exige a sessão administrativa.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = helpArticleDraftSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira título, endereço e texto do artigo.");
  const result = helpArticleSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("ai_save_help_article", {
        p_actor: ctx.actor.userId,
        p_doc: parsed.data,
      }),
    ),
  );
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  return result;
}
export async function searchHelp(ctx: AiPolicyContext, query: string): Promise<HelpArticle[]> {
  const parsed = z.string().trim().max(500).safeParse(query);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Digite uma busca de até 500 caracteres.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  let request = ctx.supabase
    .from("ai_help_articles")
    .select(columns)
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(10);
  if (parsed.data)
    request = request.textSearch("search_document", parsed.data, {
      type: "websearch",
      config: "portuguese",
    });
  const articles = z.array(helpArticleSchema).parse(assessmentResult(await request));
  if (!articles.length) return [];
  const current = assessmentResult(
    await ctx.supabase
      .from("ai_help_articles")
      .select("id,revision")
      .in(
        "id",
        articles.map((article) => article.id),
      )
      .eq("status", "published"),
  );
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return articles.filter((article) =>
    current.some((row) => row.id === article.id && row.revision === article.revision),
  );
}
export async function listHelpArticles(
  ctx: AiPolicyContext,
  query: { cursor?: string; limit: number },
) {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = z
    .object({ cursor: z.string().uuid().optional(), limit: z.number().int().min(1).max(50) })
    .strict()
    .safeParse(query);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro de artigos inválido.");
  let selected = ctx.supabase
    .from("ai_help_articles")
    .select(columns)
    .order("id")
    .limit(parsed.data.limit + 1);
  if (parsed.data.cursor) selected = selected.gt("id", parsed.data.cursor);
  const rows = z.array(helpArticleSchema).parse(assessmentResult(await selected)),
    articles = rows.slice(0, parsed.data.limit);
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  return { articles, nextCursor: rows.length > parsed.data.limit ? articles.at(-1)!.id : null };
}

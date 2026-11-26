import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { mutationInput, visibleCatalog, type NorkutCatalog } from "./norkut-model";

type CatalogTable = "norkut_categories" | "norkut_courses" | "norkut_modules" | "norkut_lessons";
const tables: Record<"category" | "course" | "module" | "lesson", CatalogTable> = {
  category: "norkut_categories",
  course: "norkut_courses",
  module: "norkut_modules",
  lesson: "norkut_lessons",
};

export const getNorkutCatalog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<NorkutCatalog> => {
    const db = context.supabase as unknown as SupabaseClient;
    const [categories, courses, modules, lessons, roles] = await Promise.all([
      db.from("norkut_categories").select("*").order("sort_order"),
      db.from("norkut_courses").select("*").order("sort_order"),
      db.from("norkut_modules").select("*").order("sort_order"),
      db.from("norkut_lessons").select("*").order("sort_order"),
      context.supabase.from("user_roles").select("role").eq("user_id", context.userId),
    ]);
    const error =
      categories.error ?? courses.error ?? modules.error ?? lessons.error ?? roles.error;
    if (error) throw new Error(error.message);
    const catalog = {
      categories: categories.data ?? [],
      courses: courses.data ?? [],
      modules: modules.data ?? [],
      lessons: lessons.data ?? [],
    } as NorkutCatalog;
    return roles.data?.some((r) => r.role === "admin") ? catalog : visibleCatalog(catalog);
  });

export const saveNorkutItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) => mutationInput.parse(raw))
  .handler(async ({ data, context }) => {
    const roles = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (roles.error || !roles.data?.some((r) => r.role === "admin"))
      throw new Error("Acesso restrito a administradores.");
    const db = context.supabase as unknown as SupabaseClient;
    const { error } = await db
      .from(tables[data.kind])
      .upsert(data.value as Record<string, unknown>);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

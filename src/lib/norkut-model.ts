import { z } from "zod";

export type Category = { id: string; name: string; sort_order: number };
export type Course = {
  id: string;
  category_id: string;
  title: string;
  slug: string;
  description: string;
  cover_url: string | null;
  banner_url: string | null;
  sort_order: number;
  featured: boolean;
  published: boolean;
};
export type Module = { id: string; course_id: string; title: string; sort_order: number };
export type Lesson = {
  id: string;
  module_id: string;
  title: string;
  description: string;
  video_url: string | null;
  duration_minutes: number;
  sort_order: number;
};
export type NorkutCatalog = {
  categories: Category[];
  courses: Course[];
  modules: Module[];
  lessons: Lesson[];
};

const uuid = z.string().uuid();
const title = z.string().trim().min(1).max(120);
const url = z
  .string()
  .url()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), "Use uma URL HTTP ou HTTPS.")
  .nullable();
const order = z.number().int().min(0).max(100000);
export const categoryInput = z.object({
  id: uuid.optional(),
  name: z.string().trim().min(1).max(80),
  sort_order: order,
});
export const courseInput = z.object({
  id: uuid.optional(),
  category_id: uuid,
  title,
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(120),
  description: z.string().max(2000),
  cover_url: url,
  banner_url: url,
  sort_order: order,
  featured: z.boolean(),
  published: z.boolean(),
});
export const moduleInput = z.object({
  id: uuid.optional(),
  course_id: uuid,
  title,
  sort_order: order,
});
export const lessonInput = z.object({
  id: uuid.optional(),
  module_id: uuid,
  title,
  description: z.string().max(4000),
  video_url: url,
  duration_minutes: z.number().int().min(0).max(600),
  sort_order: order,
});
export const mutationInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("category"), value: categoryInput }),
  z.object({ kind: z.literal("course"), value: courseInput }),
  z.object({ kind: z.literal("module"), value: moduleInput }),
  z.object({ kind: z.literal("lesson"), value: lessonInput }),
]);

export function visibleCatalog(catalog: NorkutCatalog): NorkutCatalog {
  const courses = catalog.courses.filter((c) => c.published);
  const courseIds = new Set(courses.map((c) => c.id));
  const modules = catalog.modules.filter((m) => courseIds.has(m.course_id));
  const moduleIds = new Set(modules.map((m) => m.id));
  return {
    categories: catalog.categories.filter((c) =>
      courses.some((course) => course.category_id === c.id),
    ),
    courses,
    modules,
    lessons: catalog.lessons.filter((l) => moduleIds.has(l.module_id)),
  };
}

export const byOrder = <T extends { sort_order: number; title?: string; name?: string }>(
  a: T,
  b: T,
) =>
  a.sort_order - b.sort_order ||
  (a.title ?? a.name ?? "").localeCompare(b.title ?? b.name ?? "", "pt-BR");

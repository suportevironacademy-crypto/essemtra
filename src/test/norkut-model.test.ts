import { describe, expect, it } from "vitest";
import { byOrder, courseInput, visibleCatalog, type NorkutCatalog } from "@/lib/norkut-model";

const catalog: NorkutCatalog = {
  categories: [{ id: "theme", name: "Idiomas", sort_order: 0 }],
  courses: [
    {
      id: "live",
      category_id: "theme",
      title: "Inglês",
      slug: "ingles",
      description: "",
      cover_url: null,
      banner_url: null,
      sort_order: 1,
      featured: true,
      published: true,
    },
    {
      id: "draft",
      category_id: "theme",
      title: "Francês",
      slug: "frances",
      description: "",
      cover_url: null,
      banner_url: null,
      sort_order: 0,
      featured: false,
      published: false,
    },
  ],
  modules: [
    { id: "public-module", course_id: "live", title: "Base", sort_order: 0 },
    { id: "draft-module", course_id: "draft", title: "Rascunho", sort_order: 0 },
  ],
  lessons: [
    {
      id: "public-lesson",
      module_id: "public-module",
      title: "Aula",
      description: "",
      video_url: null,
      duration_minutes: 10,
      sort_order: 0,
    },
    {
      id: "draft-lesson",
      module_id: "draft-module",
      title: "Privada",
      description: "",
      video_url: null,
      duration_minutes: 10,
      sort_order: 0,
    },
  ],
};

describe("Escola Norkut", () => {
  it("excludes draft courses and their lessons from student data", () => {
    const visible = visibleCatalog(catalog);
    expect(visible.courses.map((c) => c.id)).toEqual(["live"]);
    expect(visible.modules.map((m) => m.id)).toEqual(["public-module"]);
    expect(visible.lessons.map((l) => l.id)).toEqual(["public-lesson"]);
  });
  it("rejects invalid public slugs and image URLs", () => {
    const valid = {
      ...catalog.courses[0],
      id: undefined,
      category_id: "00000000-0000-4000-8000-000000000001",
    };
    expect(courseInput.safeParse(valid).success).toBe(true);
    expect(courseInput.safeParse({ ...valid, slug: "Inglês" }).success).toBe(false);
    expect(courseInput.safeParse({ ...valid, cover_url: "javascript:alert(1)" }).success).toBe(
      false,
    );
  });
  it("orders by configured position", () => {
    expect([...catalog.courses].sort(byOrder).map((c) => c.id)).toEqual(["draft", "live"]);
  });
});

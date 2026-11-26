import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const Input = z.object({
  lang: z.string().min(1).max(40),
  level: z.string().min(1).max(40),
  theme: z.string().min(2).max(200),
  count: z.number().int().min(3).max(15),
  type: z.enum(["Múltipla escolha", "Dissertativa", "Mista"]),
  adjustment: z.string().max(4000).optional(),
  current: z
    .object({
      title: z.string(),
      instructions: z.string(),
      lang: z.string(),
      level: z.string(),
      theme: z.string(),
      questions: z
        .array(
          z.object({
            q: z.string(),
            options: z.array(z.string()),
            answer: z.string(),
            points: z.number(),
          }),
        )
        .max(60),
    })
    .optional(),
  difficulty: z.string().optional(),
});

const Result = z.object({
  title: z.string(),
  instructions: z.string(),
  lang: z.string(),
  level: z.string(),
  theme: z.string(),
  questions: z.array(
    z.object({
      q: z.string(),
      options: z.array(z.string()),
      answer: z.string(),
      points: z.number(),
    }),
  ),
});

export const generateAssessment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => Input.parse(d))
  .handler(async ({ data, context }) => {
    const roles = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!roles.data?.some((r) => r.role === "professor" || r.role === "admin"))
      throw new Error("Acesso não permitido.");
    return {
      error:
        "A geração de avaliações está sendo integrada ao serviço central. Selecione as aulas oficiais no novo gerador para continuar.",
      questions: [] as z.infer<typeof Result>["questions"],
      assessment: undefined as z.infer<typeof Result> | undefined,
    };
  });

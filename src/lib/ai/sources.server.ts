import { createHash } from "node:crypto";
import type { GenerationSource } from "@/lib/academy/contracts";
export function lessonTextSource(
  lessonId: string,
  lessonVersion: number,
  field: "body" | "transcript",
  text: string,
): GenerationSource | null {
  if (!text.trim()) return null;
  const contentHash = createHash("sha256").update(text).digest("hex");
  return {
    id: `lesson:${lessonId}:${lessonVersion}:${field}:${contentHash}`,
    lessonId,
    lessonVersion,
    materialId: null,
    page: null,
    text,
    contentHash,
  };
}

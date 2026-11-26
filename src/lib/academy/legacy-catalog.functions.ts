import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";
import { legacyCatalogQuerySchema } from "./legacy-catalog-contracts";
export const getLegacyCatalogFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(legacyCatalogQuerySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLegacyCatalog } = await import("./legacy-catalog.server");
      return getLegacyCatalog(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getLegacyRecordFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLegacyRecord } = await import("./legacy-catalog.server");
      return getLegacyRecord(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const getLegacyRoomFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().min(1).max(100) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLegacyRoom } = await import("./legacy-catalog.server");
      return getLegacyRoom(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const getLegacyRecordingFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ roomId: z.string().min(1).max(100) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLegacyRecording } = await import("./legacy-catalog.server");
      return getLegacyRecording(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.roomId,
      );
    }),
  );

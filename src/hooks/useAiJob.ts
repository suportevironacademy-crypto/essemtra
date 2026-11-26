import { useCallback, useEffect, useRef, useState } from "react";
import { getAiJobFn, retryAiJobFn } from "@/lib/ai.functions";
import type { AiJob } from "@/lib/ai/contracts";
import { useAccount } from "@/components/vyron/AuthProvider";

export function useAiJob(id: string | null) {
  const { account } = useAccount();
  const accountId = account?.id;
  const [job, setJob] = useState<AiJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollCycle, setPollCycle] = useState(0);
  const generation = useRef(0);
  const update = useCallback(async () => {
    if (!id || !accountId) return null;
    const current = generation.current;
    try {
      const result = await getAiJobFn({ data: { id } });
      if (current !== generation.current) return null;
      if (!result.ok) {
        setError(result.message);
        return null;
      }
      setJob(result.data);
      setError(null);
      return result.data;
    } catch {
      if (current === generation.current) setError("Não foi possível acompanhar a tarefa.");
      return null;
    }
  }, [id, accountId]);
  const retry = useCallback(async () => {
    if (!id || !accountId) return;
    const current = generation.current;
    try {
      const result = await retryAiJobFn({ data: { id } });
      if (current !== generation.current) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setJob(result.data);
      setError(null);
      setPollCycle((value) => value + 1);
    } catch {
      if (current === generation.current) setError("Não foi possível retomar a tarefa.");
    }
  }, [id, accountId]);
  useEffect(() => {
    generation.current++;
    setJob(null);
    setError(null);
    let stopped = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const next = await update();
      if (!stopped && (!next || ["queued", "running", "retrying"].includes(next.status)))
        timer = setTimeout(poll, 2500);
    };
    if (id && accountId) void poll();
    return () => {
      stopped = true;
      generation.current++;
      if (timer) clearTimeout(timer);
    };
  }, [id, accountId, update, pollCycle]);
  return { job, error, update, retry };
}

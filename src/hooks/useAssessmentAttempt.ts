import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "@/components/vyron/AuthProvider";
import {
  finishAssessmentAttemptFn,
  getAssessmentAttemptFn,
  saveAssessmentAnswersFn,
  startAssessmentAttemptFn,
} from "@/lib/assessments.functions";
import type { AttemptView } from "@/lib/assessments/contracts";

export function useAssessmentAttempt(
  versionId: string,
  attemptId: string | null,
  onChange: () => void,
) {
  const { account } = useAccount(),
    actorId = account?.id;
  const [attempt, setAttempt] = useState<AttemptView | null>(null),
    [responses, setResponses] = useState<Record<string, string>>({}),
    [error, setError] = useState<string | null>(null),
    [conflict, setConflict] = useState(false),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [change, setChange] = useState(0),
    [unsaved, setUnsaved] = useState(false);
  const confirmed = useRef<AttemptView | null>(null),
    pending = useRef<Record<string, string>>({}),
    flight = useRef<Promise<boolean> | null>(null),
    failure = useRef<string | null>(null),
    session = useRef(0),
    alive = useRef(false),
    observer = useRef(onChange),
    clock = useRef({ server: 0, received: 0 });
  observer.current = onChange;
  const accept = useCallback((next: AttemptView) => {
    confirmed.current = next;
    clock.current = { server: Date.parse(next.serverNow), received: Date.now() };
    setAttempt(next);
    setResponses({ ...next.responses, ...pending.current });
    setUnsaved(Object.keys(pending.current).length > 0);
  }, []);
  const load = useCallback(
    async (reapply = false) => {
      const id = confirmed.current?.id ?? attemptId,
        epoch = session.current;
      if (!id || !alive.current) return false;
      setLoading(true);
      try {
        const result = await getAssessmentAttemptFn({ data: { attemptId: id } });
        if (!alive.current || epoch !== session.current) return false;
        if (!result.ok) {
          setError(result.message);
          return false;
        }
        if (result.data.versionId !== versionId) {
          setError("Esta tentativa pertence a outra atividade.");
          return false;
        }
        if (!reapply) pending.current = {};
        failure.current = null;
        setError(null);
        setConflict(false);
        accept(result.data);
        if (result.data.status !== "active" && Object.keys(pending.current).length) {
          setError(
            "Esta tentativa já foi entregue. O texto local não foi gravado e permanece visível para conferência.",
          );
          return false;
        }
        return true;
      } catch {
        if (alive.current && epoch === session.current)
          setError("Não foi possível recarregar a tentativa.");
        return false;
      } finally {
        if (alive.current && epoch === session.current) setLoading(false);
      }
    },
    [attemptId, versionId, accept],
  );
  const flush = useCallback((): Promise<boolean> => {
    if (flight.current) return flight.current;
    if (!alive.current || failure.current) return Promise.resolve(false);
    const epoch = session.current;
    flight.current = (async () => {
      while (Object.keys(pending.current).length) {
        const current = confirmed.current;
        if (!current || current.status !== "active") return false;
        const edits = pending.current;
        pending.current = {};
        setSaving(true);
        try {
          const result = await saveAssessmentAnswersFn({
            data: { attemptId: current.id, expectedRevision: current.revision, edits },
          });
          if (!alive.current || epoch !== session.current) return false;
          if (!result.ok) {
            pending.current = { ...edits, ...pending.current };
            failure.current = result.code;
            setError(result.message);
            setConflict(result.code === "CONFLICT");
            setUnsaved(true);
            if (result.code === "ATTEMPT_EXPIRED") {
              const latest = await getAssessmentAttemptFn({ data: { attemptId: current.id } });
              if (alive.current && epoch === session.current && latest.ok) accept(latest.data);
            }
            return false;
          }
          accept(result.data);
        } catch {
          if (alive.current && epoch === session.current) {
            pending.current = { ...edits, ...pending.current };
            failure.current = "NETWORK";
            setError("Não foi possível confirmar as respostas. Seu texto foi mantido.");
            setUnsaved(true);
          }
          return false;
        }
      }
      return true;
    })().finally(() => {
      if (epoch === session.current) {
        flight.current = null;
        if (alive.current) setSaving(false);
      }
    });
    return flight.current;
  }, [accept]);
  useEffect(() => {
    const epoch = ++session.current;
    alive.current = true;
    confirmed.current = null;
    pending.current = {};
    flight.current = null;
    failure.current = null;
    setAttempt(null);
    setResponses({});
    setUnsaved(false);
    setError(null);
    setConflict(false);
    setSaving(false);
    setBusy(false);
    if (attemptId && actorId) void load();
    return () => {
      if (session.current === epoch) {
        alive.current = false;
        session.current++;
      }
    };
  }, [actorId, versionId, attemptId, load]);
  useEffect(() => {
    if (!unsaved || error || loading) return;
    const timer = window.setTimeout(() => {
      void flush();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [change, unsaved, error, loading, flush]);
  const respond = (id: string, value: string) => {
    if (!confirmed.current || confirmed.current.status !== "active" || busy) return;
    pending.current = { ...pending.current, [id]: value };
    setResponses((old) => ({ ...old, [id]: value }));
    setUnsaved(true);
    setChange((old) => old + 1);
  };
  const start = async () => {
    const epoch = session.current;
    setBusy(true);
    setError(null);
    try {
      const result = await startAssessmentAttemptFn({ data: { versionId } });
      if (!alive.current || epoch !== session.current) return null;
      if (!result.ok) {
        setError(result.message);
        return null;
      }
      pending.current = {};
      failure.current = null;
      accept(result.data);
      observer.current();
      return result.data;
    } catch {
      if (alive.current && epoch === session.current)
        setError("Não foi possível confirmar o início. Tente novamente.");
      return null;
    } finally {
      if (alive.current && epoch === session.current) setBusy(false);
    }
  };
  const finish = async () => {
    const epoch = session.current;
    setBusy(true);
    try {
      if (
        !(await flush()) ||
        epoch !== session.current ||
        !alive.current ||
        Object.keys(pending.current).length
      )
        return false;
      const current = confirmed.current;
      if (!current) return false;
      const result = await finishAssessmentAttemptFn({
        data: { attemptId: current.id, expectedRevision: current.revision },
      });
      if (!alive.current || epoch !== session.current) return false;
      if (!result.ok) {
        failure.current = result.code;
        setError(result.message);
        setConflict(result.code === "CONFLICT");
        return false;
      }
      accept(result.data);
      observer.current();
      return true;
    } catch {
      if (alive.current && epoch === session.current)
        setError(
          "Não foi possível confirmar a entrega. Recarregue a tentativa antes de tentar novamente.",
        );
      return false;
    } finally {
      if (alive.current && epoch === session.current) setBusy(false);
    }
  };
  const retry = async () => {
    if (failure.current === "CONFLICT") return false;
    failure.current = null;
    setError(null);
    return flush();
  };
  const reapply = async () => {
    if (!(await load(true))) return false;
    return flush();
  };
  const serverNow = () => clock.current.server + Math.max(0, Date.now() - clock.current.received);
  return {
    attempt,
    responses,
    error,
    conflict,
    loading,
    busy,
    saving,
    unsaved,
    respond,
    start,
    finish,
    flush,
    reload: () => load(),
    refreshExpiration: () => load(true),
    reapply,
    retry,
    serverNow,
  };
}

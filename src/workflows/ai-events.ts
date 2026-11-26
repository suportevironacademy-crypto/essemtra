import { sleep } from "workflow";
export async function aiEventWorkflow(eventId: string): Promise<{ jobId: string | null }> {
  "use workflow";
  for (;;) {
    const state = await dispatchEventStep(eventId);
    if (state.done) return { jobId: state.jobId };
    await sleep("30s");
  }
}
async function dispatchEventStep(
  eventId: string,
): Promise<{ done: boolean; jobId: string | null }> {
  "use step";
  const { dispatchAiEvent, aiEventExecutionState } = await import("@/lib/ai/automation.server");
  try {
    await dispatchAiEvent(eventId);
  } catch {
    /* Error and bounded attempts persist in the outbox. */
  }
  return aiEventExecutionState(eventId);
}
dispatchEventStep.maxRetries = 2;

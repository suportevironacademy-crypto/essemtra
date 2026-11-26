import { sleep } from "workflow";

export async function aiJobWorkflow(jobId: string): Promise<{ resultRef: string | null }> {
  "use workflow";
  for (;;) {
    const state = await executeAiJobStep(jobId);
    if (state.done) return { resultRef: state.resultRef };
    await sleep("30s");
  }
}
async function executeAiJobStep(
  jobId: string,
): Promise<{ done: boolean; resultRef: string | null }> {
  "use step";
  const { runAiJob, aiJobExecutionState } = await import("@/lib/ai/jobs.server");
  try {
    await runAiJob(jobId);
  } catch {
    /* Safe status and retry budget are persisted in SQL. */
  }
  return aiJobExecutionState(jobId);
}
executeAiJobStep.maxRetries = 2;

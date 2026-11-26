import { sleep } from "workflow";
export async function attemptDeadlineWorkflow(attemptId: string): Promise<void> {
  "use workflow";
  for (;;) {
    const state = await deadlineStateStep(attemptId);
    if (state.done) return;
    await sleep(Math.max(50, state.waitMs));
    await closeAttemptStep(attemptId);
  }
}
async function deadlineStateStep(attemptId: string): Promise<{ done: boolean; waitMs: number }> {
  "use step";
  return (await import("@/lib/assessments/attempts.server")).attemptDeadlineState(attemptId);
}
async function closeAttemptStep(attemptId: string): Promise<void> {
  "use step";
  console.info("assessment.deadline.close", { attemptId });
  await (await import("@/lib/assessments/attempts.server")).closeExpiredAttempt(attemptId);
}
deadlineStateStep.maxRetries = 5;
closeAttemptStep.maxRetries = 5;

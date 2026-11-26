import { start } from "workflow/api";
import { attemptDeadlineWorkflow } from "@/workflows/attempt-deadline";
export async function dispatchAttemptDeadline(attemptId: string): Promise<string> {
  return (await start(attemptDeadlineWorkflow, [attemptId])).runId;
}

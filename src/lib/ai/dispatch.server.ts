import { start, getRun } from "workflow/api";
import { aiJobWorkflow } from "@/workflows/ai-jobs";

export async function dispatchAiWorkflow(jobId: string): Promise<string> {
  const run = await start(aiJobWorkflow, [jobId]);
  return run.runId;
}
export async function aiWorkflowState(runId: string): Promise<string> {
  return getRun(runId).status;
}

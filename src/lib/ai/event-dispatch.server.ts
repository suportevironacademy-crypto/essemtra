import { getRun, start } from "workflow/api";
import { aiEventWorkflow } from "@/workflows/ai-events";
export async function dispatchAiEventWorkflow(eventId: string): Promise<string> {
  return (await start(aiEventWorkflow, [eventId])).runId;
}
export async function aiEventWorkflowState(runId: string): Promise<string> {
  return getRun(runId).status;
}

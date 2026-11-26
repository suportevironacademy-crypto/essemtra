import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAiJob } from "@/hooks/useAiJob";
import type { AiJob } from "@/lib/ai/contracts";
const mock = vi.hoisted(() => ({ get: vi.fn(), retry: vi.fn() }));
vi.mock("@/lib/ai.functions", () => ({ getAiJobFn: mock.get, retryAiJobFn: mock.retry }));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "fixture-admin" } }),
}));
afterEach(cleanup);
const failed: AiJob = {
  id: "70000000-0000-4000-8000-000000000001",
  actorId: "10000000-0000-4000-8000-000000000005",
  operation: "test_connection",
  scope: { lessonIds: [] },
  status: "failed",
  configVersion: 1,
  progress: 10,
  attemptCount: 1,
  resultRef: null,
  runId: "run-test",
  errorCode: "WORKER_UNAVAILABLE",
  createdAt: new Date().toISOString(),
  finishedAt: new Date().toISOString(),
};
function Probe() {
  const { job, retry } = useAiJob(failed.id);
  return (
    <>
      <span>{job?.status ?? "loading"}</span>
      <button onClick={() => void retry()}>Retomar</button>
    </>
  );
}
it("resumes polling after retrying a previously terminal job", async () => {
  mock.get.mockResolvedValueOnce({ ok: true, data: failed }).mockResolvedValueOnce({
    ok: true,
    data: { ...failed, status: "succeeded", errorCode: null, attemptCount: 2 },
  });
  mock.retry.mockResolvedValueOnce({
    ok: true,
    data: { ...failed, status: "queued", errorCode: null },
  });
  render(<Probe />);
  await screen.findByText("failed");
  fireEvent.click(screen.getByRole("button", { name: "Retomar" }));
  expect(await screen.findByText("succeeded")).toBeInTheDocument();
  expect(mock.get).toHaveBeenCalledTimes(2);
});

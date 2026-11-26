import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
}));

vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: vi.fn(),
}));

import { LoginScreen } from "@/components/vyron/LoginScreen";
import { useAccount } from "@/components/vyron/AuthProvider";

describe("Shared login routing", () => {
  beforeEach(() => {
    navigate.mockClear();
  });

  it.each([
    [{ roles: ["admin"] }, "/admin"],
    [{ roles: ["professor"] }, "/professor"],
    [{ roles: ["aluno"] }, "/inicio"],
  ])("sends the signed-in account to its matching area", async (account, path) => {
    vi.mocked(useAccount).mockReturnValue({ account, loading: false } as never);

    render(<LoginScreen />);

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith({ to: path, replace: true });
    });
  });

  it("keeps a single shared login screen for signed-out accounts", () => {
    vi.mocked(useAccount).mockReturnValue({ account: null, loading: false } as never);

    const { getByRole } = render(<LoginScreen />);

    expect(getByRole("heading", { name: "Acesse sua conta" })).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
  });
});

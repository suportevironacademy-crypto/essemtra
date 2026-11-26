import { describe, expect, it } from "vitest";
import { accountHome, canTeach } from "@/lib/auth-model";
describe("Account access", () => {
  it.each([
    ["aluno", "/inicio"],
    ["professor", "/professor"],
    ["admin", "/admin"],
  ])("%s accounts enter their corresponding area", (role, path) => {
    expect(accountHome([role])).toBe(path);
  });

  it("prioritizes the admin area when an account has multiple roles", () => {
    expect(accountHome(["aluno", "professor", "admin"])).toBe("/admin");
  });

  it("prioritizes the teacher area over the student area", () => {
    expect(accountHome(["aluno", "professor"])).toBe("/professor");
  });

  it("student accounts cannot author assessments", () => expect(canTeach(["aluno"])).toBe(false));
});

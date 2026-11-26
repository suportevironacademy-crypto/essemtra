export type AccountRole = "aluno" | "professor" | "admin";
export function accountHome(roles: readonly string[]) {
  return roles.includes("admin")
    ? "/admin"
    : roles.includes("professor")
      ? "/professor"
      : "/inicio";
}
export function canTeach(roles: readonly string[]) {
  return roles.includes("professor") || roles.includes("admin");
}

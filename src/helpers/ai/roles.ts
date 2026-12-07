import type { AiSettings } from "../../types/helpers";

/** Whether the roles of the server let a member in. Administrators always pass. */
export function rolesAllow(
  settings: Pick<AiSettings, "roles_allow" | "roles_deny">,
  roleIds: Iterable<string>,
  isAdministrator: boolean,
): boolean {
  if (isAdministrator) return true;
  const roles = new Set(roleIds);
  if (settings.roles_deny.some((id) => roles.has(id))) return false;
  if (settings.roles_allow.length > 0 && !settings.roles_allow.some((id) => roles.has(id))) {
    return false;
  }
  return true;
}

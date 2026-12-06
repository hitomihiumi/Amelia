/**
 * Which roles and which member permission a slash command requires on a server.
 *
 * The dashboard stores the settings in `permissions.commands`, keyed by name: a category ("mod",
 * "setting"...) or a single command ("ban", "purge"...). A command's own entry wins. Otherwise the
 * entry of its category applies, except for the required permission when it is still the
 * category's default: the moderation category used to require Moderate Members for everything,
 * and an entry saved with that value means "not changed", so each command keeps its own default
 * (/purge: Manage Messages, /ban: Ban Members...).
 */

export interface CommandPermissionRole {
  id: string;
  type: "allow" | "deny";
}

export interface StoredCommandPermission {
  permission?: string | number | bigint | null;
  roles?: CommandPermissionRole[];
}

export interface ResolvedCommandPermission {
  roles: CommandPermissionRole[];
  /** Member permission required to use the command, `null` for none. */
  permission: bigint | null;
  /** Whether the server configured anything for the command or its category. */
  configured: boolean;
}

export interface PermissionSubject {
  name: string;
  category?: string;
  categoryPermission?: bigint | null;
  permissions?: { user?: bigint };
}

/**
 * The dashboard once saved "Moderate Members" as the number 40 instead of bit 40. Such a value in a
 * category entry is treated as that category default, never as Administrator + Manage Guild.
 */
const LEGACY_MODERATE_MEMBERS = 40n;
const MODERATE_MEMBERS = 1n << 40n;

function toBigInt(value: StoredCommandPermission["permission"]): bigint | null {
  if (value === null || value === undefined || value === "") return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export function resolveCommandPermission(
  entries: Record<string, StoredCommandPermission | undefined> | null | undefined,
  command: PermissionSubject,
): ResolvedCommandPermission {
  const ownDefault = command.permissions?.user ?? null;
  const own = entries?.[command.name];

  if (own) {
    return {
      roles: own.roles ?? [],
      permission: own.permission === undefined ? ownDefault : toBigInt(own.permission),
      configured: true,
    };
  }

  const category =
    command.category && command.category !== command.name ? entries?.[command.category] : undefined;

  if (category) {
    const categoryValue =
      category.permission === undefined ? undefined : toBigInt(category.permission);
    const categoryDefault = command.categoryPermission ?? null;
    const unchanged =
      categoryValue === undefined ||
      (categoryValue !== null &&
        (categoryValue === categoryDefault ||
          (categoryValue === LEGACY_MODERATE_MEMBERS && categoryDefault === MODERATE_MEMBERS)));
    return {
      roles: category.roles ?? [],
      permission: unchanged ? ownDefault : categoryValue,
      configured: true,
    };
  }

  return { roles: [], permission: ownDefault, configured: false };
}

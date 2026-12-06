import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveCommandPermission } from "../src/helpers/commandPermissions";

const MODERATE = 1n << 40n;
const MANAGE_MESSAGES = 1n << 13n;
const ADMIN = 1n << 3n;

const purge = {
  name: "purge",
  category: "mod",
  categoryPermission: MODERATE,
  permissions: { user: MANAGE_MESSAGES },
};

test("nothing configured: the command's own default, nothing to check", () => {
  assert.deepEqual(resolveCommandPermission({}, purge), {
    roles: [],
    permission: MANAGE_MESSAGES,
    configured: false,
  });
});

test("the command's own entry wins, None included", () => {
  const roles = [{ id: "1", type: "allow" as const }];
  const entries = {
    purge: { permission: null, roles },
    mod: { permission: ADMIN.toString(), roles: [] },
  };
  assert.deepEqual(resolveCommandPermission(entries, purge), {
    roles,
    permission: null,
    configured: true,
  });
  assert.equal(
    resolveCommandPermission({ purge: { permission: ADMIN.toString() } }, purge).permission,
    ADMIN,
  );
});

test("an old category entry left at its default keeps each command's own permission", () => {
  const roles = [{ id: "2", type: "deny" as const }];
  const resolved = resolveCommandPermission(
    { mod: { permission: MODERATE.toString(), roles } },
    purge,
  );
  assert.equal(resolved.permission, MANAGE_MESSAGES);
  assert.deepEqual(resolved.roles, roles);
  // The number 40 the dashboard used to save for Moderate Members
  assert.equal(
    resolveCommandPermission({ mod: { permission: "40", roles: [] } }, purge).permission,
    MANAGE_MESSAGES,
  );
});

test("an old category entry changed by the server still applies", () => {
  assert.equal(
    resolveCommandPermission({ mod: { permission: ADMIN.toString(), roles: [] } }, purge)
      .permission,
    ADMIN,
  );
  assert.equal(
    resolveCommandPermission({ mod: { permission: null, roles: [] } }, purge).permission,
    null,
  );
});

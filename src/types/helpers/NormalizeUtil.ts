/** Small helpers the settings of the economy extras (transfers, quests, marriage) share. */

/** A stored JSON value as an object, whatever was written there. */
export function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** A whole number inside `[min, max]`; anything else becomes `fallback`. */
export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, number));
}

/** A Discord snowflake, or `null`. */
export function snowflakeOrNull(value: unknown): string | null {
  return typeof value === "string" && /^\d{15,25}$/.test(value) ? value : null;
}

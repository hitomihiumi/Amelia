import { RedisService } from "../../database/redis";
import { BOSS } from "./rules";

/**
 * How many different members wrote a counted message in the last seven days: the number the HP of
 * a boss is scaled by. One HyperLogLog per server and day in Redis (they keep 8 days), so counting
 * is a few bytes per day however big the server is, and losing them only makes the next boss
 * default-sized.
 */
const DAY_MS = 86_400_000;
const seen = new Set<string>();
let seenDay = "";

const dayName = (time: number) => new Date(time).toISOString().slice(0, 10);
const keyFor = (guildId: string, time: number) => `boss:active:${guildId}:${dayName(time)}`;

/** Remember that a member took part today. Cheap: a member costs one Redis call a day. */
export function recordActive(guildId: string, userId: string, now = Date.now()): void {
  const today = dayName(now);
  if (seenDay !== today) {
    seen.clear();
    seenDay = today;
  }
  const mark = `${guildId}:${userId}`;
  if (seen.has(mark)) return;
  seen.add(mark);
  if (seen.size > 200_000) seen.clear();

  try {
    const redis = RedisService.getClient();
    const key = keyFor(guildId, now);
    redis
      .pipeline()
      .pfadd(key, userId)
      .expire(key, (BOSS.activeWindowDays + 1) * 86_400)
      .exec()
      .catch(() => undefined);
  } catch {
    // Without Redis the counter simply stays empty.
  }
}

/** Active members of a server over the window, or `null` when nothing is known. */
export async function countActive(guildId: string, now = Date.now()): Promise<number | null> {
  try {
    const keys = Array.from({ length: BOSS.activeWindowDays }, (_, i) =>
      keyFor(guildId, now - i * DAY_MS),
    );
    const count = await RedisService.getClient().pfcount(...keys);
    return count > 0 ? count : null;
  } catch {
    return null;
  }
}

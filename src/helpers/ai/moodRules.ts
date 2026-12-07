/**
 * The steps of Amelia's mood, with nothing that touches a database: see `mood.ts` for what the
 * steps mean and where they are kept.
 */

export type MoodLevel = "normal" | "hurt" | "ignoring";

export interface MoodState {
  /** Rude messages since she was last at ease. */
  offences: number;
  /** She is cold until this time (milliseconds since the epoch). */
  hurtUntil: number;
  /** She does not answer until this time; 0 when she is not ignoring. */
  ignoreUntil: number;
}

export type MoodEvent = "none" | "hurt" | "warned" | "ignore" | "forgiven";

const HOUR = 3600;
const DAY = 24 * HOUR;

/** How long she stays hurt without a new offence or an apology. */
export const HURT_SECONDS = 6 * HOUR;
/** Ignoring, by how many times it came to that on this server lately. The last step repeats. */
export const IGNORE_STEPS_SECONDS = [2 * HOUR, 6 * HOUR, DAY, 3 * DAY];
/** The count of ignoring episodes on a server starts over after this long without a new one. */
export const EPISODE_RESET_SECONDS = 7 * DAY;
/** The offence that makes her stop answering: the two before it were warnings. */
export const OFFENCES_BEFORE_IGNORE = 3;

export function levelOf(state: MoodState | null, now = Date.now()): MoodLevel {
  if (!state) return "normal";
  if (state.ignoreUntil > now) return "ignoring";
  if (state.hurtUntil > now) return "hurt";
  return "normal";
}

/** Seconds of ignoring for the n-th episode (1 for the first). */
export function ignoreSecondsFor(episode: number): number {
  const index = Math.min(Math.max(episode, 1), IGNORE_STEPS_SECONDS.length) - 1;
  return IGNORE_STEPS_SECONDS[index];
}

/**
 * The next state after an answer, given what the model reported. At most one step per answer,
 * and nothing happens while she is already ignoring (the model is not asked then anyway).
 * `episode` is how many times this would be that member's ignoring on the server, this one included.
 */
export function stepMood(
  state: MoodState | null,
  markers: { offended: boolean; forgive: boolean },
  now: number,
  episode: number,
): { state: MoodState | null; event: MoodEvent } {
  const level = levelOf(state, now);
  if (level === "ignoring") return { state, event: "none" };

  if (markers.offended) {
    const offences = level === "hurt" && state ? state.offences + 1 : 1;

    if (offences >= OFFENCES_BEFORE_IGNORE) {
      const ignoreUntil = now + ignoreSecondsFor(episode) * 1000;
      return {
        // When it ends she is hurt again, one offence short of the next ignoring.
        state: {
          offences: OFFENCES_BEFORE_IGNORE - 1,
          ignoreUntil,
          hurtUntil: ignoreUntil + HURT_SECONDS * 1000,
        },
        event: "ignore",
      };
    }

    return {
      state: { offences, ignoreUntil: 0, hurtUntil: now + HURT_SECONDS * 1000 },
      event: offences === 1 ? "hurt" : "warned",
    };
  }

  if (markers.forgive && level === "hurt") return { state: null, event: "forgiven" };

  return { state, event: "none" };
}

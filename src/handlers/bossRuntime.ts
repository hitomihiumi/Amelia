import type { Client } from "discord.js";
import { pump, tick } from "../helpers/boss/runtime";
import { reloadBossGuilds } from "../helpers/boss/tracker";

/** How often the damage is written and the messages of the bosses are redrawn when due. */
const PUMP_MS = 5_000;
const TICK_MS = 60_000;
const FIRST_TICK_MS = 20_000;

/**
 * Runs the raid boss: counts the damage of the messages (`trackBossMessage`, called from the
 * message event), writes it every few seconds, and once a minute ends the fights that ran out of
 * time, pays the ones nobody paid, sends scheduled bosses and takes back the roles that expired.
 */
module.exports = (client: Client) => {
  client.once("clientReady", async () => {
    await reloadBossGuilds();

    let pumping = false;
    setInterval(() => {
      if (pumping) return;
      pumping = true;
      pump(client)
        .catch((error) => console.error("[Boss] Pump failed:", error))
        .finally(() => {
          pumping = false;
        });
    }, PUMP_MS);

    let ticking = false;
    const run = () => {
      if (ticking) return;
      ticking = true;
      tick(client)
        .catch((error) => console.error("[Boss] Tick failed:", error))
        .finally(() => {
          ticking = false;
        });
    };
    setTimeout(run, FIRST_TICK_MS).unref();
    setInterval(run, TICK_MS);
  });
};

import type { Client } from "discord.js";
import type { Guild } from "./Guild";

/** The currency emoji of a server, or the default gems. */
export async function currencyEmoji(client: Client, guild: Guild): Promise<string> {
  const currency = await guild.get("economy.currency");
  return currency.emoji || client.holder.emojis.discord.gems;
}

/** `💎 1,250` */
export function money(emoji: string, amount: number): string {
  return `${emoji} ${amount.toLocaleString()}`;
}

import type { Manifest } from "../../types/helpers";
import { InteractionContextType } from "discord.js";

export const manifest = {
  name: "rpg",
  description: "⚔️ RPG commands",
  locale: {
    ru: "⚔️ Команды RPG",
    uk: "⚔️ Команди RPG",
  },
  permissions: {},
  commands: {},
  context: [InteractionContextType.Guild],
  // /character, /inventory, /armory instead of /rpg character...
  standalone: true,
} as Manifest;

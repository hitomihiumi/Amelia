import type { Manifest } from "../../types/helpers";
import { InteractionContextType } from "discord.js";

export const manifest = {
  name: "boss",
  description: "👹 Raid boss commands",
  locale: {
    ru: "👹 Команды рейд-босса",
    uk: "👹 Команди рейд-боса",
  },
  permissions: {},
  commands: {},
  context: [InteractionContextType.Guild],
} as Manifest;

import type { Manifest } from "../../types/helpers";
import { InteractionContextType } from "discord.js";

export const manifest = {
  name: "social",
  description: "💞 Social commands",
  locale: {
    ru: "💞 Социальные команды",
    uk: "💞 Соціальні команди",
  },
  permissions: {},
  commands: {},
  context: [InteractionContextType.Guild],
  // /marry, /divorce, /marriage instead of /social marry...
  standalone: true,
} as Manifest;

import { Manifest } from "../../types/helpers";
import { InteractionContextType, PermissionsBitField } from "discord.js";

export const manifest = {
  name: "mod",
  description: "🛡️ Moderation commands",
  locale: {
    ru: "🛡️ Команды модерации",
    uk: "🛡️ Команди модерації",
  },
  permissions: {
    user: PermissionsBitField.Flags.ModerateMembers,
  },
  commands: {},
  context: [InteractionContextType.Guild],
  // /warn, /ban, /mute... instead of /mod warn, /mod ban, /mod mute
  standalone: true,
} as Manifest;

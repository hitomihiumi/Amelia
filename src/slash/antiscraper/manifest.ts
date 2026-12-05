import { Manifest } from "../../types/helpers";
import { InteractionContextType, PermissionsBitField } from "discord.js";

export const manifest = {
  name: "antiscraper",
  description: "🕵️ Find self-bots that join to scrape the server",
  locale: {
    ru: "🕵️ Поиск self-bot аккаунтов, которые заходят собирать данные сервера",
    uk: "🕵️ Пошук self-bot акаунтів, які заходять збирати дані сервера",
  },
  permissions: {
    user: PermissionsBitField.Flags.ModerateMembers,
  },
  commands: {},
  context: [InteractionContextType.Guild],
} as Manifest;

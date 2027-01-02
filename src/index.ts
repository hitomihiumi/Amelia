import {
  Client,
  GatewayIntentBits,
  Options,
  Partials,
  Collection,
  ColorResolvable,
} from "discord.js";
import "dotenv/config";
import "@hitomihiumi/colors.ts";
import {
  fastButtons,
  fastEmbed,
  foldersCheck,
  fullEmbed,
  reVar,
  fastChannelSelect,
  fastRoleSelect,
  fastStringSelect,
  fastUserSelect,
  fastRow,
  fastStringOptions,
} from "./handlers/functions";
import { FileWatcher } from "@hitomihiumi/filewatcher";
import { commandLoader } from "./handlers/cmdLoaders";
import { initializeI18n } from "./i18n/locales";
import { prisma, DatabaseService, RedisService } from "./database";
import { emojis } from "./emoji/emojis";
import { markOffline } from "./handlers/statusHeartbeat";
import { iconsMap } from "./helpers/assetsMap";
import { flushQuestProgress } from "./helpers/quests";
import { panelColor } from "./helpers/panelColor";

foldersCheck();

const client = new Client({
  shards: "auto",
  // The audit log shows the previous content of edited and deleted messages,
  // and Discord only ever sends the new one — it has to come from this cache.
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: 500,
  }),
  sweepers: {
    ...Options.DefaultSweeperSettings,
    messages: { interval: 3600, lifetime: 43200 },
  },
  allowedMentions: {
    parse: ["users", "roles"],
    repliedUser: false,
  },
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildBans,
    GatewayIntentBits.GuildEmojisAndStickers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildMessageTyping,
    GatewayIntentBits.AutoModerationExecution,
  ],
});

// Initialize the translation system
const i18nManager = initializeI18n();

client.holder = {
  cooldowns: new Collection(),
  cmds: {
    commands: new Collection(),
    slashCommands: new Collection(),
    aliases: new Collection(),
    cooldowns: new Collection(),
  },
  db: prisma,
  components: {
    buttons: new Collection(),
    modals: new Collection(),
    selectMenus: new Collection(),
    autocompletes: new Collection(),
  },
  i18n: i18nManager,
  embed: {
    error: (lang: string, desc: string) => {
      const i18n = i18nManager.get(lang) || i18nManager.getDefault();
      return fastEmbed(client.holder.colors.error, i18n.t("common.error.title"), desc);
    },
    success: (lang: string, desc: string) => {
      const i18n = i18nManager.get(lang) || i18nManager.getDefault();
      return fastEmbed(client.holder.colors.success, i18n.t("common.success.title"), desc);
    },
    info: (lang: string, desc: string, guildId?: string | null) => {
      const i18n = i18nManager.get(lang) || i18nManager.getDefault();
      const color = panelColor(client, guildId, client.holder.colors.info);
      return fastEmbed(color, i18n.t("common.info.title"), desc);
    },
    fast: (color: ColorResolvable, title: string, desc: string) => {
      return fastEmbed(color, title, desc);
    },
  },
  utils: {
    reVar,
    fastEmbed: fullEmbed,
    fastButtons,
    fastStringSelect,
    fastRoleSelect,
    fastUserSelect,
    fastChannelSelect,
    fastStringOptions,
    fastRow,
  },
  colors: {
    default: 0x7d7772,
    error: "#ff6b7f",
    success: "#6bff97",
    info: "#7dd8ff",
  },
  emojis,
  assets: {
    profileIcons: iconsMap,
  },
};

// Connect to database before loading handlers
(async () => {
  try {
    // Connect to PostgreSQL
    await DatabaseService.connect();

    // Connect to Redis for temp data cache
    await RedisService.connect();
  } catch (error) {
    console.error("Failed to connect to databases:".red, error);
    process.exit(1);
  }

  [
    "antiCrash",
    "events",
    "commands",
    "components",
    "slash",
    "joinToCreate",
    "moderationScheduler",
    "antiScraper",
    "questTracker",
    "marriageScheduler",
    "statusHeartbeat",
    "guildStats",
    "serverBanner",
  ]
    .filter(Boolean)
    .forEach((handler: any) => {
      require(`./handlers/${handler}`)(client);
    });

  const watcher = new FileWatcher().setAllowedExtensions(".js", ".json");

  watcher.setHandler("./dist/slash", "change", (dir, file, relativePath) => {
    const loader = commandLoader(client);
    loader.reload(relativePath, file);
    console.log(`Reloaded ${file} in ${dir}`.green);
  });

  watcher.setMonitoredDirectories("./dist");

  watcher.startWatching();

  await client.login(
    Boolean(process.env.NODE_ENV === "production") ? process.env.TOKEN : process.env.DEV_TOKEN,
  );
})();

// Graceful shutdown handler
const shutdown = async (signal: string) => {
  console.log(`\n${signal} received. Shutting down gracefully...`.yellow);

  try {
    // Tell the website the bot is going down before the connections close.
    await markOffline(client);

    // Write the quest progress counted since the last flush.
    await flushQuestProgress().catch(() => {});

    // Disconnect from Redis
    await RedisService.disconnect();

    // Disconnect from PostgreSQL
    await DatabaseService.disconnect();

    // Destroy Discord client
    await client.destroy();

    console.log("Shutdown complete".green);
    process.exit(0);
  } catch (error) {
    console.error("Error during shutdown:".red, error);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

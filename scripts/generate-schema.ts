/**
 * Schema Generator
 * Generates Prisma schema and path mappings from TypeScript interfaces
 */

import * as fs from "fs";
import * as path from "path";

interface SchemaField {
  prismaField: string;
  prismaType: string;
  default?: string;
  optional?: boolean;
  isArray?: boolean;
}

interface PathMapping {
  [path: string]: {
    field: string;
    children?: string[];
  };
}

/**
 * Guild schema mapping based on GuildSchema interface
 */
const guildSchemaMap: Record<string, SchemaField> = {
  // Settings
  "settings.prefix": {
    prismaField: "prefix",
    prismaType: "String",
    default: '"a."',
  },
  "settings.language": {
    prismaField: "language",
    prismaType: "String",
    default: '"ru"',
  },
  "settings.color": {
    prismaField: "panelColor",
    prismaType: "String",
    optional: true,
  },

  // Join to Create
  "utils.join_to_create.enabled": {
    prismaField: "jtcEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.join_to_create.channel": {
    prismaField: "jtcChannel",
    prismaType: "String",
    optional: true,
  },
  "utils.join_to_create.category": {
    prismaField: "jtcCategory",
    prismaType: "String",
    optional: true,
  },
  "utils.join_to_create.default_name": {
    prismaField: "jtcDefaultName",
    prismaType: "String",
    default: '"%{VAR}% channel"',
  },
  // "return": the owner goes back to the channel they own; "new": they get a new one
  "utils.join_to_create.mode": {
    prismaField: "jtcMode",
    prismaType: "String",
    default: '"return"',
  },

  // Counter
  "utils.counter.enabled": {
    prismaField: "counterEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.counter.category": {
    prismaField: "counterCategory",
    prismaType: "String",
    optional: true,
  },
  "utils.counter.channels": {
    prismaField: "counterChannels",
    prismaType: "Json",
    default: '"{}"',
  },

  // Levels
  "utils.levels.enabled": {
    prismaField: "levelsEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.levels.ignore_channels": {
    prismaField: "levelsIgnoreChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "utils.levels.ignore_roles": {
    prismaField: "levelsIgnoreRoles",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "utils.levels.level_roles": {
    prismaField: "levelsRoles",
    prismaType: "Json",
    default: '"{}"',
  },
  "utils.levels.message.enabled": {
    prismaField: "levelsMessageEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.levels.message.channel": {
    prismaField: "levelsMessageChannel",
    prismaType: "String",
    optional: true,
  },
  "utils.levels.message.content": {
    prismaField: "levelsMessageContent",
    prismaType: "Json",
    default: '"{}"',
  },
  "utils.levels.message.delete": {
    prismaField: "levelsMessageDelete",
    prismaType: "Int",
    default: "15",
  },

  // Find Team
  "utils.find_team.enabled": {
    prismaField: "findTeamEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.find_team.channel": {
    prismaField: "findTeamChannel",
    prismaType: "String",
    optional: true,
  },
  "utils.find_team.send_channel": {
    prismaField: "findTeamSendChannel",
    prismaType: "String",
    optional: true,
  },
  "utils.find_team.select_placeholder": {
    prismaField: "findTeamSelectPlaceholder",
    prismaType: "String",
    optional: true,
  },
  "utils.find_team.embed": {
    prismaField: "findTeamEmbed",
    prismaType: "Json",
    default:
      '"{\\"title\\":null,\\"description\\":null,\\"color\\":null,\\"thumbnail\\":null,\\"image\\":null,\\"footer\\":null}"',
  },
  "utils.find_team.games": {
    prismaField: "findTeamGames",
    prismaType: "Json",
    default: '"[]"',
  },

  // Server banners
  "utils.banners.enabled": {
    prismaField: "bannerEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "utils.banners.interval": {
    prismaField: "bannerInterval",
    prismaType: "Int",
    default: "30",
  },
  "utils.banners.activity_window": {
    prismaField: "bannerActivityWindow",
    prismaType: "Int",
    default: "60",
  },
  "utils.banners.active": {
    prismaField: "bannerActive",
    prismaType: "String",
    optional: true,
  },
  "utils.banners.items": {
    prismaField: "bannerItems",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.banners.status": {
    prismaField: "bannerStatus",
    prismaType: "Json",
    default: '"{}"',
  },
  "utils.banners.refresh_request": {
    prismaField: "bannerRefreshRequest",
    prismaType: "String",
    optional: true,
  },

  // Components - custom components stored as PostgreSQL JSON columns
  "utils.components.modals": {
    prismaField: "componentsModals",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.components.embed": {
    prismaField: "componentsEmbeds",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.components.buttons": {
    prismaField: "componentsButtons",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.components.selectMenus": {
    prismaField: "componentsSelectMenus",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.components.scenarios": {
    prismaField: "componentsScenarios",
    prismaType: "Json",
    default: '"[]"',
  },
  "utils.components.layouts": {
    prismaField: "componentsLayouts",
    prismaType: "Json",
    default: '"[]"',
  },

  // Giveaways
  "utils.giveaways": {
    prismaField: "giveaways",
    prismaType: "Json",
    default: '"[]"',
  },

  // Economy
  "economy.currency.emoji": {
    prismaField: "currencyEmoji",
    prismaType: "String",
    optional: true,
  },
  "economy.currency.id": {
    prismaField: "currencyId",
    prismaType: "String",
    optional: true,
  },
  "economy.shop.roles": {
    prismaField: "shopRoles",
    prismaType: "Json",
    default: '"[]"',
  },

  // Economy Income
  "economy.income.work.enabled": {
    prismaField: "workEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.work.cooldown": {
    prismaField: "workCooldown",
    prismaType: "Int",
    default: "1800",
  },
  "economy.income.work.min": {
    prismaField: "workMin",
    prismaType: "Int",
    default: "100",
  },
  "economy.income.work.max": {
    prismaField: "workMax",
    prismaType: "Int",
    default: "500",
  },
  "economy.income.timely.enabled": {
    prismaField: "timelyEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.timely.amount": {
    prismaField: "timelyAmount",
    prismaType: "Int",
    default: "400",
  },
  "economy.income.daily.enabled": {
    prismaField: "dailyEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.daily.amount": {
    prismaField: "dailyAmount",
    prismaType: "Int",
    default: "800",
  },
  "economy.income.weekly.enabled": {
    prismaField: "weeklyEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.weekly.amount": {
    prismaField: "weeklyAmount",
    prismaType: "Int",
    default: "3000",
  },
  "economy.income.level_up.enabled": {
    prismaField: "levelUpEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.level_up.amount": {
    prismaField: "levelUpAmount",
    prismaType: "Int",
    default: "250",
  },
  "economy.income.bump.enabled": {
    prismaField: "bumpEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.bump.amount": {
    prismaField: "bumpAmount",
    prismaType: "Int",
    default: "350",
  },
  "economy.income.rob.enabled": {
    prismaField: "robEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.rob.cooldown": {
    prismaField: "robCooldown",
    prismaType: "Int",
    default: "3600",
  },
  "economy.income.rob.income": {
    prismaField: "robIncome",
    prismaType: "Json",
    default: '"{\\"min\\":100,\\"max\\":500,\\"type\\":\\"fixed\\"}"',
  },
  "economy.income.slots.enabled": {
    prismaField: "slotsEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "economy.income.slots.min_bet": {
    prismaField: "slotsMinBet",
    prismaType: "Int",
    default: "10",
  },
  "economy.income.slots.max_bet": {
    prismaField: "slotsMaxBet",
    prismaType: "Int",
    default: "1000",
  },
  "economy.income.slots.cooldown": {
    prismaField: "slotsCooldown",
    prismaType: "Int",
    default: "5",
  },
  "economy.income.rob.punishment": {
    prismaField: "robPunishment",
    prismaType: "Json",
    default: '"{\\"min\\":10,\\"max\\":50,\\"type\\":\\"fixed\\",\\"fail_chance\\":25}"',
  },

  // Moderation
  "moderation.moderation_roles": {
    prismaField: "moderationRoles",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.log_channel": {
    prismaField: "modLogChannel",
    prismaType: "String",
    optional: true,
  },
  "moderation.dm_notify": {
    prismaField: "modDmNotify",
    prismaType: "Boolean",
    default: "true",
  },
  "moderation.warn_expiry": {
    prismaField: "modWarnExpiry",
    prismaType: "Int",
    default: "0",
  },
  "moderation.warn_thresholds": {
    prismaField: "modWarnThresholds",
    prismaType: "Json",
    default: '"[]"',
  },

  // Moderation - Forms (reports & appeals)
  "moderation.forms.report": {
    prismaField: "modReportForm",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"channel\\":null,\\"cooldown\\":600,\\"max_pending\\":3,\\"allow_anonymous\\":false,\\"require_target\\":true,\\"allow_banned\\":false,\\"fields\\":[],\\"success_message\\":null,\\"approve_message\\":null,\\"reject_message\\":null}"',
  },
  "moderation.forms.appeal": {
    prismaField: "modAppealForm",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"channel\\":null,\\"cooldown\\":86400,\\"max_pending\\":1,\\"allow_anonymous\\":false,\\"require_target\\":false,\\"allow_banned\\":true,\\"fields\\":[],\\"success_message\\":null,\\"approve_message\\":null,\\"reject_message\\":null}"',
  },

  // Sequences for per-guild incrementing numbers
  "moderation.sequences.case": {
    prismaField: "modCaseSeq",
    prismaType: "Int",
    default: "0",
  },
  "moderation.sequences.report": {
    prismaField: "modReportSeq",
    prismaType: "Int",
    default: "0",
  },
  "moderation.sequences.appeal": {
    prismaField: "modAppealSeq",
    prismaType: "Int",
    default: "0",
  },

  // Auto Moderation - Invites
  "moderation.auto_moderation.invite.enabled": {
    prismaField: "inviteEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.invite.ignore_channels": {
    prismaField: "inviteIgnoreChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.auto_moderation.invite.ignore_roles": {
    prismaField: "inviteIgnoreRoles",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.auto_moderation.invite.delete_message": {
    prismaField: "inviteDeleteMessage",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.invite.moderation_immune": {
    prismaField: "inviteModerationImmune",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.invite.punishment": {
    prismaField: "invitePunishment",
    prismaType: "Json",
    default: '"{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"}"',
  },

  // Auto Moderation - Links
  "moderation.auto_moderation.links.enabled": {
    prismaField: "linksEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.links.ignore_channels": {
    prismaField: "linksIgnoreChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.auto_moderation.links.ignore_roles": {
    prismaField: "linksIgnoreRoles",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.auto_moderation.links.ignore_links": {
    prismaField: "linksIgnoreLinks",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "moderation.auto_moderation.links.delete_message": {
    prismaField: "linksDeleteMessage",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.links.moderation_immune": {
    prismaField: "linksModerationImmune",
    prismaType: "Boolean",
    default: "false",
  },
  "moderation.auto_moderation.links.punishment": {
    prismaField: "linksPunishment",
    prismaType: "Json",
    default: '"{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"}"',
  },

  // Auto Moderation - native Discord AutoMod: extra settings for the invite and link rules
  "moderation.auto_moderation.invite.block_message": {
    prismaField: "inviteBlockMessage",
    prismaType: "String",
    optional: true,
  },
  "moderation.auto_moderation.invite.alert_channel": {
    prismaField: "inviteAlertChannel",
    prismaType: "String",
    optional: true,
  },
  "moderation.auto_moderation.links.block_message": {
    prismaField: "linksBlockMessage",
    prismaType: "String",
    optional: true,
  },
  "moderation.auto_moderation.links.alert_channel": {
    prismaField: "linksAlertChannel",
    prismaType: "String",
    optional: true,
  },

  // Auto Moderation - rules that exist only as Discord AutoMod rules (one JSON document each)
  "moderation.auto_moderation.keywords": {
    prismaField: "autoModKeywords",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"ignore_channels\\":[],\\"ignore_roles\\":[],\\"delete_message\\":true,\\"block_message\\":null,\\"alert_channel\\":null,\\"moderation_immune\\":true,\\"punishment\\":{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"},\\"keywords\\":[],\\"regex\\":[],\\"allow\\":[]}"',
  },
  "moderation.auto_moderation.profanity": {
    prismaField: "autoModProfanity",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"ignore_channels\\":[],\\"ignore_roles\\":[],\\"delete_message\\":true,\\"block_message\\":null,\\"alert_channel\\":null,\\"moderation_immune\\":true,\\"punishment\\":{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"},\\"presets\\":[\\"profanity\\",\\"slurs\\"],\\"allow\\":[]}"',
  },
  "moderation.auto_moderation.mention_spam": {
    prismaField: "autoModMentionSpam",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"ignore_channels\\":[],\\"ignore_roles\\":[],\\"delete_message\\":true,\\"block_message\\":null,\\"alert_channel\\":null,\\"moderation_immune\\":true,\\"punishment\\":{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"},\\"limit\\":5,\\"raid_protection\\":true}"',
  },
  "moderation.auto_moderation.spam": {
    prismaField: "autoModSpam",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"ignore_channels\\":[],\\"ignore_roles\\":[],\\"delete_message\\":true,\\"block_message\\":null,\\"alert_channel\\":null,\\"moderation_immune\\":true,\\"punishment\\":{\\"type\\":\\"warn\\",\\"time\\":0,\\"reason\\":\\"Auto moderation\\"}}"',
  },
  // Ids of the Discord AutoMod rules the bot or the dashboard created, by kind
  "moderation.auto_moderation.rules": {
    prismaField: "autoModRules",
    prismaType: "Json",
    default: '"{}"',
  },
  "moderation.anti_scraper": {
    prismaField: "antiScraper",
    prismaType: "Json",
    default:
      '"{\\"enabled\\":false,\\"mode\\":\\"shadow\\",\\"alert_channel\\":null,\\"alert_threshold\\":80,\\"share_to_global\\":false,\\"inactive_after_days\\":7,\\"enabled_at\\":null}"',
  },

  // Audit log
  "audit.enabled": {
    prismaField: "auditEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "audit.channel": {
    prismaField: "auditChannel",
    prismaType: "String",
    optional: true,
  },
  "audit.ignore_channels": {
    prismaField: "auditIgnoreChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "audit.ignore_roles": {
    prismaField: "auditIgnoreRoles",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "audit.ignore_bots": {
    prismaField: "auditIgnoreBots",
    prismaType: "Boolean",
    default: "true",
  },
  "audit.webhook.name": {
    prismaField: "auditWebhookName",
    prismaType: "String",
    optional: true,
  },
  "audit.webhook.avatar": {
    prismaField: "auditWebhookAvatar",
    prismaType: "String",
    optional: true,
  },
  "audit.categories": {
    prismaField: "auditCategories",
    prismaType: "Json",
    default: '"{}"',
  },
  "audit.events": {
    prismaField: "auditEvents",
    prismaType: "Json",
    default: '"{}"',
  },

  // AI chat
  "ai.enabled": {
    prismaField: "aiEnabled",
    prismaType: "Boolean",
    default: "false",
  },
  "ai.channels": {
    prismaField: "aiChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "ai.ignore_channels": {
    prismaField: "aiIgnoreChannels",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "ai.roles_allow": {
    prismaField: "aiRolesAllow",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "ai.roles_deny": {
    prismaField: "aiRolesDeny",
    prismaType: "String",
    isArray: true,
    default: "[]",
  },
  "ai.limits": {
    prismaField: "aiLimits",
    prismaType: "Json",
    default: '"{\\"user_per_minute\\":3,\\"user_per_day\\":40,\\"guild_per_day\\":400}"',
  },
  "ai.options": {
    prismaField: "aiOptions",
    prismaType: "Json",
    default:
      '"{\\"short_term\\":true,\\"long_term\\":true,\\"images\\":true,\\"code\\":true,\\"actions\\":true,\\"moods\\":true}"',
  },

  // Premium
  "premium.enabled": {
    prismaField: "premium",
    prismaType: "Boolean",
    default: "false",
  },
  "premium.until": {
    prismaField: "premiumUntil",
    prismaType: "DateTime",
    optional: true,
  },
  "premium.note": {
    prismaField: "premiumNote",
    prismaType: "String",
    optional: true,
  },

  // Permissions
  "permissions.commands": {
    prismaField: "commandPermissions",
    prismaType: "Json",
    default: '"{}"',
  },
};

/**
 * User schema mapping based on UserSchema interface
 */
const userSchemaMap: Record<string, SchemaField> = {
  // Level (moved back from the MongoDB cache)
  "level.xp": {
    prismaField: "xp",
    prismaType: "Int",
    default: "0",
  },
  "level.total_xp": {
    prismaField: "totalXp",
    prismaType: "Int",
    default: "0",
  },
  "level.level": {
    prismaField: "level",
    prismaType: "Int",
    default: "1",
  },
  "level.voice_time": {
    prismaField: "voiceTime",
    prismaType: "Int",
    default: "0",
  },
  "level.message_count": {
    prismaField: "messageCount",
    prismaType: "Int",
    default: "0",
  },

  // Economy (moved back from the MongoDB cache)
  "economy.balance.wallet": {
    prismaField: "wallet",
    prismaType: "Int",
    default: "0",
  },
  "economy.balance.bank": {
    prismaField: "bank",
    prismaType: "Int",
    default: "0",
  },
  "economy.inventory.custom.roles": {
    prismaField: "customRoles",
    prismaType: "Json",
    default: '"[]"',
  },
  "economy.inventory.custom.items": {
    prismaField: "customItems",
    prismaType: "Json",
    default: '"[]"',
  },
  // Timeouts are stored as DateTime; null means "no cooldown" (0 in the schema)
  "economy.timeout.work": {
    prismaField: "workTimeout",
    prismaType: "DateTime",
    optional: true,
  },
  "economy.timeout.timely": {
    prismaField: "timelyTimeout",
    prismaType: "DateTime",
    optional: true,
  },
  "economy.timeout.daily": {
    prismaField: "dailyTimeout",
    prismaType: "DateTime",
    optional: true,
  },
  "economy.timeout.weekly": {
    prismaField: "weeklyTimeout",
    prismaType: "DateTime",
    optional: true,
  },
  "economy.timeout.slots": {
    prismaField: "slotsTimeout",
    prismaType: "DateTime",
    optional: true,
  },
  "economy.timeout.rob": {
    prismaField: "robTimeout",
    prismaType: "DateTime",
    optional: true,
  },

  // Game state (moved back from the MongoDB cache)
  games: {
    prismaField: "games",
    prismaType: "Json",
    default: '"{}"',
  },

  // Custom Balance
  "custom.balance.number": {
    prismaField: "balanceNumber",
    prismaType: "String",
  },
  "custom.balance.mode": {
    prismaField: "balanceMode",
    prismaType: "Boolean",
    default: "false",
  },
  "custom.balance.solid": {
    prismaField: "balanceSolid",
    prismaType: "Json",
    default:
      '"{\\"bg_color\\":\\"#000000\\",\\"first_component\\":\\"#ffffff\\",\\"second_component\\":\\"#C30F45\\",\\"third_component\\":\\"#422242\\"}"',
  },
  "custom.balance.url": {
    prismaField: "balanceUrl",
    prismaType: "String",
    optional: true,
  },

  // Custom Profile
  "custom.profile.bio": {
    prismaField: "profileBio",
    prismaType: "String",
    default: '""',
  },
  "custom.profile.mode": {
    prismaField: "profileMode",
    prismaType: "Boolean",
    default: "false",
  },
  "custom.profile.solid": {
    prismaField: "profileSolid",
    prismaType: "Json",
    default:
      '"{\\"bg_color\\":\\"#000000\\",\\"first_component\\":\\"#422242\\",\\"second_component\\":\\"#C30F45\\",\\"third_component\\":\\"#422242\\"}"',
  },
  "custom.profile.url": {
    prismaField: "profileUrl",
    prismaType: "String",
    optional: true,
  },
  "custom.profile.dim": {
    prismaField: "profileDim",
    prismaType: "Int",
    default: "30",
  },
  "custom.profile.color": {
    prismaField: "profileColor",
    prismaType: "String",
    optional: true,
  },
  "custom.profile.icons": {
    prismaField: "profileIcons",
    prismaType: "Json",
    default: '"[]"',
  },
  "custom.profile.icons_padding": {
    prismaField: "profileIconsPadding",
    prismaType: "Int",
    default: "10",
  },

  // Custom Rank
  "custom.rank.mode": {
    prismaField: "rankMode",
    prismaType: "Boolean",
    default: "false",
  },
  "custom.rank.solid": {
    prismaField: "rankSolid",
    prismaType: "Json",
    default:
      '"{\\"bg_color\\":\\"#000000\\",\\"first_component\\":\\"#ffffff\\",\\"second_component\\":\\"#C30F45\\",\\"third_component\\":\\"#422242\\"}"',
  },
  "custom.rank.url": {
    prismaField: "rankUrl",
    prismaType: "String",
    optional: true,
  },
  "custom.rank.dim": {
    prismaField: "rankDim",
    prismaType: "Int",
    default: "30",
  },
  "custom.rank.color": {
    prismaField: "rankColor",
    prismaType: "String",
    optional: true,
  },

  // Custom Level Up
  "custom.level_up.mode": {
    prismaField: "levelupMode",
    prismaType: "Boolean",
    default: "false",
  },
  "custom.level_up.solid": {
    prismaField: "levelupSolid",
    prismaType: "Json",
    default:
      '"{\\"bg_color\\":\\"#000000\\",\\"first_component\\":\\"#ffffff\\",\\"second_component\\":\\"#422242\\",\\"third_component\\":\\"#C30F45\\"}"',
  },
  "custom.level_up.url": {
    prismaField: "levelupUrl",
    prismaType: "String",
    optional: true,
  },
  "custom.level_up.dim": {
    prismaField: "levelupDim",
    prismaType: "Int",
    default: "30",
  },

  // Custom Badges
  "custom.badges": {
    prismaField: "customBadges",
    prismaType: "Json",
    default: '"[]"',
  },

  // Presets
  "presets.jtc": {
    prismaField: "jtcPresets",
    prismaType: "Json",
    default: '"[]"',
  },
};

/**
 * Redis-stored paths (not in PostgreSQL)
 *
 * Ephemeral cache paths resolved by TempCache through the Cache helper
 * (guild_temp / user_temp namespaces). They stay in the PathMap for path and
 * type resolution but must not appear in the schema maps above.
 */
const redisPaths: Record<string, string[]> = {
  guild: ["temp.join_to_create.map"],
  user: ["temp.voice_time"],
};

/**
 * Build path hierarchy to support parent paths
 */
function buildPathHierarchy(
  schemaMap: Record<string, SchemaField>,
  schemaName: string,
): PathMapping {
  const hierarchy: PathMapping = {};
  const paths = Object.keys(schemaMap);

  // Get Redis cache paths for this schema
  const cachePaths = redisPaths[schemaName.toLowerCase()] || [];

  // Add all leaf paths
  for (const fullPath of paths) {
    const field = schemaMap[fullPath];
    hierarchy[fullPath] = {
      field: field.prismaField,
    };
  }

  // Add Redis cache paths with empty field (they don't map to PostgreSQL)
  for (const cachePath of cachePaths) {
    hierarchy[cachePath] = {
      field: "", // Redis cache paths don't have PostgreSQL fields
    };
  }

  // Build all parent paths (including intermediate ones)
  const parentPaths = new Map<string, Set<string>>();

  // Include Redis cache paths in the hierarchy building
  const allPaths = [...paths, ...cachePaths];

  for (const fullPath of allPaths) {
    const parts = fullPath.split(".");

    // Build all possible parent paths for this leaf
    for (let i = 1; i < parts.length; i++) {
      const parentPath = parts.slice(0, i).join(".");
      const childKey = parts[i]; // The immediate child key

      if (!parentPaths.has(parentPath)) {
        parentPaths.set(parentPath, new Set());
      }
      parentPaths.get(parentPath)!.add(childKey);
    }
  }

  // Also check if any existing path is a parent of another path (for direct children like utils.giveaways)
  for (const fullPath of allPaths) {
    const parts = fullPath.split(".");
    if (parts.length >= 2) {
      // Check if this path's parent should have it as a direct child
      const parentPath = parts.slice(0, -1).join(".");
      const childKey = parts[parts.length - 1];

      // If the parent path is not a leaf path, add this as a child
      if (!schemaMap[parentPath] && !cachePaths.includes(parentPath)) {
        if (!parentPaths.has(parentPath)) {
          parentPaths.set(parentPath, new Set());
        }
        parentPaths.get(parentPath)!.add(childKey);
      }
    }
  }

  // Add parent paths with their children
  for (const [parentPath, childrenSet] of parentPaths) {
    // Skip if this is a leaf path (already added above)
    if (schemaMap[parentPath] || cachePaths.includes(parentPath)) continue;

    hierarchy[parentPath] = {
      field: "", // Parent paths don't map to a single field
      children: Array.from(childrenSet).sort(),
    };
  }

  return hierarchy;
}

/**
 * Generate mapping file
 */
function generateMapping(
  name: string,
  schemaMap: Record<string, SchemaField>,
  outputPath: string,
): void {
  const hierarchy = buildPathHierarchy(schemaMap, name);

  // Get Redis cache paths for this schema (they shouldn't be in FieldMap)
  const cachePaths = redisPaths[name.toLowerCase()] || [];

  const content = `/**
 * Auto-generated ${name} path mapping
 * DO NOT EDIT MANUALLY - Generated by scripts/generate-schema.ts
 */

export interface PathMap {
  [path: string]: {
    field: string;
    children?: string[];
  };
}

export const ${name}PathMap: PathMap = ${JSON.stringify(hierarchy, null, 2)};

// Note: Redis cache paths (${cachePaths.join(", ")}) are not included in FieldMap
export const ${name}FieldMap: Record<string, string> = ${JSON.stringify(
    Object.fromEntries(Object.entries(schemaMap).map(([path, field]) => [path, field.prismaField])),
    null,
    2,
  )};
`;

  fs.writeFileSync(outputPath, content, "utf-8");
  console.log(`✓ Generated ${name} mapping at ${outputPath}`);
}

/**
 * Main execution
 */
function main(): void {
  console.log("🔧 Generating schema mappings...\n");

  const mappingsDir = path.join(__dirname, "..", "src", "database", "mappings");
  if (!fs.existsSync(mappingsDir)) {
    fs.mkdirSync(mappingsDir, { recursive: true });
  }

  // Generate Guild mapping
  generateMapping("Guild", guildSchemaMap, path.join(mappingsDir, "GuildMapping.ts"));

  // Generate User mapping
  generateMapping("User", userSchemaMap, path.join(mappingsDir, "UserMapping.ts"));

  console.log("\n✅ All mappings generated successfully!");
}

main();

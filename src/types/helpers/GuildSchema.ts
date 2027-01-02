import { EmojiResolvable } from "discord.js";
import {
  EmbedCustom,
  ModalCustom,
  IModalField,
  ButtonCustom,
  SelectMenuCustom,
  ScenarioCustom,
} from "./";
import { SchemaKey, LiteralSchemaKey } from "./SchemaKeys";
import { AutoModerationSettings, ModerationForm, WarnThreshold } from "./ModerationSchema";
import { AuditSettings } from "./AuditSchema";
import { AiSettings, PremiumSettings } from "./AiSchema";
import type { LayoutCustom } from "./Layout";
import type { BannerSettings } from "./Banner";
import type { AntiScraperSettings } from "./AntiScraperSchema";

export interface GuildSchema {
  id: string;
  settings: {
    prefix: string;
    language: string;
    /** `#rrggbb` of the bot's panels, `null` for the default colour. */
    color: string | null;
  };
  utils: {
    join_to_create: {
      enabled: boolean;
      channel: string | null;
      category: string | null;
      default_name: string;
      /**
       * What happens when the owner of a temporary channel joins the lobby again:
       * "return" moves them back to their channel, "new" creates a new one and hands the old one
       * to a random member still in it (or deletes it when it is empty).
       */
      mode: "return" | "new";
    };
    counter: {
      enabled: boolean;
      category: string | null;
      channels: {
        [key: string]: CounterChannel;
      };
    };
    levels: Levels;
    find_team: {
      enabled: boolean;
      channel: string | null;
      send_channel: string | null;
      select_placeholder: string | null;
      embed: {
        title: string | null;
        description: string | null;
        color: string | null;
        thumbnail: string | null;
        image: string | null;
        footer: string | null;
      };
      games: FindTeamGame[];
    };
    banners: BannerSettings;
    components: {
      modals: Array<ModalCustom>;
      embed: Array<EmbedCustom>;
      buttons: Array<ButtonCustom>;
      selectMenus: Array<SelectMenuCustom>;
      scenarios: Array<ScenarioCustom>;
      layouts: Array<LayoutCustom>;
    };
    giveaways: Giveaway[];
  };
  economy: {
    currency: {
      emoji: string | null;
      id: string | null;
    };
    shop: {
      roles: ShopRole[];
    };
    income: {
      work: {
        enabled: boolean;
        cooldown: number;
        min: number;
        max: number;
      };
      timely: {
        enabled: boolean;
        amount: number;
      };
      daily: {
        enabled: boolean;
        amount: number;
      };
      weekly: {
        enabled: boolean;
        amount: number;
      };
      level_up: {
        enabled: boolean;
        amount: number;
      };
      bump: {
        enabled: boolean;
        amount: number;
      };
      rob: {
        enabled: boolean;
        cooldown: number;
        income: {
          min: number;
          max: number;
          type: "percentage" | "fixed";
        };
        punishment: {
          min: number;
          max: number;
          type: "percentage" | "fixed";
          fail_chance: number;
        };
      };
      /** Slot machine on the website, virtual currency only. */
      slots: {
        enabled: boolean;
        min_bet: number;
        max_bet: number;
        /** Seconds between two spins of the same member. */
        cooldown: number;
      };
    };
  };
  moderation: {
    moderation_roles: string[];
    log_channel: string | null;
    dm_notify: boolean;
    /** Days after which a warn stops counting towards escalation. `0` disables expiry. */
    warn_expiry: number;
    warn_thresholds: WarnThreshold[];
    /** Per-guild counters that allocate consecutive case/report/appeal numbers. */
    sequences: {
      case: number;
      report: number;
      appeal: number;
    };
    forms: {
      report: ModerationForm;
      appeal: ModerationForm;
    };
    auto_moderation: AutoModerationSettings;
    /** Self-bot detection, see `docs/ANTI_SCRAPER.md`. */
    anti_scraper: AntiScraperSettings;
  };
  audit: AuditSettings;
  ai: AiSettings;
  premium: PremiumSettings;
  permissions: {
    commands: {
      [key: string]: CommandPermission;
    };
  };
}

export interface GuildCache {
  temp: {
    join_to_create: {
      map: Map<
        string,
        {
          channel: string;
          owner: string;
        }
      >;
    };
  };
}

interface Giveaway {
  id: string;
  winners: number;
  prize: string;
  ends: number;
  channel: string;
}

export interface CommandPermission {
  name: string;
  roles: Array<{ id: string; type: "deny" | "allow" }>;
  permission: bigint | null;
}

interface ShopRole {
  role: string;
  price: number;
  discount: {
    amount: number;
    starts_at: number | null;
    expires_at: number | null;
  };
}

interface CounterChannel {
  type: string;
  channel: string;
  name: string;
}

interface FindTeamGame {
  id: string;
  name: string;
  emoji: EmojiResolvable;
  role: string | null;
  modal: {
    title: string;
    fields: IModalField[];
  };
}

/**
 * What a level-up announcement looks like. It is stored as JSON and older servers have only some
 * of the keys (or `{}`), so read it through `normalizeLevelMessage`.
 */
export interface LevelMessageContent {
  /** Plain message text. Placeholders such as `{user.mention}` and `{level}` are filled in. */
  text: string | null;
  embed: {
    title: string | null;
    description: string | null;
    color: string | null;
    thumbnail: string | null;
    image: string | null;
    footer: string | null;
  };
  /** Attach the level-up picture (the card). */
  card: boolean;
  /** Post as a reply to the message that levelled the member up. */
  reply: boolean;
}

export interface Levels {
  enabled: boolean;
  ignore_channels: string[];
  ignore_roles: string[];
  level_roles: {
    [key: number]: string;
  };
  message: {
    enabled: boolean;
    channel: string | null;
    content: LevelMessageContent;
    /** Seconds until the announcement is deleted; 0 keeps it. */
    delete: number;
  };
}

export type GuildSchemaKey = SchemaKey<GuildSchema>;
export type LiteralGuildSchemaKey = LiteralSchemaKey<GuildSchema>;
export type GuildCacheKey = SchemaKey<GuildCache>;
export type LiteralGuildCacheKey = LiteralSchemaKey<GuildCache>;
export type { FindTeamGame };

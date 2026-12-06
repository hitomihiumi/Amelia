import { Client, ChatInputCommandInteraction, Message, InteractionContextType } from "discord.js";
import * as _options from "./Options";
import { LocalizationMap } from "discord-api-types/v10";

export interface Command {
  name: string;
  category: string;
  aliases: string[];
  cooldown: number;
  description: string;
  permissions?: {
    user?: bigint;
    bot: bigint[];
  };
  allowedUsers: string[];
  minArgs?: number;
  maxArgs?: number;
  run: (client: Client, message: Message, args: string[]) => void;
}

export interface SlashCommand {
  name: string;
  description: string;
  cooldown: number;
  permissions: {
    user?: bigint;
    bot: bigint[];
  };
  locale?: LocalizationMap;
  options: Array<
    | _options.IntegerOption
    | _options.StringChoiceOption
    | _options.MemberOption
    | _options.StringOption
    | _options.ChannelOption
    | _options.NumberOption
    | _options.BooleanOption
    | _options.RoleOption
    | _options.UserOption
    | _options.AttachmentOption
  >;
  context?: InteractionContextType[];
  /**
   * Name of the category folder the command was loaded from (set by the loader). Command
   * permissions configured for the category in the dashboard apply to the command too, unless
   * the command has its own entry.
   */
  category?: string;
  /** Default member permission of the category (set by the loader for standalone categories). */
  categoryPermission?: bigint | null;
  run: (client: Client, interaction: ChatInputCommandInteraction) => void;
}

export interface Manifest {
  name: string;
  description: string;
  locale?: LocalizationMap;
  permissions: {
    user?: bigint;
  };
  commands: {
    [key: string]: SlashCommand;
  };
  context: InteractionContextType[];
  /**
   * Register every command of the folder as its own top-level slash command (`/ban`) instead of
   * a subcommand of the category (`/mod ban`). The commands inherit the category's default
   * member permission and contexts unless they set their own.
   */
  standalone?: boolean;
}

export type AnySlash = SlashCommand | Manifest;

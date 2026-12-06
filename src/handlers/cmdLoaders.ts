import { Manifest, SlashCommand } from "../types/helpers";
import { Client, SlashCommandBuilder, SlashCommandSubcommandBuilder } from "discord.js";
import { lstatSync, readdirSync } from "node:fs";
import path from "node:path";

function groupCommandLoad(manifest: Manifest, dir: string) {
  let command = new SlashCommandBuilder()
    .setName(`${manifest.name}`)
    .setDescription(`${manifest.description}`);
  if (manifest.locale) {
    command.setDescriptionLocalizations(manifest.locale);
  }
  if (manifest.permissions) {
    command.setDefaultMemberPermissions(manifest.permissions.user);
  }
  if (manifest.context) {
    command.setContexts(...manifest.context);
  }

  readdirSync(`${process.cwd()}/dist/slash/${dir}/`).forEach((file) => {
    if (
      file.endsWith(".js") &&
      !lstatSync(`${process.cwd()}/dist/slash/${dir}/${file}`).isDirectory() &&
      file !== "manifest.js"
    ) {
      const pull = require(`${process.cwd()}/dist/slash/${dir}/${file}`) as SlashCommand;

      if (!pull.name || !pull.description) {
        console.log(`Error loading ${dir}/${file}`.bgRed);
        return;
      }

      pull.category = manifest.name;
      manifest.commands[pull.name] = pull;

      command.addSubcommand((sub) => {
        sub.setName(pull.name).setDescription(pull.description);
        if (pull.locale) {
          sub.setDescriptionLocalizations(pull.locale);
        }

        optionsLoad(pull, sub, dir);

        return sub;
      });
    }
  });

  return { command, manifest };
}

/**
 * The commands of a `standalone` category: each file becomes its own top-level slash command,
 * with its own default member permission (the category's when it names none) and the category's
 * contexts.
 */
function standaloneCommandsLoad(manifest: Manifest, dir: string) {
  const loaded: { pull: SlashCommand; slashCommand: SlashCommandBuilder }[] = [];
  const folder = path.resolve(__dirname, `./../slash/${dir}`);

  for (const file of readdirSync(folder)) {
    if (
      !file.endsWith(".js") ||
      file === "manifest.js" ||
      lstatSync(path.join(folder, file)).isDirectory()
    ) {
      continue;
    }

    const pull = require(path.join(folder, file)) as SlashCommand;
    if (!pull.name || !pull.description) {
      console.log(`Error loading ${dir}/${file}`.bgRed);
      continue;
    }

    pull.category = manifest.name;
    pull.categoryPermission = manifest.permissions?.user ?? null;
    if (manifest.permissions?.user && !pull.permissions?.user) {
      pull.permissions = { bot: pull.permissions?.bot ?? [], user: manifest.permissions.user };
    }
    if (!pull.context && manifest.context) pull.context = manifest.context;

    const { slashCommand } = commandLoad(pull, `${dir}/${file}`);
    loaded.push({ pull, slashCommand });
  }

  return loaded;
}

function commandLoad(pull: SlashCommand, dir: string) {
  let slashCommand = new SlashCommandBuilder().setName(pull.name).setDescription(pull.description);
  if (pull.locale) {
    slashCommand.setDescriptionLocalizations(pull.locale);
  }
  if (pull.permissions?.user) {
    slashCommand.setDefaultMemberPermissions(pull.permissions.user);
  }
  if (pull.context) {
    slashCommand.setContexts(...pull.context);
  }

  optionsLoad(pull, slashCommand, dir);

  return { slashCommand };
}

function optionsLoad(
  pull: SlashCommand,
  slashCommand: SlashCommandBuilder | SlashCommandSubcommandBuilder,
  dir: string,
) {
  for (const option of pull.options) {
    const data = option;

    switch (data.type) {
      case "STRING":
        slashCommand.addStringOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "INTEGER":
        slashCommand.addIntegerOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local)
            .setMinValue(data.min)
            .setMaxValue(data.max),
        );
        break;
      case "BOOLEAN":
        slashCommand.addBooleanOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "USER":
        slashCommand.addUserOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "MEMBER":
        slashCommand.addUserOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "CHANNEL":
        slashCommand.addChannelOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "ROLE":
        slashCommand.addRoleOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "NUMBER":
        slashCommand.addNumberOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local)
            .setMinValue(data.min)
            .setMaxValue(data.max),
        );
        break;
      case "ATTACHMENT":
        slashCommand.addAttachmentOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local),
        );
        break;
      case "STRING_CHOICE":
        slashCommand.addStringOption((opt) =>
          opt
            .setName(data.name)
            .setDescription(data.description)
            .setRequired(data.required)
            .setDescriptionLocalizations(data.local)
            .addChoices(data.choices),
        );
        break;
      default:
        console.log(`Error loading ${dir}`.bgRed);
        break;
    }
  }
}

export function commandLoader(client: Client) {
  return {
    load(commands: any[]) {
      readdirSync(path.resolve(__dirname, "./../slash")).forEach((dir) => {
        if (lstatSync(path.resolve(__dirname, `./../slash/${dir}`)).isDirectory()) {
          const man = require(path.resolve(__dirname, `./../slash/${dir}/manifest.js`)) as {
            manifest: Manifest;
          };

          if (!man.manifest) {
            console.log(`Error loading manifest in ${dir}`.bgRed);
            return;
          }

          if (man.manifest.standalone) {
            for (const { pull, slashCommand } of standaloneCommandsLoad(man.manifest, dir)) {
              if (client.holder.cmds.slashCommands.has(pull.name)) {
                console.log(`Duplicate slash command name "${pull.name}" in ${dir}`.bgRed);
                continue;
              }
              commands.push(slashCommand.toJSON());
              client.holder.cmds.slashCommands.set(pull.name, pull);
            }
            return;
          }

          const { command, manifest } = groupCommandLoad(man.manifest, dir);

          client.holder.cmds.slashCommands.set(`${manifest.name}`, manifest);
          commands.push(command.toJSON());
        } else if (dir.endsWith(".js")) {
          const pull = require(path.resolve(__dirname, `./../slash/${dir}`)) as SlashCommand;

          if (!pull.name || !pull.description) {
            console.log(`Error loading ${dir}`.bgRed);
            return;
          }

          const { slashCommand } = commandLoad(pull, dir);

          commands.push(slashCommand.toJSON());
          client.holder.cmds.slashCommands.set(`${pull.name}`, pull);
        }
      });
      return commands;
    },
    reload(relativePath: string, cmdFile: string) {
      const fullPath = path.resolve(relativePath, cmdFile);
      delete require.cache[require.resolve(fullPath)];

      if (lstatSync(relativePath).isDirectory()) {
        const pull = require(`${relativePath}/manifest.js`) as { manifest: Manifest };

        if (pull.manifest.standalone) {
          for (const { pull: command } of standaloneCommandsLoad(
            pull.manifest,
            path.basename(relativePath),
          )) {
            client.holder.cmds.slashCommands.set(command.name, command);
          }
          return true;
        }

        const { command, manifest } = groupCommandLoad(pull.manifest, path.basename(relativePath));

        client.holder.cmds.slashCommands.set(`${manifest.name}`, manifest);
      } else {
        const pull = require(`${relativePath}/${cmdFile}`) as SlashCommand;

        client.holder.cmds.slashCommands.set(`${pull.name}`, pull);
      }
      return true;
    },
  };
}

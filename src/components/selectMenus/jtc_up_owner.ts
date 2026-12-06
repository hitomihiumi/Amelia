import { SelectMenu } from "../../types/helpers";
import { Guild } from "../../helpers";
import { GuildMember, PermissionsBitField, UserSelectMenuInteraction } from "discord.js";
import { t } from "../../i18n/helpers";
import { MessageFlags } from "discord-api-types/v10";
import { isTempChannelOwner } from "../../helpers/jtcPresets";
import {
  readTempMap,
  transferTempChannel,
  withJtcLock,
  writeTempMap,
} from "../../helpers/jtcState";

module.exports = {
  customId: "I_jtc:owner_select",
  permissions: {
    bot: [PermissionsBitField.Flags.ManageChannels],
  },
  run: async (client, interaction: UserSelectMenuInteraction) => {
    if (!interaction.guild) return;
    if (!(interaction.member instanceof GuildMember)) return;
    if (!interaction.member.voice) return;
    if (!interaction.member.voice.channel) return;
    let guild = new Guild(client, interaction.guild);
    const lang = await guild.get("settings.language");

    let member = interaction.values[0];

    let channel = interaction.member.voice.channel;

    if (member === interaction.user.id)
      return interaction.reply({
        content: t(client, lang, "functions.join_to_create.errors.yourself"),
        flags: MessageFlags.Ephemeral,
      });

    const transferred = await withJtcLock(interaction.guild.id, async () => {
      const map = await readTempMap(guild);
      if (!isTempChannelOwner(map, channel.id, interaction.user.id)) return false;
      await transferTempChannel(map, channel, interaction.user.id, member);
      await writeTempMap(guild, map);
      return true;
    });

    if (!transferred) {
      return interaction.reply({
        content: t(client, lang, "functions.join_to_create.errors.not_owner"),
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.reply({
      content: t(client, lang, "functions.join_to_create.msg.owner", `<@${member}>`),
      flags: MessageFlags.Ephemeral,
    });
  },
} as SelectMenu;

import {
  Client,
  VoiceChannel,
  ChannelType,
  PermissionFlagsBits,
  VoiceState,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  MessageActionRowComponentBuilder,
} from "discord.js";
import { Guild } from "../helpers";
import { User } from "../helpers";
import { sanitizePresets } from "../helpers/jtcPresets";
import { buildPresetSelectRow } from "../helpers/jtcPresetsUi";
import {
  TempChannelMap,
  deleteTempChannel,
  humanMembers,
  isOrphanTempChannel,
  normalizeJtcMode,
  ownedRecords,
  pickRandomMember,
  readTempMap,
  transferTempChannel,
  withJtcLock,
  writeTempMap,
} from "../helpers/jtcState";
import { t } from "../i18n/helpers";
import { loadPanelColor, panelColor } from "../helpers/panelColor";

module.exports = async (client: Client) => {
  client.on("voiceStateUpdate", async (oldState, newState) => {
    if (!newState.guild) return;
    // Mute, deafen, stream... changes do not move anyone
    if (oldState.channelId === newState.channelId) return;

    const guild = new Guild(client, newState.guild);
    try {
      // One event at a time per server: see `withJtcLock` for the race this prevents
      await withJtcLock(newState.guild.id, () =>
        handleVoiceMove(client, guild, oldState, newState),
      );
    } catch (error) {
      console.error("[JTC] Error in voiceStateUpdate:", error);
    }
  });

  // A temporary channel deleted by hand must not stay in the map
  client.on("channelDelete", async (channel) => {
    if (!("guild" in channel) || !channel.guild) return;
    const guild = new Guild(client, channel.guild);
    try {
      await withJtcLock(channel.guild.id, async () => {
        const map = await readTempMap(guild);
        if (!map.has(channel.id)) return;
        map.delete(channel.id);
        await writeTempMap(guild, map);
      });
    } catch (error) {
      console.error("[JTC] Error in channelDelete:", error);
    }
  });
};

async function handleVoiceMove(
  client: Client,
  guild: Guild,
  oldState: VoiceState,
  newState: VoiceState,
) {
  const map = await readTempMap(guild);
  let changed = await cleanupStaleChannels(guild, map);

  const oldID = oldState.channelId ?? undefined;
  const newID = newState.channelId ?? undefined;
  const settings = await guild.get("utils.join_to_create");
  const lobbyId = settings?.channel ?? null;
  const member = newState.member;

  // Leaving a channel: a temporary channel nobody is left in goes away
  if (oldID && oldID !== lobbyId) {
    if (map.has(oldID)) {
      const channel = guild.guild.channels.cache.get(oldID) as VoiceChannel | undefined;
      if (!channel || humanMembers(channel).length === 0) {
        if (await deleteTempChannel(guild, map, oldID, "Temporary voice channel is empty")) {
          changed = true;
        }
      }
    } else if (oldState.channel && oldState.channel.isVoiceBased()) {
      // A temporary channel the map lost (older versions could lose records): still clean it up
      const channel = oldState.channel;
      if (
        humanMembers(channel).length === 0 &&
        (await isOrphanTempChannel(client, channel, lobbyId, settings?.category ?? null))
      ) {
        await channel.delete("Empty temporary voice channel (not tracked)").catch((error) => {
          console.error(`[JTC] Failed to delete untracked channel ${channel.id}:`, error);
        });
      }
    }
  }

  if (newID && newID === lobbyId && member && settings?.enabled !== false) {
    const mode = normalizeJtcMode(settings?.mode);
    const owned = ownedRecords(map, member.id).filter(([key]) =>
      guild.guild.channels.cache.has(map.get(key)!.channel),
    );

    if (mode === "return" && owned.length > 0) {
      // Back to the channel they own (the one they came from, if it is one of them)
      const [, record] = owned.find(([key]) => key === oldID) ?? owned[0];
      try {
        await member.voice.setChannel(record.channel);
        if (changed) await writeTempMap(guild, map);
        return;
      } catch (error) {
        console.error("[JTC] Failed to move the owner back to their channel:", error);
      }
    }

    if (mode === "new") {
      changed = (await releaseOwnedChannels(client, guild, map, member.id, owned)) || changed;
    }

    await createChannel(client, guild, newState, map);
    return;
  }

  if (changed) await writeTempMap(guild, map);
}

/**
 * "New channel" mode: the channels the member owned are let go before they get a new one.
 * An empty one is deleted, an occupied one goes to a random member who is still in it.
 */
async function releaseOwnedChannels(
  client: Client,
  guild: Guild,
  map: TempChannelMap,
  ownerId: string,
  owned: [string, { channel: string; owner: string }][],
): Promise<boolean> {
  let changed = false;
  const lang = await guild.get("settings.language");

  for (const [key, record] of owned) {
    const channel = guild.guild.channels.cache.get(record.channel) as VoiceChannel | undefined;
    if (!channel) {
      map.delete(key);
      changed = true;
      continue;
    }

    const heir = pickRandomMember(channel, ownerId);
    if (!heir) {
      if (await deleteTempChannel(guild, map, key, "Owner created a new temporary channel")) {
        changed = true;
      }
      continue;
    }

    try {
      if (key !== channel.id) map.delete(key);
      await transferTempChannel(map, channel, ownerId, heir.id);
      changed = true;
      await channel
        .send({
          content: t(
            client,
            lang,
            "functions.join_to_create.msg.auto_owner",
            `<@${ownerId}>`,
            `<@${heir.id}>`,
          ),
          allowedMentions: { users: [heir.id] },
        })
        .catch(() => undefined);
    } catch (error) {
      console.error(`[JTC] Failed to hand channel ${channel.id} over:`, error);
    }
  }

  return changed;
}

/** Drop records of channels that no longer exist and delete temporary channels left empty. */
async function cleanupStaleChannels(guild: Guild, map: TempChannelMap): Promise<boolean> {
  let changed = false;

  for (const [key, data] of [...map.entries()]) {
    const channel = guild.guild.channels.cache.get(data.channel);

    if (!channel || !channel.isVoiceBased()) {
      map.delete(key);
      changed = true;
      continue;
    }

    if (humanMembers(channel).length === 0) {
      if (await deleteTempChannel(guild, map, key, "Empty temporary voice channel cleanup")) {
        changed = true;
      }
    }
  }

  return changed;
}

async function createChannel(
  client: Client,
  guild: Guild,
  newState: VoiceState,
  map: TempChannelMap,
) {
  const member = newState.member;
  if (!member || !newState.channelId) {
    await writeTempMap(guild, map);
    return;
  }

  const lang = await guild.get("settings.language");

  let channel: VoiceChannel;
  try {
    channel = await newState.guild.channels.create({
      name: client.holder.utils.reVar(
        await guild.get("utils.join_to_create.default_name"),
        member.displayName,
      ),
      type: ChannelType.GuildVoice,
      parent: await guild.get("utils.join_to_create.category"),
      permissionOverwrites: [
        {
          id: newState.guild.id,
          deny: [],
        },
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.MoveMembers,
            PermissionFlagsBits.MuteMembers,
            PermissionFlagsBits.DeafenMembers,
          ],
        },
      ],
    });
  } catch (error) {
    console.error("[JTC] Failed to create temporary voice channel:", error);
    await writeTempMap(guild, map);
    return;
  }

  // Record the channel BEFORE moving the member: the move fires its own voice event, which must
  // already know that this channel is temporary
  map.set(channel.id, { channel: channel.id, owner: member.id });
  await writeTempMap(guild, map);

  try {
    await member.voice.setChannel(channel);
  } catch (error) {
    console.error("[JTC] Failed to move user to new channel:", error);
    await deleteTempChannel(guild, map, channel.id, "Failed to move user to channel");
    await writeTempMap(guild, map);
    return;
  }

  await sendControlMessage(client, guild, lang, channel, member);
}

async function sendControlMessage(
  client: Client,
  guild: Guild,
  lang: string,
  channel: VoiceChannel,
  member: NonNullable<VoiceState["member"]>,
) {
  const user = new User(client, member.user, guild.guild);
  // Presets are read once here; the preset handlers always re-read them from the database.
  let presets: ReturnType<typeof sanitizePresets> = [];
  try {
    presets = sanitizePresets(await user.get("presets.jtc"));
  } catch (error) {
    console.error("[JTC] Failed to read presets:", error);
  }

  try {
    await loadPanelColor(guild.guild.id);
    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(panelColor(client, guild.guild.id))
          .setTitle(t(client, lang, "functions.join_to_create.embed.title"))
          .setDescription(t(client, lang, "functions.join_to_create.embed.description")),
      ],
      components: [
        new ActionRowBuilder<MessageActionRowComponentBuilder>().setComponents(
          new StringSelectMenuBuilder()
            .setCustomId("I_jtc:up_select")
            .setPlaceholder(t(client, lang, "functions.join_to_create.up_select.placeholder"))
            .setMaxValues(1)
            .setOptions(
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738398347407540")
                .setValue("rename")
                .setLabel(
                  t(client, lang, "functions.join_to_create.up_select.options.rename.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.up_select.options.rename.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738390948663306")
                .setValue("bitrate")
                .setLabel(
                  t(client, lang, "functions.join_to_create.up_select.options.bitrate.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.up_select.options.bitrate.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738394513801327")
                .setValue("limit")
                .setLabel(t(client, lang, "functions.join_to_create.up_select.options.limit.label"))
                .setDescription(
                  t(client, lang, "functions.join_to_create.up_select.options.limit.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738393591066724")
                .setValue("owner")
                .setLabel(t(client, lang, "functions.join_to_create.up_select.options.owner.label"))
                .setDescription(
                  t(client, lang, "functions.join_to_create.up_select.options.owner.description"),
                ),
            ),
        ),
        new ActionRowBuilder<MessageActionRowComponentBuilder>().setComponents(
          new StringSelectMenuBuilder()
            .setCustomId("I_jtc:down_select")
            .setPlaceholder(t(client, lang, "functions.join_to_create.down_select.placeholder"))
            .setMaxValues(1)
            .setOptions(
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738399828000879")
                .setValue("open")
                .setLabel(
                  t(client, lang, "functions.join_to_create.down_select.options.open.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.down_select.options.open.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738396061503548")
                .setValue("close")
                .setLabel(
                  t(client, lang, "functions.join_to_create.down_select.options.close.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.down_select.options.close.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738402130677910")
                .setValue("add")
                .setLabel(t(client, lang, "functions.join_to_create.down_select.options.add.label"))
                .setDescription(
                  t(client, lang, "functions.join_to_create.down_select.options.add.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194738403409932328")
                .setValue("remove")
                .setLabel(
                  t(client, lang, "functions.join_to_create.down_select.options.remove.label"),
                )
                .setDescription(
                  t(
                    client,
                    lang,
                    "functions.join_to_create.down_select.options.remove.description",
                  ),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194761795760554074")
                .setValue("show")
                .setLabel(
                  t(client, lang, "functions.join_to_create.down_select.options.show.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.down_select.options.show.description"),
                ),
              new StringSelectMenuOptionBuilder()
                .setEmoji("1194761783043440720")
                .setValue("hide")
                .setLabel(
                  t(client, lang, "functions.join_to_create.down_select.options.hide.label"),
                )
                .setDescription(
                  t(client, lang, "functions.join_to_create.down_select.options.hide.description"),
                ),
            ),
        ),
        buildPresetSelectRow(client, lang, presets),
      ],
    });
  } catch (error) {
    console.error("[JTC] Failed to send control message to channel:", error);
  }
}

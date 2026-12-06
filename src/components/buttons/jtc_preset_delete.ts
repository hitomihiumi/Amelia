import { Button } from "../../types/helpers";
import { ButtonInteraction, Client } from "discord.js";
import { startPresetDelete } from "../../helpers/jtcPresetActions";
import { JTC_PRESET_DELETE_ID } from "../../helpers/jtcPresetsUi";

/**
 * "Delete preset" button of control messages posted before the action moved into the preset
 * select. New messages offer it as an option of that select.
 */
module.exports = {
  customId: JTC_PRESET_DELETE_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    await startPresetDelete(client, interaction);
  },
} as Button;

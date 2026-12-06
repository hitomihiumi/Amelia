import { Button } from "../../types/helpers";
import { ButtonInteraction, Client } from "discord.js";
import { startPresetSave } from "../../helpers/jtcPresetActions";
import { JTC_PRESET_SAVE_ID } from "../../helpers/jtcPresetsUi";

/**
 * "Save current settings" button of control messages posted before the action moved into the
 * preset select. New messages offer it as an option of that select.
 */
module.exports = {
  customId: JTC_PRESET_SAVE_ID,
  run: async (client: Client, interaction: ButtonInteraction) => {
    await startPresetSave(client, interaction);
  },
} as Button;

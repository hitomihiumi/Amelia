import {
  ScenarioCustom,
  ScenarioStep,
  ScenarioAction,
  ScenarioCondition,
  SCENARIO_LIMITS,
  EmbedCustom,
  ModalCustom,
  ButtonCustom,
  SelectMenuCustom,
  LayoutCustom,
} from "../../types/helpers";
import {
  Client,
  ButtonInteraction,
  StringSelectMenuInteraction,
  ModalSubmitInteraction,
  GuildMember,
  TextChannel,
  MessageFlags,
  ChannelType,
  MessageCreateOptions,
  MessageEditOptions,
  InteractionReplyOptions,
  ActionRowBuilder,
  MessageActionRowComponentBuilder,
} from "discord.js";
import { Guild } from "../Guild";
import { findGuildChannel } from "../guildChannel";
import { CustomEmbed } from "./CustomEmbed";
import { buildLayoutPayload, LayoutPayload } from "./CustomLayout";
import { substituteVariables, VariableContext } from "./substitute";
import { t } from "../../i18n/helpers";
import { CustomModal } from "./CustomModal";
import { CustomButton } from "./CustomButton";
import { CustomSelectMenu } from "./CustomSelectMenu";
import { continuationTargets, randomBranchCount } from "./scenarioFlow";

/** Result of one action. `outcome` picks the next step among `step.onOutcome`. */
interface ActionResult {
  success: boolean;
  error?: string;
  outcome?: string;
}

interface ExecutionContext {
  client: Client;
  interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;
  guildWrapper: Guild;
  executionCount: number;
  visitedSteps: Set<string>;
  // Variable context fields
  user?: {
    id: string;
    name: string;
    displayName: string;
    mention: string;
    avatar: string;
  };
  channel?: {
    id: string;
    name: string;
    mention: string;
  };
  guild?: {
    id: string;
    name: string;
    icon: string | null;
  };
  input?: Array<{ value: string; label: string }>;
  selected?: {
    value: string;
    label: string;
  };
  variables?: Record<string, string>;
}

/** Result of resolving `action.layoutId`. */
type LayoutResolution =
  | { status: "none" }
  | { status: "ok"; payload: LayoutPayload }
  | { status: "error"; error: string };

/**
 * `success: false` + `error` is a run that was stopped (a restriction, a step with
 * `stopOnFailure`, ...). `softError` is the first failure of a step that did not stop the run:
 * the run went on, but the user may be left with an unanswered interaction and should be told.
 */
export interface ScenarioRunResult {
  success: boolean;
  error?: string;
  softError?: string;
}

export interface ScenarioRunOptions {
  /**
   * Continue an earlier run at this step instead of starting from the entry step: the interaction
   * is the answer (modal submit, click, selection) to a step that showed a component. Cooldown
   * and use limits were already charged by the run that showed it, so they are skipped.
   */
  startStepId?: string;
  /**
   * With `startStepId`: the run starts from an extra trigger that counts as a new run, so the
   * cooldown and use limits apply and are charged as for the main trigger.
   */
  countsAsRun?: boolean;
}

interface CooldownEntry {
  userId: string;
  scenarioId: string;
  timestamp: number;
  executionCount: number;
}

// In-memory cooldown storage
const cooldownMap = new Map<string, CooldownEntry>();

export class ScenarioRunner {
  private scenario: ScenarioCustom;
  private context: ExecutionContext;
  private softError?: string;

  constructor(scenario: ScenarioCustom, context: ExecutionContext) {
    this.scenario = scenario;
    this.context = context;
  }

  /**
   * Convert ExecutionContext to VariableContext for CustomEmbed
   */
  private toVariableContext(): VariableContext {
    return {
      user: this.context.user,
      channel: this.context.channel,
      guild: this.context.guild,
      input: this.context.input,
      selected: this.context.selected,
      variables: this.context.variables,
    };
  }

  /**
   * Main entry point to run a scenario
   */
  static async run(
    client: Client,
    interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction,
    scenario: ScenarioCustom,
    guildWrapper: Guild,
    options: ScenarioRunOptions = {},
  ): Promise<ScenarioRunResult> {
    // A continuation (or an extra trigger that does not count) belongs to a run already charged
    const isContinuation = options.startStepId !== undefined && !options.countsAsRun;

    // Check if scenario is enabled
    if (!scenario.enabled) {
      return { success: false, error: "Scenario is disabled" };
    }

    const member = interaction.member as GuildMember;
    if (!member) {
      return { success: false, error: "Could not resolve member" };
    }

    // Check role restrictions
    if (scenario.deniedRoles && scenario.deniedRoles.length > 0) {
      if (scenario.deniedRoles.some((roleId) => member.roles.cache.has(roleId))) {
        return { success: false, error: "You don't have permission to use this" };
      }
    }

    if (scenario.allowedRoles && scenario.allowedRoles.length > 0) {
      if (!scenario.allowedRoles.some((roleId) => member.roles.cache.has(roleId))) {
        return { success: false, error: "You don't have permission to use this" };
      }
    }

    // Check channel restrictions
    if (scenario.allowedChannels && scenario.allowedChannels.length > 0) {
      if (!scenario.allowedChannels.includes(interaction.channelId!)) {
        return { success: false, error: "This cannot be used in this channel" };
      }
    }

    // Check cooldown
    const cooldownKey = `${interaction.user.id}:${scenario.id}`;
    const cooldownEntry = cooldownMap.get(cooldownKey);

    if (!isContinuation && cooldownEntry && scenario.cooldown) {
      const timePassed = (Date.now() - cooldownEntry.timestamp) / 1000;
      if (timePassed < scenario.cooldown) {
        const remaining = Math.ceil(scenario.cooldown - timePassed);
        return {
          success: false,
          error: `Please wait ${remaining} seconds before using this again`,
        };
      }
    }

    // Check execution limit
    if (!isContinuation && scenario.maxExecutionsPerUser && scenario.executionPeriod) {
      if (cooldownEntry) {
        const periodPassed = (Date.now() - cooldownEntry.timestamp) / 1000;
        if (periodPassed < scenario.executionPeriod) {
          if (cooldownEntry.executionCount >= scenario.maxExecutionsPerUser) {
            return { success: false, error: "You have reached the maximum number of uses" };
          }
        }
      }
    }

    // Build execution context
    const context: ExecutionContext = {
      client,
      interaction,
      guildWrapper,
      executionCount: 0,
      visitedSteps: new Set(),
      user: {
        id: interaction.user.id,
        name: interaction.user.username,
        displayName: member.displayName,
        mention: `<@${interaction.user.id}>`,
        avatar: interaction.user.displayAvatarURL(),
      },
      channel: interaction.channel
        ? {
            id: interaction.channel.id,
            name: (interaction.channel as TextChannel).name || "DM",
            mention: `<#${interaction.channel.id}>`,
          }
        : undefined,
      guild: interaction.guild
        ? {
            id: interaction.guild.id,
            name: interaction.guild.name,
            icon: interaction.guild.iconURL(),
          }
        : undefined,
      variables: { ...scenario.variables },
    };

    // Add input/selected context based on interaction type
    if (interaction.isModalSubmit()) {
      context.input = [];
      const modals = ((await guildWrapper.get(`utils.components.modals`)) as ModalCustom[]) ?? [];
      const modal = modals.find((m) => m.id === interaction.customId);
      if (!modal) {
        return { success: false, error: "Modal configuration not found" };
      }
      // Convert fields to array and preserve order
      const fieldsArray = Array.from(interaction.fields.fields.values());
      fieldsArray.forEach((field) => {
        context.input!.push({
          value: (field as any).value || "",
          // customId contains the field identifier; a field deleted since the modal was shown has no label
          label: modal.fields.find((m) => m.id === (field as any).customId)?.name || "",
        });
      });
    } else if (interaction.isStringSelectMenu()) {
      const value = interaction.values[0];
      const menus =
        ((await guildWrapper.get(`utils.components.selectMenus`)) as SelectMenuCustom[]) ?? [];
      const option = menus
        .find((m) => m.id === interaction.customId)
        ?.options.find((o) => o.value === value);
      context.selected = {
        value,
        label: option?.label ?? value,
      };
    }

    const runner = new ScenarioRunner(scenario, context);
    const result = await runner.execute(options.startStepId);

    // Update cooldown (a continuation belongs to the run that is already counted)
    if (!isContinuation) {
      cooldownMap.set(cooldownKey, {
        userId: interaction.user.id,
        scenarioId: scenario.id,
        timestamp: Date.now(),
        executionCount: (cooldownEntry?.executionCount || 0) + 1,
      });
    }

    return result;
  }

  /**
   * Execute the scenario steps, from the entry step or, for the answer to a modal / button /
   * select menu a step showed, from `startStepId`.
   */
  private async execute(startStepId?: string): Promise<ScenarioRunResult> {
    if (this.scenario.steps.length === 0) {
      return { success: false, error: "Scenario has no steps" };
    }

    // Sort steps by order
    const sortedSteps = [...this.scenario.steps].sort((a, b) => a.order - b.order);
    // Steps wired to an answer only ever run as that answer, never as the entry step. A scenario
    // that wires answers is drawn link by link: it has no "next step in order" to fall through
    // to, or the end of one chain would run into the steps of another.
    const answerSteps = continuationTargets(this.scenario);
    const explicitLinksOnly = answerSteps.size > 0;

    let currentStep: ScenarioStep | undefined = startStepId
      ? this.scenario.steps.find((s) => s.id === startStepId)
      : (sortedSteps.find((s) => !answerSteps.has(s.id)) ?? sortedSteps[0]);

    if (!currentStep) {
      return { success: false, error: "Scenario step not found" };
    }

    while (currentStep) {
      // Check execution limit
      if (this.context.executionCount >= SCENARIO_LIMITS.MAX_EXECUTIONS_PER_RUN) {
        return { success: false, error: "Maximum execution steps reached" };
      }

      // Check for infinite loop
      if (this.context.visitedSteps.has(currentStep.id)) {
        // Allow re-visiting steps but track count
        const visitCount = Array.from(this.context.visitedSteps).filter(
          (id) => id === currentStep!.id,
        ).length;
        if (visitCount > 5) {
          return { success: false, error: "Potential infinite loop detected" };
        }
      }

      this.context.visitedSteps.add(currentStep.id);
      this.context.executionCount++;

      // Evaluate conditions
      let conditionsPassed = true;
      if (currentStep.conditions && currentStep.conditions.length > 0) {
        conditionsPassed = this.evaluateConditions(
          currentStep.conditions,
          currentStep.conditionLogic || "and",
        );
      }

      let nextStepId: string | undefined;

      if (conditionsPassed) {
        // Execute action
        const actionResult = await this.executeAction(currentStep.action);
        if (!actionResult.success) {
          const reason = actionResult.error ?? "unknown error";
          console.warn(
            `[ScenarioRunner] Scenario "${this.scenario.name}" (${this.scenario.id}), step "${currentStep.name ?? currentStep.id}" (${currentStep.action.type}) failed: ${reason}`,
          );
          if (currentStep.stopOnFailure) {
            return { success: false, error: actionResult.error };
          }
          this.softError ??= reason;
        }
        // A branching action (role toggle, random) continues along the link of its outcome
        const outcomeStep: string | undefined =
          actionResult.success && actionResult.outcome !== undefined
            ? currentStep.onOutcome?.[actionResult.outcome]
            : undefined;
        nextStepId = outcomeStep ?? currentStep.onSuccess;
      } else {
        nextStepId = currentStep.onFailure;
        if (!nextStepId && currentStep.stopOnFailure) {
          return { success: false, error: "Conditions not met" };
        }
      }

      // Find next step
      if (nextStepId) {
        currentStep = this.scenario.steps.find((s) => s.id === nextStepId);
      } else if (explicitLinksOnly) {
        currentStep = undefined;
      } else {
        // Move to next step in order
        const currentIndex = sortedSteps.indexOf(currentStep);
        currentStep = sortedSteps[currentIndex + 1];
      }
    }

    return this.softError ? { success: true, softError: this.softError } : { success: true };
  }

  /**
   * Evaluate conditions based on logic (AND/OR)
   */
  private evaluateConditions(conditions: ScenarioCondition[], logic: "and" | "or"): boolean {
    const results = conditions.map((condition) => this.evaluateCondition(condition));

    if (logic === "and") {
      return results.every((r) => r);
    } else {
      return results.some((r) => r);
    }
  }

  /**
   * Evaluate a single condition
   */
  private evaluateCondition(condition: ScenarioCondition): boolean {
    let value: string = "";

    // Get the value to compare
    switch (condition.type) {
      case "user":
        value = this.context.user?.id || "";
        break;
      case "input":
        // field is now expected to be an index (0, 1, 2...) or "0.label" for label access
        const fieldParts = (condition.field || "0").split(".");
        const fieldIndex = parseInt(fieldParts[0], 10);
        if (!isNaN(fieldIndex) && this.context.input?.[fieldIndex]) {
          if (fieldParts[1] === "label") {
            value = this.context.input[fieldIndex].label;
          } else {
            value = this.context.input[fieldIndex].value;
          }
        }
        break;
      case "variable":
        value = this.context.variables?.[condition.field || ""] || "";
        break;
      case "selected":
        value = this.context.selected?.value || "";
        break;
      case "role":
        // For role checks, we check if user has the role
        const member = this.context.interaction.member as GuildMember;
        if (!member) return false;

        if (condition.operator === "has_role") {
          return member.roles.cache.has(condition.value);
        } else if (condition.operator === "not_has_role") {
          return !member.roles.cache.has(condition.value);
        }
        return false;
      case "channel":
        value = this.context.channel?.id || "";
        break;
    }

    // Evaluate operator
    switch (condition.operator) {
      case "equals":
        return value === condition.value;
      case "not_equals":
        return value !== condition.value;
      case "contains":
        return value.includes(condition.value);
      case "not_contains":
        return !value.includes(condition.value);
      case "starts_with":
        return value.startsWith(condition.value);
      case "ends_with":
        return value.endsWith(condition.value);
      case "greater_than":
        return parseFloat(value) > parseFloat(condition.value);
      case "less_than":
        return parseFloat(value) < parseFloat(condition.value);
      case "in_channel":
        return this.context.channel?.id === condition.value;
      case "not_in_channel":
        return this.context.channel?.id !== condition.value;
      case "is_empty":
        return !value || value.length === 0;
      case "is_not_empty":
        return Boolean(value && value.length > 0);
      default:
        return false;
    }
  }

  /**
   * Execute a scenario action
   */
  private async executeAction(action: ScenarioAction): Promise<ActionResult> {
    try {
      switch (action.type) {
        case "show_modal":
          return await this.actionShowModal(action);
        case "send_message":
        case "reply":
        case "send_embed":
          return await this.actionSendMessage(action);
        case "add_role":
          return await this.actionAddRole(action);
        case "remove_role":
          return await this.actionRemoveRole(action);
        case "create_thread":
          return await this.actionCreateThread(action);
        case "send_dm":
          return await this.actionSendDM(action);
        case "set_variable":
          return this.actionSetVariable(action);
        case "edit_message":
          return await this.actionEditMessage(action);
        case "delete_message":
          return await this.actionDeleteMessage(action);
        case "toggle_role":
          return await this.actionToggleRole(action);
        case "set_nickname":
          return await this.actionSetNickname(action);
        case "add_reaction":
          return await this.actionAddReaction(action);
        case "pin_message":
          return await this.actionPinMessage(action);
        case "wait":
          return await this.actionWait(action);
        case "random":
          return this.actionRandom(action);
        default:
          return { success: false, error: `Unknown action type: ${action.type}` };
      }
    } catch (error: any) {
      console.error(`[ScenarioRunner] Action error:`, error);
      return { success: false, error: error.message };
    }
  }

  private substituteVariables(text: string): string {
    return substituteVariables(text, this.toVariableContext());
  }

  private async actionShowModal(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    if (!action.modalId) {
      return { success: false, error: "Modal ID is required" };
    }

    const modals = (await this.context.guildWrapper.get(
      "utils.components.modals",
    )) as ModalCustom[];
    const modalData = modals.find((m) => m.id === action.modalId);

    if (!modalData) {
      return { success: false, error: "Modal not found" };
    }

    const modal = new CustomModal(modalData);
    const interaction = this.context.interaction;

    // Discord answers a modal submit with a message or an acknowledgement, never with another modal
    if (interaction.isModalSubmit()) {
      return {
        success: false,
        error:
          "A modal cannot be opened in response to a modal submit. Show it from a button or select menu instead.",
      };
    }

    await interaction.showModal(modal.getModal(this.toVariableContext()));
    return { success: true };
  }

  private async actionSendMessage(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    const interaction = this.context.interaction;

    const layout = await this.resolveLayout(action);
    if (layout.status === "error") return { success: false, error: layout.error };
    const isLayout = layout.status === "ok";

    const messagePayload = isLayout
      ? this.layoutCreatePayload(layout.payload)
      : await this.buildMessagePayload(action);

    if (
      !isLayout &&
      !messagePayload.content &&
      !messagePayload.embeds?.length &&
      !messagePayload.components?.length
    ) {
      return { success: false, error: "Message content or embeds are required" };
    }

    if (action.type === "reply") {
      // Combine, never overwrite: a V2 message needs IsComponentsV2 next to Ephemeral
      const flags = ScenarioRunner.combineFlags(action.ephemeral, isLayout);
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ ...messagePayload, flags } as InteractionReplyOptions);
      } else {
        await interaction.reply({ ...messagePayload, flags } as InteractionReplyOptions);
      }
    } else {
      // Send to specific channel or current channel
      const channelId = action.channelId || interaction.channelId;
      if (!channelId) return { success: false, error: "Channel ID not specified" };
      if (!interaction.guild) return { success: false, error: "Not on a server" };
      const found = await findGuildChannel(interaction.guild, channelId);
      if (found.status === "foreign") {
        return { success: false, error: "The channel is not on this server" };
      }

      if (found.status === "own" && found.channel.isTextBased()) {
        await found.channel.send(messagePayload);
      } else {
        return { success: false, error: "Channel not found or cannot send messages" };
      }
    }

    return { success: true };
  }

  private async actionAddRole(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    if (!action.roleId) {
      return { success: false, error: "Role ID is required" };
    }

    const member = this.context.interaction.member as GuildMember;
    if (!member) {
      return { success: false, error: "Could not resolve member" };
    }

    try {
      await member.roles.add(action.roleId);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to add role: ${error.message}` };
    }
  }

  private async actionRemoveRole(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    if (!action.roleId) {
      return { success: false, error: "Role ID is required" };
    }

    const member = this.context.interaction.member as GuildMember;
    if (!member) {
      return { success: false, error: "Could not resolve member" };
    }

    try {
      await member.roles.remove(action.roleId);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to remove role: ${error.message}` };
    }
  }

  private async actionCreateThread(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    if (!action.threadName) {
      return { success: false, error: "Thread name is required" };
    }

    const channel = this.context.interaction.channel;
    if (!channel || !("threads" in channel)) {
      return { success: false, error: "Cannot create thread in this channel" };
    }

    try {
      const thread = await (channel as TextChannel).threads.create({
        name: this.substituteVariables(action.threadName),
        autoArchiveDuration: action.autoArchiveDuration || 1440,
        type: ChannelType.PublicThread,
      });

      // Store thread ID as variable for later use
      if (this.context.variables) {
        this.context.variables["thread.id"] = thread.id;
        this.context.variables["thread.mention"] = `<#${thread.id}>`;
      }

      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to create thread: ${error.message}` };
    }
  }

  private async actionSendDM(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const user = this.context.interaction.user;

      const layout = await this.resolveLayout(action);
      if (layout.status === "error") return { success: false, error: layout.error };

      const messagePayload =
        layout.status === "ok"
          ? this.layoutCreatePayload(layout.payload)
          : await this.buildMessagePayload(action, true);

      if (
        layout.status !== "ok" &&
        !messagePayload.content &&
        !messagePayload.embeds?.length &&
        !messagePayload.components?.length
      ) {
        return { success: false, error: "DM content or embeds are required" };
      }

      const dm = await user.createDM();
      await dm.send(messagePayload);

      return { success: true };
    } catch (error: any) {
      if (error.code === 50007) {
        // Cannot send messages to this user
        return { success: false, error: "User has DMs disabled" };
      }
      return { success: false, error: `Failed to send DM: ${error.message}` };
    }
  }

  // ============== HELPER METHODS ==============

  /**
   * Resolve `action.layoutId` into a Components V2 payload.
   * A layout that was deleted, or that has nothing renderable left, is a failed step.
   */
  private async resolveLayout(action: ScenarioAction): Promise<LayoutResolution> {
    if (!action.layoutId) return { status: "none" };

    const layouts =
      ((await this.context.guildWrapper.get("utils.components.layouts")) as
        | LayoutCustom[]
        | undefined) ?? [];
    const layout = layouts.find((l) => l.id === action.layoutId);

    if (!layout) {
      console.warn(
        `[ScenarioRunner] Scenario "${this.scenario.id}": layout "${action.layoutId}" not found (deleted?), step skipped`,
      );
      return { status: "error", error: "Layout not found" };
    }

    const buttons =
      ((await this.context.guildWrapper.get("utils.components.buttons")) as
        | ButtonCustom[]
        | undefined) ?? [];
    const selectMenus =
      ((await this.context.guildWrapper.get("utils.components.selectMenus")) as
        | SelectMenuCustom[]
        | undefined) ?? [];

    const payload = buildLayoutPayload(layout, { buttons, selectMenus }, this.toVariableContext(), {
      onWarn: (message) =>
        console.warn(`[ScenarioRunner] Scenario "${this.scenario.id}": ${message}`),
    });

    if (!payload) {
      console.warn(
        `[ScenarioRunner] Scenario "${this.scenario.id}": layout "${layout.id}" has nothing renderable left, step skipped`,
      );
      return { status: "error", error: "Layout has nothing to show" };
    }

    return { status: "ok", payload };
  }

  /** A V2 message carries components and the flag only: no content, embeds, stickers or poll. */
  private layoutCreatePayload(layout: LayoutPayload): MessageCreateOptions {
    return { components: layout.components, flags: layout.flags };
  }

  /** `Ephemeral` and/or `IsComponentsV2`, OR-ed together. `undefined` when neither applies. */
  private static combineFlags(
    ephemeral: boolean | undefined,
    isLayout: boolean,
  ): number | undefined {
    let flags = 0;
    if (ephemeral) flags |= MessageFlags.Ephemeral;
    if (isLayout) flags |= MessageFlags.IsComponentsV2;
    return flags === 0 ? undefined : flags;
  }

  private async buildMessagePayload(
    action: ScenarioAction,
    isDm: boolean = false,
  ): Promise<MessageCreateOptions> {
    const _content = isDm ? action.dmContent || action.content : action.content;
    const content = _content ? this.substituteVariables(_content) : undefined;

    let embedIds = action.embeds || [];
    if (isDm && action.dmEmbedId && embedIds.length === 0) embedIds = [action.dmEmbedId];
    if (!isDm && action.embedId && embedIds.length === 0) embedIds = [action.embedId];

    // Fetch embeds
    const resolvedEmbeds: any[] = [];
    if (embedIds.length > 0) {
      const dbEmbeds =
        ((await this.context.guildWrapper.get("utils.components.embed")) as EmbedCustom[]) || [];
      for (const eid of embedIds) {
        const embedData = dbEmbeds.find((e) => e.id === eid);
        if (embedData) {
          const customEmbed = new CustomEmbed(embedData);
          resolvedEmbeds.push(customEmbed.getEmbed(this.toVariableContext()));
        }
      }
    }

    // Build components
    const components: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];

    if (action.buttons?.length || action.selectMenus?.length) {
      const dbButtons =
        ((await this.context.guildWrapper.get("utils.components.buttons")) as ButtonCustom[]) || [];
      const dbSelectMenus =
        ((await this.context.guildWrapper.get(
          "utils.components.selectMenus",
        )) as SelectMenuCustom[]) || [];

      let currentRow = new ActionRowBuilder<MessageActionRowComponentBuilder>();

      // Select Menus typically take up a whole row each
      if (action.selectMenus?.length) {
        for (const sid of action.selectMenus) {
          const smData = dbSelectMenus.find((s) => s.id === sid);
          if (smData) {
            const customSelect = new CustomSelectMenu(smData);
            const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
              customSelect.getSelectMenu(this.toVariableContext()),
            );
            components.push(row);
          }
        }
      }

      // Buttons can be up to 5 per row
      if (action.buttons?.length) {
        for (const bid of action.buttons) {
          const btnData = dbButtons.find((b) => b.id === bid);
          if (btnData) {
            const customButton = new CustomButton(btnData);

            if (currentRow.components.length >= 5) {
              components.push(currentRow);
              currentRow = new ActionRowBuilder<MessageActionRowComponentBuilder>();
            }

            currentRow.addComponents(customButton.getButton(this.toVariableContext()));
          }
        }

        if (currentRow.components.length > 0) {
          components.push(currentRow);
        }
      }
    }

    // Limit to 5 rows and 10 embeds per Discord limits
    return {
      content,
      embeds: resolvedEmbeds.length > 0 ? resolvedEmbeds.slice(0, 10) : undefined,
      components: components.length > 0 ? components.slice(0, 5) : undefined,
    } as MessageCreateOptions;
  }

  private actionSetVariable(action: ScenarioAction): { success: boolean; error?: string } {
    if (!action.variableName) {
      return { success: false, error: "Variable name is required" };
    }

    if (action.variableName.length > SCENARIO_LIMITS.MAX_VARIABLE_NAME_LENGTH) {
      return { success: false, error: "Variable name too long" };
    }

    const value = action.variableValue ? this.substituteVariables(action.variableValue) : "";

    if (value.length > SCENARIO_LIMITS.MAX_VARIABLE_VALUE_LENGTH) {
      return { success: false, error: "Variable value too long" };
    }

    if (!this.context.variables) {
      this.context.variables = {};
    }

    this.context.variables[action.variableName] = value;
    return { success: true };
  }

  private async actionEditMessage(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    const interaction = this.context.interaction;

    if (!("message" in interaction) || !interaction.message) {
      return { success: false, error: "No message to edit" };
    }

    try {
      const message = interaction.message;
      const isV2Message = Boolean(message.flags?.has(MessageFlags.IsComponentsV2));

      const layout = await this.resolveLayout(action);
      if (layout.status === "error") return { success: false, error: layout.error };

      if (layout.status === "ok") {
        const payload: MessageEditOptions = {
          components: layout.payload.components,
          flags: layout.payload.flags,
        };
        // A classic message only becomes a V2 one when its content and embeds are cleared in the same edit
        if (!isV2Message) {
          payload.content = null;
          payload.embeds = [];
        }
        await message.edit(payload);
        return { success: true };
      }

      // The IsComponentsV2 flag can never be removed from a message, and Discord rejects
      // content/embeds on it: do not send a request that is bound to fail.
      if (isV2Message) {
        console.warn(
          `[ScenarioRunner] Scenario "${this.scenario.id}": cannot edit a Components V2 message with a classic payload (no layoutId), step skipped`,
        );
        await this.replyLayoutEditConflict();
        return {
          success: false,
          error: "A Components V2 message can only be edited with a layout",
        };
      }

      const messagePayload = await this.buildMessagePayload(action);
      await message.edit(messagePayload as MessageEditOptions);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to edit message: ${error.message}` };
    }
  }

  /** Tell the user, ephemerally, why the edit did not happen (only while the interaction is unanswered). */
  private async replyLayoutEditConflict(): Promise<void> {
    const interaction = this.context.interaction;
    if (interaction.replied || interaction.deferred) return;

    let content =
      "⚠️ This message uses a Components V2 layout and cannot be turned back into a regular message.";
    try {
      const lang =
        ((await this.context.guildWrapper.get("settings.language")) as string | undefined) || "en";
      content = t(
        this.context.client,
        lang,
        "events.interaction_create.scenario_layout_edit_conflict",
      );
    } catch {
      // keep the English fallback
    }

    try {
      await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    } catch (error) {
      console.warn("[ScenarioRunner] Could not send the layout edit notice:", error);
    }
  }

  private async actionDeleteMessage(
    action: ScenarioAction,
  ): Promise<{ success: boolean; error?: string }> {
    const interaction = this.context.interaction;

    if (action.deleteOriginal) {
      if (!("message" in interaction) || !interaction.message) {
        return { success: false, error: "No message to delete" };
      }

      try {
        if (action.deleteDelay && action.deleteDelay > 0) {
          setTimeout(async () => {
            try {
              await interaction.message!.delete();
            } catch (e) {
              // Ignore deletion errors after delay
            }
          }, action.deleteDelay);
        } else {
          await interaction.message.delete();
        }
        return { success: true };
      } catch (error: any) {
        return { success: false, error: `Failed to delete message: ${error.message}` };
      }
    }

    return { success: true };
  }

  /**
   * Give the role when the member does not have it, take it when they do. The outcome ("added" /
   * "removed") picks the next step, and `{var.role.toggled}` holds it for the messages.
   */
  private async actionToggleRole(action: ScenarioAction): Promise<ActionResult> {
    if (!action.roleId) {
      return { success: false, error: "Role ID is required" };
    }

    const member = this.context.interaction.member as GuildMember;
    if (!member) {
      return { success: false, error: "Could not resolve member" };
    }

    const had = member.roles.cache.has(action.roleId);
    try {
      if (had) await member.roles.remove(action.roleId);
      else await member.roles.add(action.roleId);
    } catch (error: any) {
      return {
        success: false,
        error: `Failed to ${had ? "remove" : "add"} role: ${error.message}`,
      };
    }

    const outcome = had ? "removed" : "added";
    this.setVariable("role.toggled", outcome);
    this.setVariable("role.mention", `<@&${action.roleId}>`);
    return { success: true, outcome };
  }

  /** Change the member's nickname; an empty one resets it to their name. */
  private async actionSetNickname(action: ScenarioAction): Promise<ActionResult> {
    const member = this.context.interaction.member as GuildMember;
    if (!member) {
      return { success: false, error: "Could not resolve member" };
    }

    const nickname = action.nickname ? this.substituteVariables(action.nickname).trim() : "";
    if (nickname.length > 32) {
      return { success: false, error: "Nicknames can have at most 32 characters" };
    }
    if (member.id === member.guild.ownerId) {
      return { success: false, error: "Discord does not let bots rename the server owner" };
    }

    try {
      await member.setNickname(nickname || null, `Scenario "${this.scenario.name}"`);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to set nickname: ${error.message}` };
    }
  }

  /** React to the message the button / select menu is on. */
  private async actionAddReaction(action: ScenarioAction): Promise<ActionResult> {
    const emoji = ScenarioRunner.parseEmoji(action.emoji);
    if (!emoji) {
      return { success: false, error: "Emoji is required" };
    }

    const interaction = this.context.interaction;
    if (!("message" in interaction) || !interaction.message) {
      return { success: false, error: "No message to react to" };
    }

    try {
      await interaction.message.react(emoji);
      return { success: true };
    } catch (error: any) {
      return { success: false, error: `Failed to add reaction: ${error.message}` };
    }
  }

  /** `<:name:id>` / `<a:name:id>` → id; a bare id or a unicode emoji is kept as it is. */
  private static parseEmoji(raw: string | undefined): string | null {
    const value = raw?.trim();
    if (!value) return null;
    const custom = value.match(/^<a?:\w+:(\d+)>$/);
    return custom ? custom[1] : value;
  }

  /** Pin (or unpin) the message the button / select menu is on. */
  private async actionPinMessage(action: ScenarioAction): Promise<ActionResult> {
    const interaction = this.context.interaction;
    if (!("message" in interaction) || !interaction.message) {
      return { success: false, error: "No message to pin" };
    }

    try {
      if (action.unpin) await interaction.message.unpin();
      else await interaction.message.pin();
      return { success: true };
    } catch (error: any) {
      return {
        success: false,
        error: `Failed to ${action.unpin ? "unpin" : "pin"} message: ${error.message}`,
      };
    }
  }

  /**
   * Pause before the next step. Discord wants an answer within 3 seconds, so an unanswered
   * interaction is acknowledged first; the next replies become follow-ups.
   */
  private async actionWait(action: ScenarioAction): Promise<ActionResult> {
    const seconds = Math.min(
      SCENARIO_LIMITS.MAX_WAIT_SECONDS,
      Math.max(0, Number(action.waitSeconds) || 0),
    );
    if (seconds <= 0) return { success: true };

    const interaction = this.context.interaction;
    if (!interaction.replied && !interaction.deferred) {
      try {
        if (
          interaction.isButton() ||
          interaction.isStringSelectMenu() ||
          (interaction.isModalSubmit() && interaction.isFromMessage())
        ) {
          await interaction.deferUpdate();
        } else {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        }
      } catch (error) {
        console.warn("[ScenarioRunner] Could not acknowledge before waiting:", error);
      }
    }

    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    return { success: true };
  }

  /** Pick one of `branches` outcomes ("1".."n") at random; `{var.random}` holds the pick. */
  private actionRandom(action: ScenarioAction): ActionResult {
    const count = randomBranchCount(action);
    const outcome = String(Math.floor(Math.random() * count) + 1);
    this.setVariable("random", outcome);
    return { success: true, outcome };
  }

  private setVariable(name: string, value: string): void {
    if (!this.context.variables) this.context.variables = {};
    this.context.variables[name] = value;
  }

  /**
   * Clear old cooldown entries (call periodically)
   */
  static cleanupCooldowns(): void {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours

    for (const [key, entry] of cooldownMap.entries()) {
      if (now - entry.timestamp > maxAge) {
        cooldownMap.delete(key);
      }
    }
  }
}

// Setup periodic cleanup
setInterval(() => ScenarioRunner.cleanupCooldowns(), 60 * 60 * 1000).unref(); // Every hour

import {
  ButtonCustom,
  LayoutComponent,
  LayoutCustom,
  SCENARIO_LIMITS,
  ScenarioAction,
  ScenarioCustom,
  ScenarioEntryTrigger,
  ScenarioStep,
  ScenarioTriggerType,
  SelectMenuCustom,
} from "../../types/helpers";

/** The stored components a step may put in front of the user. */
export interface FlowLibrary {
  buttons?: ButtonCustom[];
  selectMenus?: SelectMenuCustom[];
  layouts?: LayoutCustom[];
}

/** Message actions that can carry buttons / select menus (a DM cannot: its clicks never reach a guild). */
const MESSAGE_ACTIONS = new Set<ScenarioAction["type"]>([
  "send_message",
  "send_embed",
  "reply",
  "edit_message",
]);

function layoutComponentIds(components: LayoutComponent[], out: string[]): void {
  for (const component of components) {
    switch (component.type) {
      case "container":
        layoutComponentIds(component.children, out);
        break;
      case "section":
        if (component.accessory?.kind === "button") out.push(component.accessory.buttonId);
        break;
      case "actions":
        out.push(...component.buttons);
        if (component.selectMenuId) out.push(component.selectMenuId);
        break;
    }
  }
}

/**
 * Ids of the components an action presents and whose answer a scenario can continue from: the
 * modal of `show_modal`, the buttons / select menus of a message (or of its layout).
 * Link buttons are left out, nothing is ever sent back for them.
 */
export function awaitedComponentIds(action: ScenarioAction, library: FlowLibrary): string[] {
  if (action.type === "show_modal") return action.modalId ? [action.modalId] : [];
  if (!MESSAGE_ACTIONS.has(action.type)) return [];

  const ids: string[] = [];
  if (action.layoutId) {
    const layout = library.layouts?.find((l) => l.id === action.layoutId);
    if (layout) layoutComponentIds(layout.components ?? [], ids);
  } else {
    ids.push(...(action.buttons ?? []), ...(action.selectMenus ?? []));
  }

  const linkButtons = new Set(
    (library.buttons ?? []).filter((b) => b.style === "LINK").map((b) => b.id),
  );
  return [...new Set(ids)].filter((id) => !linkButtons.has(id));
}

/** Number of outcomes of a `random` step, within the limits. */
export function randomBranchCount(action: Pick<ScenarioAction, "branches">): number {
  const n = Math.round(Number(action.branches) || SCENARIO_LIMITS.MIN_RANDOM_BRANCHES);
  return Math.min(
    SCENARIO_LIMITS.MAX_RANDOM_BRANCHES,
    Math.max(SCENARIO_LIMITS.MIN_RANDOM_BRANCHES, n),
  );
}

/**
 * The outcomes an action can end with, each linkable to its own next step (`step.onOutcome`).
 * The dashboard keeps a twin in `scenarioInteractions.ts`.
 */
export function actionOutcomes(action: ScenarioAction): string[] {
  switch (action.type) {
    case "toggle_role":
      return ["added", "removed"];
    case "random":
      return Array.from({ length: randomBranchCount(action) }, (_, i) => String(i + 1));
    default:
      return [];
  }
}

/**
 * Steps that only run when something links to them: the answer to another step, an outcome
 * branch, the start of an extra trigger. Nothing may fall through into them.
 */
export function continuationTargets(
  scenario: Pick<ScenarioCustom, "steps" | "extraTriggers">,
): Set<string> {
  const targets = new Set<string>();
  for (const step of scenario.steps) {
    for (const target of Object.values(step.onInteraction ?? {})) targets.add(target);
    for (const target of Object.values(step.onOutcome ?? {})) targets.add(target);
  }
  for (const trigger of scenario.extraTriggers ?? []) {
    if (trigger.stepId) targets.add(trigger.stepId);
  }
  return targets;
}

export interface FoundEntry {
  scenario: ScenarioCustom;
  trigger: ScenarioEntryTrigger;
}

/** The first enabled scenario with an extra trigger on this component, and that trigger. */
export function findEntryTrigger(
  scenarios: ScenarioCustom[] | undefined,
  type: ScenarioTriggerType,
  componentId: string,
): FoundEntry | undefined {
  for (const scenario of scenarios ?? []) {
    if (!scenario.enabled) continue;
    for (const trigger of scenario.extraTriggers ?? []) {
      if (trigger.type !== type || trigger.componentId !== componentId) continue;
      if (!scenario.steps?.some((s) => s.id === trigger.stepId)) continue;
      return { scenario, trigger };
    }
  }
  return undefined;
}

export interface FoundContinuation {
  scenario: ScenarioCustom;
  /** The step that showed the component. */
  step: ScenarioStep;
  /** The step to continue with. */
  targetStepId: string;
}

/**
 * The scenario step an interaction on `componentId` continues, if any: the first enabled scenario
 * with a step that presents the component and links it to a step that still exists.
 */
export function findContinuation(
  scenarios: ScenarioCustom[] | undefined,
  componentId: string,
  library: FlowLibrary,
): FoundContinuation | undefined {
  for (const scenario of scenarios ?? []) {
    if (!scenario.enabled) continue;
    for (const step of scenario.steps ?? []) {
      const targetStepId = step.onInteraction?.[componentId];
      if (!targetStepId) continue;
      if (!awaitedComponentIds(step.action, library).includes(componentId)) continue;
      if (!scenario.steps.some((s) => s.id === targetStepId)) continue;
      return { scenario, step, targetStepId };
    }
  }
  return undefined;
}

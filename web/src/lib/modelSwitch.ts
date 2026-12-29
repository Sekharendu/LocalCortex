import type { AnswerModel } from "../types.js";

/** The model everyone can keep using once the free Gemma/GLM share is gone (worker/src/usage.ts). */
export const FALLBACK_MODEL = "granite-4.0-micro";

export type SwitchReason = "user" | "everyone";

/** Why answers come from Granite right now, or null. Older proxies send no `premium`. */
export const switchReason = (usage: { premium?: { switched: SwitchReason | null } } | null): SwitchReason | null => usage?.premium?.switched ?? null;

/** While switched, the picker shows Granite and the other models can't be chosen. */
export function pickerState(models: AnswerModel[], own: string, reason: SwitchReason | null): { models: AnswerModel[]; model: string } {
  if (!reason) return { models, model: own };
  const why = reason === "user" ? "Used up for today. Back tomorrow." : "Taking a break until tomorrow";
  return {
    models: models.map((m) => (m.key === FALLBACK_MODEL ? m : { ...m, description: why, disabled: true })),
    model: FALLBACK_MODEL,
  };
}

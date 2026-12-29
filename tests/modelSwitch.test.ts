import { describe, expect, test } from "vitest";
import { FALLBACK_MODEL, pickerState, switchReason } from "../web/src/lib/modelSwitch.js";

const models = [
  { key: "gemma", label: "Gemma", description: "Default" },
  { key: "glm", label: "GLM", description: "Slower" },
  { key: FALLBACK_MODEL, label: "Granite", description: "Lighter" },
];

describe("model switch in the web app", () => {
  test("leaves the picker alone when nothing has switched", () => {
    expect(pickerState(models, "gemma", null)).toEqual({ models, model: "gemma" });
  });

  test.each(["user", "everyone"] as const)("shows Granite and locks the others (%s)", (reason) => {
    const picker = pickerState(models, "gemma", reason);
    expect(picker.model).toBe(FALLBACK_MODEL);
    expect(picker.models.map((m) => m.disabled ?? false)).toEqual([true, true, false]);
  });

  test("older proxies without a premium block never switch", () => {
    expect(switchReason(null)).toBeNull();
    expect(switchReason({})).toBeNull();
  });
});

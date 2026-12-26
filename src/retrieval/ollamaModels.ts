/** Whether Ollama's /api/tags reply lists a model. A name without a tag means ":latest", as in Ollama. */
export function hasModel(tagsReply: unknown, name: string): boolean {
  const models = (tagsReply as { models?: unknown } | null | undefined)?.models;
  if (!Array.isArray(models)) return false;
  const full = (n: string) => (n.includes(":") ? n : `${n}:latest`);
  return models.some((m: { name?: unknown } | null) => typeof m?.name === "string" && full(m.name) === full(name));
}

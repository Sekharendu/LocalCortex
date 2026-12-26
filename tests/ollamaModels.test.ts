import { expect, test } from "vitest";
import { hasModel } from "../src/retrieval/ollamaModels.js";

const tags = { models: [{ name: "nomic-embed-text:latest" }, { name: "qwen3-embedding:0.6b" }] };

test("finds the embedding model with or without its tag", () => {
  expect(hasModel(tags, "nomic-embed-text")).toBe(true);
  expect(hasModel(tags, "nomic-embed-text:latest")).toBe(true);
  expect(hasModel(tags, "qwen3-embedding:0.6b")).toBe(true);
});
test("a missing model, another size, or an unexpected reply is not installed", () => {
  expect(hasModel(tags, "bge-m3")).toBe(false);
  expect(hasModel(tags, "qwen3-embedding")).toBe(false);
  expect(hasModel({ models: [] }, "nomic-embed-text")).toBe(false);
  expect(hasModel(null, "nomic-embed-text")).toBe(false);
});

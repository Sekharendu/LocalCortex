import { Router } from "express";
import { z } from "zod";
import { MAX_QUESTION_CHARS, questionProblem } from "./requestChecks.js";
import { retrieve } from "./retrieval/retriever.js";

const searchInput = z.object({
  question: z.string().trim().min(1).max(MAX_QUESTION_CHARS),
  topK: z.number().int().min(1).max(20).optional(),
  scoreThreshold: z.number().min(0).max(1).optional(),
  mode: z.enum(["dense", "hybrid"]).optional(),
  /** Only this Space's files; omitted searches every Space. */
  spaceId: z.string().uuid().optional(),
});

const OPTION_PROBLEMS: Record<string, string> = {
  topK: "topK must be a whole number from 1 to 20",
  scoreThreshold: "scoreThreshold must be a number from 0 to 1",
  mode: "mode must be dense or hybrid",
  spaceId: "spaceId must be a Space's id (a UUID)",
};

/** Why the request was refused, in plain words like /query's: the first problem found. */
function searchProblem(body: unknown, error: z.ZodError): string {
  const field = error.issues[0]?.path[0];
  if (field === "question") {
    const problem = questionProblem((body as { question?: unknown }).question, "question");
    if (problem) return problem;
  }
  return OPTION_PROBLEMS[String(field)] ?? "the request body must be a JSON object with a question";
}

/** Retrieval only: MCP clients can use their own model to answer from these passages. */
export const searchRouter: Router = Router();
searchRouter.post("/search", async (req, res) => {
  const input = searchInput.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ error: searchProblem(req.body, input.error) });
    return;
  }
  const { question, ...options } = input.data;
  try {
    res.json({ chunks: await retrieve(question, options) });
  } catch (error) {
    res.status(503).json({
      error: `Failed to search documents: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
});

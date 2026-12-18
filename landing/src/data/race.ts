// The route one question takes, in the order the code runs it (src/rag.ts → retrieveForQuestion,
// src/retrieval/*, src/generation/llm.ts). Values come from facts.ts / calibration; no per-stage timings
// are shown because none were measured.
import { REFUSAL, fullRun, inspected } from "./facts";

export type Zone = "local" | "cloud";

export type Checkpoint = {
  id: string;
  name: string;
  /** one line with a real value, shown when the car reaches it */
  value: string;
  /** two or three plain sentences, shown on hover / tap and in the list layout */
  why: string;
  zone: Zone;
  /** position on the 1200 × 500 track */
  x: number;
  y: number;
  /** label side */
  side: "t" | "b" | "l" | "r";
};

const gemma = fullRun.rows[0];

export const CHECKPOINTS: Checkpoint[] = [
  {
    id: "question",
    name: "Question",
    value: `“${inspected.question}”`,
    why: "The question enters the race. A follow-up that leans on the chat (he, it, that…) is first rewritten into a full question by the answer model on Cloudflare; this one stands alone, so it goes straight on.",
    zone: "local",
    x: 90,
    y: 420,
    side: "b",
  },
  {
    id: "embed",
    name: "Embed",
    value: "nomic-embed-text · 768 numbers · on your machine",
    why: "Ollama turns the question into a vector with the same model that embedded your files, so the two can be compared.",
    zone: "local",
    x: 120,
    y: 230,
    side: "l",
  },
  {
    id: "search",
    name: "Search",
    value: `Qdrant · ${inspected.candidates} closest passages`,
    why: `Qdrant compares the question with every passage in your library and returns the ${inspected.candidates} nearest. Nothing has left your machine.`,
    zone: "local",
    x: 270,
    y: 90,
    side: "t",
  },
  {
    id: "gate",
    name: "The gate",
    value: `best match ${inspected.score.toFixed(3)} ≥ 0.63 · through`,
    why: "If the best passage scores under 0.63, the model gets no passages and the reply is a plain refusal. In calibration, general-knowledge questions never scored above 0.567.",
    zone: "local",
    x: 450,
    y: 110,
    side: "t",
  },
  {
    id: "rerank",
    name: "Rerank",
    value: `bge-reranker-v2-m3 · ${inspected.candidates} → ${inspected.toContext}`,
    why: `A second model on your CPU reads each question–passage pair and scores it again. Its order is blended 50/50 with the search order and the best ${inspected.toContext} go on; here the right passage lands at rank ${inspected.rankWithRerank}.`,
    zone: "local",
    x: 560,
    y: 270,
    side: "b",
  },
  {
    id: "context",
    name: "Context",
    value: "whole file, or passages ± a neighbour",
    why: "A short file goes in whole. A long one sends its matched passages with a neighbour on each side, in reading order, until the token budget is spent.",
    zone: "local",
    x: 700,
    y: 130,
    side: "t",
  },
  {
    id: "out",
    name: "Out to Cloudflare",
    value: "question + chosen passages + recent chat",
    why: "The one stretch off your computer. Cloudflare receives the question, the passages picked for it and the last few messages — never your files, your index or the passages left behind.",
    zone: "cloud",
    x: 860,
    y: 190,
    side: "t",
  },
  {
    id: "workers",
    name: "Workers AI",
    value: `${gemma.model} · ~${gemma.seconds} s average`,
    why: `Your API calls the Workers AI endpoint; the answer model runs on Cloudflare's hardware. ${gemma.model} is the default, GLM 4.7 Flash and Granite 4.0 Micro can be picked. ${gemma.seconds} s is its average over ${gemma.graded.toLocaleString("en-US")} answers in the ${fullRun.date} run.`,
    zone: "cloud",
    x: 1110,
    y: 270,
    side: "r",
  },
  {
    id: "home",
    name: "Back home",
    value: "the answer streams back token by token",
    why: "Tokens arrive at your API as they are written and go straight to the chat; the finished answer is saved with the conversation in Postgres.",
    zone: "cloud",
    x: 860,
    y: 390,
    side: "b",
  },
  {
    id: "finish",
    name: "Finish",
    value: `answer + source · ${inspected.source}`,
    why: "Source chips come from the passages retrieval picked, never from the model's text, so a source can't be made up.",
    zone: "local",
    x: 520,
    y: 440,
    side: "b",
  },
];

/** Extra points that shape the Cloudflare loop and the run home; no checkpoint on them. */
export const WAYPOINTS: Record<string, { x: number; y: number }[]> = {
  out: [{ x: 1000, y: 120 }],
  workers: [{ x: 1000, y: 420 }],
  home: [{ x: 700, y: 450 }],
};

// Second car: the off-topic question, waved off at the gate into the pit lane.
// Score from the threshold calibration run (large corpus).
export const PIT = {
  question: "What is the capital of France?",
  score: 0.481,
  refusal: REFUSAL,
  path: [
    { x: 410, y: 210 },
    { x: 330, y: 300 },
  ],
  box: { x: 330, y: 300 },
};

export const GARAGE = {
  name: "Garage",
  value: "your files were indexed before the race",
  why: "When you upload a file, it is read, split into passages, embedded with nomic-embed-text through Ollama and stored in Qdrant, all on your machine. That happens once, not each time you ask. //02 shows how each file type is read.",
};

import { describe, expect, test } from "vitest";
import { cutText, headerJson, MAX_QUESTION_CHARS, questionProblem, searchOptionProblem } from "../src/requestChecks.js";

describe("questionProblem", () => {
  test("accepts text up to the limit", () => {
    expect(questionProblem("How many vacation days?", "question")).toBeNull();
    expect(questionProblem("a".repeat(MAX_QUESTION_CHARS), "question")).toBeNull();
  });
  test("rejects missing, blank, too long and NUL text, naming the field", () => {
    for (const bad of [undefined, 5, "   ", "a".repeat(MAX_QUESTION_CHARS + 1), "a\0b"]) {
      expect(questionProblem(bad, "content")).toMatch(/^content /);
    }
    expect(questionProblem("a".repeat(MAX_QUESTION_CHARS + 1), "question")).toContain("8,000");
  });
});

describe("searchOptionProblem", () => {
  test("accepts missing and valid values", () => {
    expect(searchOptionProblem({})).toBeNull();
    expect(searchOptionProblem({ topK: 1, scoreThreshold: 0 })).toBeNull();
    expect(searchOptionProblem({ topK: 50, scoreThreshold: 1 })).toBeNull();
  });
  test.each([0, -1, 51, 2.5, NaN, "5", null])("rejects topK %s", (topK) => {
    expect(searchOptionProblem({ topK })).toMatch(/topK/);
  });
  test.each([-0.1, 1.1, NaN, "0.5", null])("rejects scoreThreshold %s", (scoreThreshold) => {
    expect(searchOptionProblem({ scoreThreshold })).toMatch(/scoreThreshold/);
  });
});

describe("headerJson", () => {
  test("is plain ASCII and still the same JSON", () => {
    const value = [{ source: "履歴書 📄 résumé.pdf", page: 2 }];
    const text = headerJson(value);
    expect(text).toMatch(/^[\x20-\x7e]*$/);
    expect(JSON.parse(text)).toEqual(value);
  });
});

describe("cutText", () => {
  test("never splits a character", () => {
    expect(cutText("abc", 3)).toBe("abc");
    expect(cutText("ab📄", 3)).toBe("ab");
    expect(cutText("ab👨‍👩‍👧cd", 6)).toBe("ab");
  });
});

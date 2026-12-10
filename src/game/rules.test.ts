import { describe, expect, it } from "vitest";
import { canPlayWord, hasApprovalMajority, isSpecialCard, normalizeWord } from "./rules";

describe("word play rules", () => {
  it("accepts a held initial letter and ignores French accents", () => {
    expect(canPlayWord("  Éléphant ", "E", false)).toBe(true);
    expect(normalizeWord("Éléphant")).toBe("ELEPHANT");
  });

  it("requires a joker when no letter is played", () => {
    expect(canPlayWord("Lion", null, false)).toBe(false);
    expect(canPlayWord("Lion", null, true)).toBe(true);
  });

  it("rejects empty, one-character, and mismatched answers", () => {
    expect(canPlayWord("", "A", false)).toBe(false);
    expect(canPlayWord("A", "A", false)).toBe(false);
    expect(canPlayWord("Chat", "M", false)).toBe(false);
  });
});

describe("approval threshold", () => {
  it("requires strictly more than half of eligible voters", () => {
    expect(hasApprovalMajority(1, 2)).toBe(false);
    expect(hasApprovalMajority(2, 3)).toBe(true);
    expect(hasApprovalMajority(0, 0)).toBe(false);
  });
});

describe("special card catalog", () => {
  it("recognizes only supported special cards", () => {
    expect(isSpecialCard("reverse")).toBe(true);
    expect(isSpecialCard("teleport")).toBe(false);
  });
});

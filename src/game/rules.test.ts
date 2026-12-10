import { describe, expect, it } from "vitest";
import {
  canPlayWord,
  hasApprovalMajority,
  isSpecialCard,
  normalizeWord,
  penaltyForLetter,
  THEMES,
} from "./rules";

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

describe("hard-letter penalties", () => {
  it("assigns the configured one-, two-, and three-card penalties", () => {
    expect(penaltyForLetter("K")).toBe(1);
    expect(penaltyForLetter("q")).toBe(1);
    expect(penaltyForLetter("W")).toBe(2);
    expect(penaltyForLetter("Y")).toBe(2);
    expect(penaltyForLetter("X")).toBe(3);
    expect(penaltyForLetter("Z")).toBe(3);
    expect(penaltyForLetter("A")).toBe(0);
    expect(penaltyForLetter(null)).toBe(0);
  });
});

describe("theme prompts", () => {
  it("uses varied French question prompts instead of single-word categories", () => {
    expect(THEMES.length).toBeGreaterThan(10);
    expect(THEMES.every((theme) => theme.split(/\s+/).length > 2 && theme.endsWith("?"))).toBe(true);
  });
});

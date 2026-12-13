import { describe, expect, it } from "vitest";
import {
  canPlayWord,
  createLetterDeck,
  drawPenaltyLetter,
  hasApprovalMajority,
  isResponseAccepted,
  isSpecialCard,
  normalizeWord,
  penaltyForLetter,
  pickTheme,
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

  it("accepts a response automatically when its vote deadline expires", () => {
    expect(isResponseAccepted(0, 5, true)).toBe(true);
    expect(isResponseAccepted(1, 2)).toBe(false);
    expect(isResponseAccepted(2, 3)).toBe(true);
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

  it("includes enough penalty letters to guarantee one in every starting hand", () => {
    const deck = createLetterDeck(32);
    expect(deck.filter((letter) => penaltyForLetter(letter) > 0).length).toBeGreaterThanOrEqual(32);
    expect(createLetterDeck(2).filter((letter) => penaltyForLetter(letter) > 0).length).toBeGreaterThan(8);
  });

  it("draws a penalty letter from the starting-hand reserve", () => {
    const { letter, deck } = drawPenaltyLetter(createLetterDeck(16), 16);
    expect(penaltyForLetter(letter)).toBeGreaterThan(0);
    expect(deck.length).toBe(createLetterDeck(16).length - 1);
  });
});

describe("theme prompts", () => {
  it("provides a large, varied set of unique short French categories", () => {
    expect(THEMES.length).toBeGreaterThan(60);
    expect(new Set(THEMES).size).toBe(THEMES.length);
    expect(THEMES.every((theme) => theme.length > 1 && theme === theme.trim() && !theme.endsWith("?"))).toBe(true);
  });

  it("does not repeat a theme until the catalogue has been used", () => {
    expect(pickTheme("normal", THEMES.slice(1))).toBe(THEMES[0]);
    expect(THEMES).toContain(pickTheme("normal", THEMES));
    expect(pickTheme("normal", THEMES)).not.toBe(THEMES[THEMES.length - 1]);
  });
});

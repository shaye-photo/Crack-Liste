export const LETTER_COUNTS: Record<string, number> = {
  A: 8, B: 4, C: 6, D: 5, E: 8, F: 4, G: 4, H: 3, I: 6, J: 2, K: 2,
  L: 5, M: 5, N: 5, O: 6, P: 5, Q: 2, R: 6, S: 6, T: 6, U: 4, V: 3,
  W: 1, X: 1, Y: 1, Z: 1,
};

export const THEMES = [
  "Animaux", "Métiers", "Pays", "Villes", "Prénoms", "Marques", "Sports",
  "Films", "Instruments", "Fruits", "Légumes", "Chansons", "Couleurs",
  "Objets", "Plantes", "Outils", "Personnages historiques",
];

export const SPECIAL_CARDS = [
  "joker", "exchange", "forced_draw", "pass",
  "double_discard", "steal", "reverse", "block",
] as const;

export type SpecialCard = (typeof SPECIAL_CARDS)[number];

export function normalizeWord(word: string): string {
  return word.trim().normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleUpperCase("fr");
}

export function canPlayWord(
  word: string,
  letter: string | null,
  hasJoker: boolean,
): boolean {
  const normalized = normalizeWord(word);
  if (normalized.length < 2) return false;
  if (letter === null) return hasJoker;
  return normalized.startsWith(letter.toLocaleUpperCase("fr"));
}

export function hasApprovalMajority(approvals: number, eligibleVoters: number): boolean {
  return eligibleVoters > 0 && approvals > eligibleVoters / 2;
}

export function drawLetter(deck: string[]): { letter: string; deck: string[] } {
  const availableDeck = deck.length > 0 ? deck : Object.entries(LETTER_COUNTS)
    .flatMap(([letter, count]) => Array.from({ length: count }, () => letter));
  const index = Math.floor(Math.random() * availableDeck.length);
  const nextDeck = [...availableDeck];
  const [letter] = nextDeck.splice(index, 1);
  return { letter, deck: nextDeck };
}

export function drawSpecial(): SpecialCard {
  return SPECIAL_CARDS[Math.floor(Math.random() * SPECIAL_CARDS.length)];
}

export function pickTheme(previous?: string): string {
  const choices = THEMES.filter((theme) => theme !== previous);
  return choices[Math.floor(Math.random() * choices.length)];
}

export function isSpecialCard(value: string): value is SpecialCard {
  return (SPECIAL_CARDS as readonly string[]).includes(value);
}

export const LETTER_COUNTS: Record<string, number> = {
  A: 8, B: 4, C: 6, D: 5, E: 8, F: 4, G: 4, H: 3, I: 6, J: 2, K: 2,
  L: 5, M: 5, N: 5, O: 6, P: 5, Q: 2, R: 6, S: 6, T: 6, U: 4, V: 3,
  W: 1, X: 1, Y: 1, Z: 1,
};

export const THEMES = [
  "Quel animal vit dans l’eau ?",
  "Quel animal peut-on voir dans une ferme ?",
  "Quel animal sait voler ?",
  "Quel métier peut-on exercer dehors ?",
  "Quel métier aide les autres ?",
  "Quel pays peut-on visiter en Europe ?",
  "Quelle ville française aimerais-tu visiter ?",
  "Quel prénom peux-tu donner à un personnage ?",
  "Quelle marque trouve-t-on dans un supermarché ?",
  "Quel sport se joue avec un ballon ?",
  "Quel film peut-on regarder en famille ?",
  "Quel instrument a des cordes ?",
  "Quel fruit peut-on manger au goûter ?",
  "Quel légume peut-on mettre dans une soupe ?",
  "Quelle chanson connais-tu par cœur ?",
  "Quelle couleur peut-on voir dans un arc-en-ciel ?",
  "Quel objet trouve-t-on dans une cuisine ?",
  "Quelle plante peut pousser dans un jardin ?",
  "Quel outil sert à bricoler ?",
  "Quel moyen de transport peut-on prendre en voyage ?",
  "Quel vêtement met-on quand il fait froid ?",
  "Que peut-on manger au petit-déjeuner ?",
  "Quel personnage historique as-tu étudié à l’école ?",
  "Qu’emportes-tu pour une journée à la plage ?",
  "Quel objet peux-tu trouver dans un sac d’école ?",
  "Quel animal est actif pendant la nuit ?",
];

export const SPECIAL_CARDS = [
  "joker", "exchange", "forced_draw", "pass",
  "double_discard", "steal", "reverse", "block",
] as const;

export type SpecialCard = (typeof SPECIAL_CARDS)[number];

export function penaltyForLetter(letter: string | null): number {
  if (!letter) return 0;
  const penalties: Record<string, number> = {
    K: 1,
    Q: 1,
    W: 2,
    Y: 2,
    X: 3,
    Z: 3,
  };
  return penalties[letter.toLocaleUpperCase("fr")] ?? 0;
}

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

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 7;

export function generateRoomCode(): string {
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = "";
  for (const byte of bytes) code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
  return code;
}

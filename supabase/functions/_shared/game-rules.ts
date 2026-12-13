export const DEFAULT_PLAYER_CAPACITY = 16;
export const MAX_PLAYER_CAPACITY = 32;

export const LETTER_COUNTS: Record<string, number> = {
  A: 8, B: 4, C: 6, D: 5, E: 8, F: 4, G: 4, H: 3, I: 6, J: 2, K: 5,
  L: 5, M: 5, N: 5, O: 6, P: 5, Q: 5, R: 6, S: 6, T: 6, U: 4, V: 3,
  W: 2, X: 2, Y: 2, Z: 2,
};

export const THEMES_BY_MODE = {
  enfant: [
    "Animaux de la ferme", "Animaux du zoo", "Animaux de compagnie", "Oiseaux",
    "Insectes", "Dinosaures", "Fruits", "Légumes", "Couleurs", "Jours de la semaine",
    "Chiffres", "Prénoms", "Métiers", "Sports", "Jouets", "Dessins animés",
    "Héros de dessins animés", "Chansons pour enfants", "Contes et princesses",
    "Véhicules", "Formes", "Saisons", "Fêtes", "Vêtements", "Parties du corps",
    "École", "Jeux de cour de récré", "Gâteaux", "Boissons", "Pays merveilleux",
  ],
  normal: [
    "Animaux", "Métiers", "Pays", "Capitales", "Villes de France",
    "Prénoms féminins", "Prénoms masculins", "Fruits et légumes",
    "Marques", "Sports", "Films", "Chansons", "Instruments de musique",
    "Couleurs", "Moyens de transport", "Vêtements", "Personnages de fiction",
    "Plantes et fleurs", "Parties du corps", "Boissons",
    "Dessins animés", "Jeux vidéo", "Personnages de bande dessinée",
    "Chanteuses", "Chanteurs", "Chanteurs français", "Groupes de musique",
    "Célébrités françaises", "Personnages historiques",
    "Choses qu'on trouve dans une cuisine", "Objets qui collent",
    "Trucs qui puent", "Objets qui piquent", "Objets qui vibrent",
    "Choses qui grattent", "Choses qui brillent", "Trucs qui tombent en panne",
    "Objets qu'on trouve dans un sac", "Objets trouvés dans une poche",
    "Choses qu'on ne dit pas à son patron", "Choses qu'on ne dit pas à ses parents",
    "Excuses pour être en retard", "Prétextes pour sortir du lit",
    "Choses qu'on fait quand on s'ennuie", "Choses qu'on cache dans un tiroir",
    "Trucs que les enfants cassent toujours", "Objets qu'on perd souvent",
    "Raisons de se disputer", "Choses qui rendent de mauvaise humeur",
    "Choses qui font rire", "Mots difficiles à prononcer",
    "Mots qui font rigoler", "Choses qu'on copie à l'école",
    "Sujets d'examens", "Choses qu'on apprend par cœur",
    "Trucs qu'on oublie avant de partir", "Choses qu'on achète pour rien",
    "Objets qu'on garde par sentimentalité", "Choses au fond d'un placard",
    "Trucs trouvés sous le canapé", "Choses au fond du frigo",
    "Choses qu'on voudrait changer chez soi", "Tâches ménagères détestées",
    "Noms de films trop longs", "Répliques de films cultes",
    "Choses qu'on dit toujours", "Mots utilisés à toutes les sauces",
    "Gestes qu'on fait sans s'en rendre compte", "Habitudes bizarres",
    "Choses interdites chez la grand-mère", "Cadeaux qu'on ne veut jamais recevoir",
    "Choses qu'on fait avant une fête", "Choses qui sentent bon",
    "Trucs qui font peur la nuit", "Bruits ennuyeux", "Choses lentes",
    "Choses très rapides", "Choses fragiles", "Choses solides",
    "Choses qui piquent les yeux", "Choses qu'on attrape au supermarché",
    "Aliments qu'on refuse de goûter", "Plats d'hiver", "Desserts",
    "Épices et condiments", "Plats qu'on rate toujours",
    "Voyages inoubliables", "Lieux de vacances", "Activités à la plage",
  ],
  humour: [
    "Trucs qui puent", "Objets qui collent", "Choses qu'on ne dit pas à son patron",
    "Excuses bidon", "Mots qui font rigoler", "Trucs trouvés sous le canapé",
    "Choses interdites chez la grand-mère", "Plats qu'on rate toujours",
    "Habitudes bizarres", "Bruits ennuyeux", "Cadeaux qu'on ne veut jamais recevoir",
    "Choses qu'on cache aux parents", "Danses ringardes", "Coiffures ratées",
    "Mode des années 90", "Choses qu'on fait quand personne ne regarde",
    "Chansons qu'on chante sous la douche", "Danses de mariage",
    "Super-pouvoirs inutiles", "Noms de films trop longs", "Objets qui piquent",
    "Trucs qui tombent en panne", "Choses lentes", "Choses très rapides",
    "Voisins bruyants", "Trucs qu'on fait le lundi", "Allergies bizarres",
    "Phobies improbables", "Arguments de couple", "Messages qu'on n'ose pas envoyer",
    "Prénoms d'animaux de compagnie", "Choses qu'on achète à 3h du matin",
    "Déguisements ratés", "Blagues de papa", "Choses qui sentent bon",
    "Réveils ratés", "Vocabulaire des ados", "Façons de dire bonjour",
    "Objets qu'on garde pour rien", "Techniques de drague ratée",
    "Choses qu'on promet chaque 1er janvier", "Sport olympique imaginaire",
    "Noms d'équipes de foot improbables", "Talent caché", "Choses qui grattent",
    "Vêtements qu'on ne met plus", "Objets qu'on collectionne sans raison",
    "Choses qu'on dit à son chat", "Tâches qu'on reporte depuis des mois",
    "Aliments qu'on refuse de goûter",
  ],
} as const;

export type ThemeMode = keyof typeof THEMES_BY_MODE;

export const THEMES: readonly string[] = THEMES_BY_MODE.normal;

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

export function isResponseAccepted(
  approvals: number,
  eligibleVoters: number,
  deadlineExpired = false,
): boolean {
  return deadlineExpired || hasApprovalMajority(approvals, eligibleVoters);
}

export function drawLetter(deck: string[]): { letter: string; deck: string[] } {
  const availableDeck = deck.length > 0 ? deck : Object.entries(LETTER_COUNTS)
    .flatMap(([letter, count]) => Array.from({ length: count }, () => letter));
  const index = Math.floor(Math.random() * availableDeck.length);
  const nextDeck = [...availableDeck];
  const [letter] = nextDeck.splice(index, 1);
  return { letter, deck: nextDeck };
}

export function createLetterDeck(playerCount: number): string[] {
  const deck = Object.entries(LETTER_COUNTS)
    .flatMap(([letter, count]) => Array.from({ length: count }, () => letter));
  const penaltyLetters = deck.filter((letter) => penaltyForLetter(letter) > 0);
  const targetPenaltyCount = Math.max(penaltyLetters.length, playerCount * 2);
  for (let index = penaltyLetters.length; index < targetPenaltyCount; index += 1) {
    deck.push(penaltyLetters[index % penaltyLetters.length]);
  }
  return deck;
}

export function drawPenaltyLetter(deck: string[], playerCount: number): { letter: string; deck: string[] } {
  const availableDeck = deck.length > 0 ? deck : createLetterDeck(playerCount);
  const penaltyIndices = availableDeck.flatMap((letter, index) =>
    penaltyForLetter(letter) > 0 ? [index] : []
  );
  if (penaltyIndices.length === 0) throw new Error("No penalty letters are available.");
  const index = penaltyIndices[Math.floor(Math.random() * penaltyIndices.length)];
  const nextDeck = [...availableDeck];
  const [letter] = nextDeck.splice(index, 1);
  return { letter, deck: nextDeck };
}

export const MAX_SPECIALS = 3;
export const SPECIAL_DRAW_CHANCE = 0.3;

export function drawSpecial(enabled: readonly string[] = SPECIAL_CARDS): SpecialCard {
  const pool = enabled.filter(isSpecialCard);
  const choices = pool.length > 0 ? pool : SPECIAL_CARDS;
  return choices[Math.floor(Math.random() * choices.length)];
}

export function pickTheme(mode: string = "normal", usedThemes: readonly string[] = []): string {
  const bank = THEMES_BY_MODE[(mode as ThemeMode)] ?? THEMES_BY_MODE.normal;
  const unusedThemes = bank.filter((theme) => !usedThemes.includes(theme));
  const choices = unusedThemes.length > 0
    ? unusedThemes
    : bank.filter((theme) => theme !== usedThemes[usedThemes.length - 1]);
  return choices[Math.floor(Math.random() * choices.length)];
}

export function isSpecialCard(value: string): value is SpecialCard {
  return (SPECIAL_CARDS as readonly string[]).includes(value);
}

export const TARGET_SPECIALS = ["forced_draw", "steal", "block"] as const;

export function specialNeedsTarget(card: string): boolean {
  return (TARGET_SPECIALS as readonly string[]).includes(card);
}

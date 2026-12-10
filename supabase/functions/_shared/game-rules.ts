export const DEFAULT_PLAYER_CAPACITY = 16;
export const MAX_PLAYER_CAPACITY = 32;

export const LETTER_COUNTS: Record<string, number> = {
  A: 8, B: 4, C: 6, D: 5, E: 8, F: 4, G: 4, H: 3, I: 6, J: 2, K: 5,
  L: 5, M: 5, N: 5, O: 6, P: 5, Q: 5, R: 6, S: 6, T: 6, U: 4, V: 3,
  W: 2, X: 2, Y: 2, Z: 2,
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
  "Quel talent inutile aimerais-tu maîtriser parfaitement ?",
  "Quelle invention rendrait les lundis plus agréables ?",
  "Quel objet du quotidien ferait un excellent collègue ?",
  "Quel animal aurait le meilleur sens de l’humour ?",
  "Quel nom donnerais-tu à un pigeon très important ?",
  "Quelle chanson lancerais-tu pour une entrée spectaculaire ?",
  "Quel plat mériterait d’être servi avec une fanfare ?",
  "Quel super-pouvoir serait le moins pratique au quotidien ?",
  "Quel bruit ferait une porte magique en s’ouvrant ?",
  "Quel accessoire devrait être obligatoire pour les réunions ?",
  "Quelle excuse farfelue donnerais-tu pour arriver deux minutes en retard ?",
  "Quel objet choisirais-tu comme trophée pour une compétition absurde ?",
  "Quel animal ferait le pire assistant personnel ?",
  "Quelle application imaginaire résoudrait un petit problème de ta journée ?",
  "Quel métier inventerais-tu pour un robot très maladroit ?",
  "Quel mot inventerais-tu pour décrire le vendredi à 16 heures ?",
  "Quelle règle drôle ajouterais-tu à une soirée jeux ?",
  "Quel personnage de fiction inviterais-tu à un pique-nique ?",
  "Quel déguisement choisirais-tu pour passer incognito dans un magasin ?",
  "Quel animal serait le meilleur guide touristique ?",
  "Quel objet sur un bureau pourrait raconter la meilleure histoire ?",
  "Quel sport inventerais-tu avec des coussins ?",
  "Quelle récompense remettrais-tu pour une sieste réussie ?",
  "Quel titre donnerais-tu à un film sur ta dernière journée ?",
  "Quel aliment serait le plus drôle s’il devenait géant ?",
  "Quelle chose minuscule mériterait une cérémonie officielle ?",
  "Quel véhicule choisirais-tu pour traverser ton quartier en fanfare ?",
  "Quel personnage historique aimerais-tu voir commenter un match ?",
  "Quel bruit devrait remplacer la sonnerie du téléphone ?",
  "Quelle mission confierais-tu à un écureuil très motivé ?",
  "Quel objet deviendrait le roi d’une maison ?",
  "Quel animal serait le plus convaincant en costume-cravate ?",
  "Quel prénom donnerais-tu à un cactus de bureau ?",
  "Quel plat préparerais-tu pour impressionner un extraterrestre ?",
  "Quel pays imaginaire visiterais-tu le temps d’un week-end ?",
  "Quel jeu transformerais-tu en discipline olympique ?",
  "Quelle invention rendrait les files d’attente amusantes ?",
  "Quel animal choisirais-tu comme copilote ?",
  "Quel accessoire transformerait une journée ordinaire en aventure ?",
  "Quelle chose te fait rire même quand tu connais déjà la blague ?",
  "Quel son ferait un dragon enrhumé ?",
  "Quel animal devrait présenter la météo ?",
  "Quel objet de cuisine ferait une bonne mascotte ?",
  "Quel slogan donnerais-tu à ton équipe de super-héros ?",
  "Quelle destination choisirais-tu pour une réunion qui aurait pu être un courriel ?",
  "Quel cadeau improbable ferait vraiment plaisir à un collègue ?",
  "Quel aliment mériterait son propre jour férié ?",
  "Quel nom donnerais-tu à une planète de chats ?",
  "Quel rôle choisirais-tu dans un film d’aventure ?",
  "Quelle règle inventerais-tu pour rendre le lundi plus court ?",
  "Quel objet banal deviendrait magique dans tes mains ?",
  "Quel véhicule utiliserais-tu pour une course dans un supermarché ?",
  "Quel talent montrerais-tu dans un concours sans enjeu ?",
  "Quelle expression inventerais-tu pour dire « j’ai besoin d’un café » ?",
  "Quel animal serait le meilleur coach de motivation ?",
  "Quel objet ferait un excellent micro pour une chanson improvisée ?",
  "Quel parfum imaginaire devrait exister ?",
  "Quel gâteau choisirais-tu pour célébrer une petite victoire ?",
  "Quel personnage fictif choisirais-tu pour un dîner ?",
  "Quel personnage de dessin animé serait le meilleur colocataire ?",
  "Quel endroit ordinaire ferait un bon décor de film d’espionnage ?",
  "Quel thème choisirais-tu pour une fête complètement démesurée ?",
  "Quel objet emporterais-tu dans une aventure sans savoir où tu vas ?",
  "Quel animal pourrait gagner un concours de danse ?",
  "Quelle petite tâche du quotidien mériterait un assistant robot ?",
  "Quel nom donnerais-tu à une équipe de grenouilles détectives ?",
  "Quel sujet pourrais-tu expliquer avec un enthousiasme surprenant ?",
  "Quelle invention ferait gagner du temps sans enlever le plaisir ?",
  "Quel animal serait le plus drôle en tant que serveur ?",
  "Quel type de musée absurde aimerais-tu visiter ?",
  "Quelle phrase devrait apparaître sur le t-shirt officiel de ta journée ?",
  "Quel objet te ferait gagner un concours de rangement ?",
  "Quel repas choisirais-tu pour un pique-nique parfait ?",
  "Quel instrument improvisé fabriquerais-tu avec ce qui t’entoure ?",
  "Quelle activité ferait rire tout le monde pendant une pause ?",
  "Quel nom donnerais-tu à une équipe de grenouilles chanteuses ?",
  "Quel personnage de livre inviterais-tu dans ton équipe ?",
  "Quel détail transforme une journée moyenne en bonne journée ?",
  "Quel objet devrait avoir sa propre musique quand on l’utilise ?",
  "Quel talent de cirque aimerais-tu essayer sans public ?",
  "Quelle petite tradition rendrait les réunions plus conviviales ?",
  "Quel animal choisirais-tu pour garder un château ?",
  "Quel métier ferait rêver un chat ?",
  "Quelle chose ordinaire expliquerais-tu en premier à un extraterrestre ?",
  "Quel plat mélangerais-tu à un autre pour créer une recette surprenante ?",
  "Quelle phrase magique t’aiderait à retrouver tes clés ?",
  "Quel personnage ferait un excellent maire d’une ville miniature ?",
  "Quel défi amusant proposerais-tu pour démarrer la journée ?",
  "Quel objet choisirais-tu comme compagnon de voyage ?",
  "Quelle chose collectionnerais-tu si tu avais beaucoup plus de place ?",
  "Quel mot devrait être applaudi chaque fois qu’on le prononce ?",
  "Quel endroit serait idéal pour une chasse au trésor rigolote ?",
  "Quel animal gagnerait un débat juste avec son air sérieux ?",
  "Quelle chanson donnerait envie de ranger sa chambre ?",
  "Quel nom donnerais-tu à un café tenu par des lamas ?",
  "Quel plat apporterais-tu à un concours de cuisine farfelu ?",
  "Quel accessoire porterais-tu pour te sentir immédiatement héroïque ?",
  "Quel objet aurait la meilleure vie secrète quand personne ne regarde ?",
  "Quelle application imaginaire te ferait rire tous les jours ?",
  "Quel souvenir de vacances ferait une bonne anecdote de cinq minutes ?",
  "Quel objet remplacerais-tu par une version gonflable ?",
  "Quel animal choisirais-tu pour annoncer les bonnes nouvelles ?",
  "Quelle récompense donnerais-tu à une journée bien organisée ?",
  "Quel personnage jouerais-tu dans une comédie musicale improvisée ?",
  "Quelle règle adopterais-tu dans un monde où tout le monde parle en rimes ?",
  "Quel bruit devrait accompagner l’arrivée d’un dessert ?",
  "Quel objet du quotidien mérite une ovation ?",
  "Quel lieu transformerais-tu en terrain de jeu géant ?",
  "Quel nom donnerais-tu à une équipe de canards astronautes ?",
  "Quel petit luxe rendrait une journée ordinaire extraordinaire ?",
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

export function drawSpecial(): SpecialCard {
  return SPECIAL_CARDS[Math.floor(Math.random() * SPECIAL_CARDS.length)];
}

export function pickTheme(usedThemes: readonly string[] = []): string {
  const unusedThemes = THEMES.filter((theme) => !usedThemes.includes(theme));
  const choices = unusedThemes.length > 0
    ? unusedThemes
    : THEMES.filter((theme) => theme !== usedThemes[usedThemes.length - 1]);
  return choices[Math.floor(Math.random() * choices.length)];
}

export function isSpecialCard(value: string): value is SpecialCard {
  return (SPECIAL_CARDS as readonly string[]).includes(value);
}

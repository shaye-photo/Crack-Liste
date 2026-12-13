# Crack Liste

Crack Liste is a French, browser-based multiplayer word game. Create a room, invite friends with its code, play a shared theme using letters from your hand, and be the first to empty both your letter and special-card hands.

## What is included

- Anonymous Supabase sign-in and six-character room codes.
- Two to 32 players; rooms start with 16 places, and the host can add places up to the 32-player limit. The host can start after at least two players join.
- Eight letter cards and one random special card per player; every starting hand includes at least one penalty letter.
- A shared theme, a configurable 20/30/45/60-second turn, and a one-letter timeout penalty.
- A player can pass their turn early by drawing one letter; the special Pass card skips without a penalty.
- More than 100 varied French icebreaker prompts, including humorous questions; themes rotate without repetition until the catalogue has been used.
- Other players have eight seconds to vote. If voting finishes early, the word needs approval from strictly more than half of the other players; if the deadline expires first, it is accepted automatically. A rejected word keeps its letter and draws a penalty card.
- Difficult letters can make opponents draw extra cards when the answer is approved: K/Q = 1, W/Y = 2, X/Z = 3. The active player chooses who draws each card and can assign multiple cards to the same opponent.
- Joker (including a pass that avoids a penalty), exchange, forced draw, pass, double discard, steal, reverse, and block cards.
- Realtime room updates and row-level protection so players can only read their own hand.
- Optional peer-to-peer audio shares each player's microphone and game audio (synthesized sounds and radio); both players enable the audio button, and iPhone Safari may require tapping “Activer le son”.

Words are checked for length and starting letter; whether a word belongs to the theme is decided by the players' vote. Dictionary/AI checks and community-created themes are not part of this first version.
If a player has no letters left but still holds an Exchange or Double Discard card, they can discard it without effect so the stated win condition (no letters and no special cards) cannot strand them.

## Run locally

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project's API settings.
3. Install dependencies and start the dev server:

   ```sh
   npm install
   npm run dev
   ```

Without Supabase configuration, the app displays the setup guide instead of opening an online room.

## Configure Supabase

1. Create a Supabase project and enable anonymous sign-ins in **Authentication → Providers**.
2. Apply the database migration in `supabase/migrations/20261206000100_crack_liste.sql` using the Supabase SQL editor or the Supabase CLI:

   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

3. Configure the GitHub Actions secrets `SUPABASE_ACCESS_TOKEN` (a Supabase personal access token) and `SUPABASE_DB_PASSWORD` (the project's database password) in **Settings → Secrets and variables → Actions**. The project reference is configured in the deployment workflow.
4. Run **Actions → Deploy Supabase backend → Run workflow**. This securely links the project, applies the migration, and deploys the server-authoritative game function:

   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   supabase functions deploy game-action
   ```

   The function uses the Supabase-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` server environment variables. Never put the service-role key in `.env` or browser code.
5. Ensure Realtime is enabled for the project. The migration adds the game tables to the `supabase_realtime` publication and configures row-level security. Player hands are never included in the public player list.

## Checks

```sh
npm test
npm run build
```

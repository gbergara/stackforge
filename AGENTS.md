# Stackforge: notes for anyone (person or AI) working on the code

Stackforge is an original browser tycoon game: you run a software company from January 1996, in euros,
starting in any of 321 cities (Spain is the default). TypeScript + Vite + React, built into one HTML file. See the README for what the game does.

## Ground rules

- **Original game.** Don't copy other games' names, art, text or levels.
- **Every formula is a known, cited method.** No home-made maths: use a published algorithm or model, and add
  an entry with references and links to `src/engine/docs.ts` (shown on the Engine screen).
- **History is real.** Products, prices, laws, taxes and market data match their year. Say where numbers come from.
- **Game feel, not a website.** One-screen panels, a HUD, pop-up events, bar graphs for comparisons.
- **The engine is pure.** `src/engine` has no UI or browser code. The UI only calls `act(s, action)` and `tick(s)`.
- **Old saves must keep loading.** Every new field in the game state is optional or gets a default when loaded.
  Never delete or overwrite a player's saves.
- **Accessible.** Text meets WCAG 2.2 AA contrast (4.5:1) in both day and night themes. Every control has a
  name, works with the keyboard and doesn't rely on colour alone.
- **Every change updates every language.** All user-facing text (screens, buttons, tooltips, feed messages, tips)
  goes through `t()` / `tr()`, with the English text as the key and values as `{{placeholders}}`, never glued
  together from pieces. Each language is a JSON file in `src/i18n/locales/` (`es.json`, …): whenever you add or
  change text, add or update its translation in **every** locale file in the same commit.
  `npx vite-node scripts/i18n-keys.ts` lists what each language is missing, and a test fails if any key is missing.
  To add a language, add `src/i18n/locales/<code>.json` with `"_lang": { "name", "flag", "locale" }` and translate.
  The engine translates its messages too (`tr` from `src/i18n/core`, which has no UI code). Text the game *keeps or
  compares* stays English: ids, ledger categories, budget lines, mail folders, moods, job titles in the CV, file
  names. Translate those where they're shown (`tr(key)`), and list the keys in a small `…Labels()` function so the
  language files get them. Module-level UI tables of text use `perLang(() => …)` so they follow a language switch.
  A test plays the same game in English and Spanish and checks that the numbers match.
- **Private.** Never put personal data (names, emails) in code, issues, commits or requests to outside services.

## Checks before every push

```bash
npx tsc -p . --noEmit              # types
npx vitest run                     # unit + integration tests
npm run build                      # dist/index.html
npx vite-node scripts/monkey.ts 1,2,3 4   # random-play bot: must print an empty ISSUES list and 0 cash mismatches
```

New features come with tests that check the parts are connected (engine → action → state → what the UI reads).

## Commits and releases

Push straight to `main`, with history kept linear (`git pull --rebase`). Commit messages are
[Conventional Commits](https://www.conventionalcommits.org), because releases are computed from them:

| Type | Release |
| --- | --- |
| `feat(scope): …` | minor (0.6.0 → 0.7.0) |
| `fix`, `perf`, `revert` | patch (0.6.0 → 0.6.1) |
| `type!:` or a `BREAKING CHANGE:` footer | major |
| `docs`, `ci`, `chore`, `refactor`, `test`, `style`, `build` | none |

Each push to `main` runs `.github/workflows/release.yml`: tests, then semantic-release (tag, `CHANGELOG.md`,
GitHub Release with the built game), then the game is published to https://gbergara.github.io/stackforge/.
Don't edit `CHANGELOG.md` by hand; the commit subject becomes its entry.

## Bugs and tasks live in GitHub issues

<https://github.com/gbergara/stackforge/issues>

- **Found a bug? Open an issue first**, even if you'll fix it right away: what happened, how to reproduce it
  (seed, year, screen), what should have happened.
- Labels: `bug`, `enhancement`, `accessibility`, `documentation`.
- Look for an open issue before creating a new one.
- Reference it in the commit that fixes it: `fix(market): delist a wound-up company (fixes #12)`.
  GitHub closes it when the commit reaches `main`.

```bash
gh issue list -R gbergara/stackforge
gh issue create -R gbergara/stackforge --label bug --title "…" --body "…"
```

## Where things are

| Path | What |
| --- | --- |
| `src/engine/` | the simulation: state, daily tick, actions, every system (hiring, products, finance, markets, life…) |
| `src/engine/data/` | game data: countries, cities, names, equipment, cars, companies |
| `src/engine/docs.ts` | the formula reference shown in the game |
| `src/ui/` | React screens and components; `styles.css` has both themes |
| `src/i18n/` | the translation setup; `locales/*.json` holds one file per language |
| `scripts/` | bots (`monkey.ts`, `sim.ts`, `report.ts`) and helpers |
| `prototype/` | the original prototype: keep it unchanged |

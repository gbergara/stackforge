# Stackforge: notes for anyone (person or AI) working on the code

Stackforge is an original browser tycoon game: you run a software company from January 1996, in euros,
starting in any of 321 cities (Spain is the default). TypeScript + Vite + React, built into one HTML file. See the README for what the game does.

## Ground rules

- **Original game.** Don't copy other games' names, art, text or levels.
- **Every formula is a known, cited method.** No home-made maths: use a published algorithm or model, and add
  an entry with references and links to `src/engine/docs.ts` (shown on the Engine screen).
- **History is real.** Products, prices, laws, taxes and market data match their year. Say where numbers come from.
- **Don't repeat knowledge (DRY).** Keep each business rule, formula, constant, default, label table, formatting helper,
  shared UI piece and translation key in one authoritative place and reuse it from engine, UI and tests instead of
  copying it. Avoid duplicating *knowledge*, not every similar-looking line: don't force an abstraction when two things
  merely look alike or should evolve independently. Shared helpers keep small, behaviour-preserving refactors and tests
  that connect their callers.
- **Game feel, not a website.** One-screen panels, a HUD, pop-up events, bar graphs for comparisons.
- **The engine is pure.** `src/engine` has no UI or browser code. The UI only changes the game through `src/ui/rules.ts`.
- **Old saves must keep loading**, from v0.156 on (what came before was dropped on purpose, #400). Every new field in the
  game state is optional or gets a default. When that isn't enough, add a step to the end of `CONVERSIONS`
  (`src/engine/state.ts`), which takes a save from one format to the next, with a test; never change or remove a step.
  Never delete or overwrite a player's saves: one that can't be loaded is kept as it is, and the game says why.
- **Accessible.** Text meets WCAG 2.2 AA contrast (4.5:1) in both day and night themes. Every control has a
  name, works with the keyboard and doesn't rely on colour alone. `npm run e2e` runs axe-core (`e2e/a11y.html`) on every
  screen and tab in both themes and fails on any WCAG 2.2 A/AA violation. Don't dim text with `opacity`: use the
  `faded` class. A button or link holding an avatar uses `<Av plain />`, and a `Chart` gets a `label` when its series names aren't enough.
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
  `npm run e2e` also opens every screen in Spanish (`e2e/es.html`) and fails on any English text the Spanish file
  translates: show an engine table's label with `tx(x.l)`, not `{x.l}`. Job titles and role names stay in English.
- **Private.** Never put personal data (names, emails) in code, issues, commits or requests to outside services.

## Working on a task

- **Write the brief first.** For an issue or agent task, fill four lines: **Goal / Done means / Leave alone / Ask
  before**. Read the relevant code, tests and docs before asking; answer repository-discoverable questions yourself.
- **Match the process to the risk.** Small reversible changes: do the minimum complete change, run the narrowest
  proof and show the diff. One-way doors — save/storage schema, migrations, deleting behavior or data, releases and
  public actions — get a short plan first: outcome, non-goals, files, load-bearing assumptions and the check that will
  prove it. Stop for approval instead of switching designs silently.
- **Scope guard.** Reuse existing helpers, patterns and test setup. Add a dependency, abstraction or config layer only
  for a second real caller or a stated requirement; remove code you replace unless old-save compatibility is an
  explicit requirement (here it is). Preserve behavior outside the task.
- **Stop after two failed fixes** for the same symptom and report what you tried. Do not keep stacking patches on a
  wrong premise.
- **Tests are proof.** New regression tests should fail on the parent and pass on the fix when practical; extend the
  closest existing test file before creating a new one. Test the reported case, not just a nearby path.
- **Reports.** Lead with what changed, the exact checks run (command and result), decisions made without asking and
  any remaining unverified risk. Don't say fixed unless the reported scenario was checked.
- **Performance work is profile-first.** Report the slowest spots with file/line and expected gain before changing
  them. Do not add a speculative cache; ask whether an existing cache is hiding a slow design. Prefer indexed/flat
  arrays (`peopleById`, `person(s, id)`) and structure-of-arrays to another object scan, and keep replay parity plus
  before/after measurements.
- **Save/storage work is ordering work.** Test delayed async writes, reloads, rollbacks and interrupted transactions,
  not only the happy path; a late write must never overwrite a newer save or a different game.

## Checks before every push

```bash
npm run check                      # lint + format (Biome), fails on any warning; `npm run format` fixes formatting
npx tsc -p . --noEmit              # types
npx vitest run                     # unit + integration tests
npm run check:rules                # after any change in dzygar/game: its format, lint and tests
npm run build:rules                # the rules on Dzygar (needs Rust, https://rustup.rs); again after any change in dzygar/game
npm run build                      # dist/index.html
npm run budget                     # single-file payload + cold-start budget (also inside npm run e2e)
npx vite-node scripts/monkey.ts 1,2,3 4   # random-play bot: must print an empty ISSUES list and 0 cash mismatches
```

**The rules live in Rust, and Dzygar is an upstream engine.** Every action and every day is played by
`dzygar/game/src`, on the [Dzygar](https://github.com/gbergara/dzygar) kernel, and nowhere else (#400). `src/engine` is
what the screens read the game with (figures, estimates, advice, labels), plus new games and loading saves. When a
screen shows a number that a rule also uses, both sides must give the same one: a test plays the action and compares.
`npm run fuzz:rules` tries every action and whole days on companies in unusual states: no crash, no broken number, a
game that still saves and loads, and no text without a translation (CI runs it).

**What a screen works out, it asks the rules (#400).** Odds, estimates and advice come from `ask()` (`src/engine/ask.ts`),
answered by `dzygar/game/src/ask.rs` with one result for everything a panel shows, such as `funding()`. Asking changes
nothing, and an answer is kept until the game changes. Don't add new formulas to `src/engine`: the ones still there are
moving over an area at a time.

Dzygar's own crates (`dzygar-core`, `dzygar-flow`, `dzygar-wasm`, `dzygar-world`) are pinned by release tag in
`dzygar/*/Cargo.toml`. If a fix or low-level capability belongs in the kernel itself (generic state/flow, indexing,
scheduling, WASM bindings or another reusable primitive), contribute it upstream to `gbergara/dzygar` instead of
copying or vendoring the kernel in Stackforge. Test against a local Dzygar checkout with
`DZYGAR=/path/to/dzygar npm run build:rules` (the build swaps the pinned crates for `$DZYGAR/crates/*`), then bump the
pinned tag in `dzygar/*/Cargo.toml` once the upstream change lands. Keep Stackforge's game rules, data and tables in
`dzygar/game` and `dzygar/workforce`.

Biome (`biome.json`) also enforces that `src/engine` never imports React or the UI. Its accessibility rules are errors:
use a real `<button>` (`alink` looks like a link, `linkbtn` like text), a dialog's `Backdrop` from `kit.tsx`, and a
`biome-ignore` with a reason only where a mouse shortcut has a keyboard way next to it (a combobox's options, a chart dot).

New features come with tests that check the parts are connected (engine → action → state → what the UI reads).
Tests play on Dzygar: take `act` and `tick` from `src/testPlay.ts`, not from the engine (after `npm run build:rules`). A
test company needs every field its type requires, because the kernel refuses an incomplete game (`game.badSave`) or action
(`game.badAction`); `cargo run --example why -- game.json` in `dzygar/game` says which field is missing. `testPlay.ts` also
plays one part of a day on its own (`execWeek`, `marketDay`…).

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
GitHub Release with the built game), then `.github/workflows/deploy-pages.yml` publishes two builds to
https://gbergara.github.io/stackforge/: `/` serves the newest release marked stable (`stable/vX.Y.Z`), and
`/latest/` serves the newest build from `main`. Until a release is marked stable, `/` serves the latest build too.
Players switch between stable and latest in the Game menu's Version setting (remembered per browser in
`sf.channel`); the root page redirects a player who chose latest to `/latest/`. Saves record the app version that
wrote them: a newer save in an older build is never overwritten and offers to switch to latest or load a copy as a
new game. Don't edit `CHANGELOG.md` by hand; the commit subject becomes its entry.

**Stable releases.** The *Stability* workflow (`.github/workflows/stability.yml`, run by hand from the Actions tab)
tests one release (default: the latest) the way game studios test a build: lint, types, tests, build, e2e; the
random-play bot on several seeds for decades (50 years by default), and on two seeds (`ceo-9`, `ceo-10`) for 10 years the good-CEO
bot (`BOT=ceo`: it decides by searching ahead on copies of the game); determinism and save-and-resume
(`scripts/stability.ts`); a 300-person company within a time budget per game day; the bug sweep; and a long simulated
playthrough. Each soak seed keeps its bot log and screenshots of every screen at the end of its game
(`e2e/shots.mjs`, Playwright) as an artifact: a day when it passes, 30 days when it fails. If everything passes and you ticked *Mark the release stable* (off by default), it marks that release stable: a tag `stable/vX.Y.Z`, "✅ stable" on its GitHub Release
and on its heading in `CHANGELOG.md` (the one automated edit to it), then it calls `deploy-pages.yml` to republish
Pages with that release at `/`. Run `scripts/stability.ts` locally after changes
to the save format or anything random.

**Pull requests** (agents working in parallel may use them instead of pushing): branch from `main` and open a PR to
`main`. PRs are **rebase-merged**: every commit lands on `main` unchanged and semantic-release reads each one, so
**every commit message** (and the PR title) must be a Conventional Commit (`fix(market): … (fixes #12)`). Keep the
branch linear: to catch up with `main`, `git rebase origin/main` and `git push --force-with-lease`; never merge `main`
into the branch. Squash fix-up commits before asking for review. `.github/workflows/ci.yml` runs on every PR: the
commit-message check, types, tests, build, the random-play bot and e2e. Merging is a push to `main`, so `release.yml`
then tests again, releases and publishes. Keep a PR to one issue, and never merge your own PR unless the maintainer
asked you to.

## Bugs and tasks live in GitHub issues

<https://github.com/gbergara/stackforge/issues>

### How to pick work

1. **The order is set by priority labels.** `P1` = now, `P2` = next, `P3` = later, `P4` = last (after the engine
   is complete). Pinned issue **#40 "Backlog in priority order"** lists every open issue, highest first; within
   a label, take them in that order. Bugs found while playing jump to the top of `P1`.
2. **Skip locked issues.** Before starting, check the labels. An issue with another agent's lock (`claude_locked`,
   `openai_locked`, …) is being worked on: leave it alone unless the maintainer says otherwise.
3. **Lock what you take.** Add your own lock label when you start (`gh issue edit N --add-label claude_locked`),
   one issue or one small chain of dependent issues at a time. Remove the lock if you stop without finishing.
4. **Finish it properly:** the checks below, every locale file updated, tests that connect engine → action →
   state → UI, then a commit that says `fixes #N` (GitHub closes the issue when it reaches `main`).
5. **Keep #40 current:** when you open, close or re-prioritise an issue, update its list and the `P` label.

```bash
gh issue list -R gbergara/stackforge --label P1                      # what's next
gh issue list -R gbergara/stackforge --label claude_locked           # taken by Claude
gh issue list -R gbergara/stackforge --label openai_locked           # taken by an OpenAI agent
gh issue view 40 -R gbergara/stackforge                              # the full order
gh issue edit 15 -R gbergara/stackforge --add-label claude_locked    # take one
gh issue create -R gbergara/stackforge --label bug --label P1 --title "…" --body "…"
```

### Rules for issues

- **Found a bug? Open an issue first**, even if you'll fix it right away: what happened, how to reproduce it
  (seed, year, screen), what should have happened. Give it a `P` label.
- Labels: type (`bug`, `enhancement`, `accessibility`, `documentation`, `tooling`), priority (`P1`–`P4`), lock
  (`claude_locked`, `openai_locked`).
- Look for an open issue before creating a new one.
- Reference it in the commit that fixes it: `fix(market): delist a wound-up company (fixes #12)`.
- One issue per commit where you can, so releases and the changelog stay readable.

## Where things are

| Path | What |
| --- | --- |
| `src/engine/` | the game's state and types, new games, loading saves, and what the screens work out from the game |
| `src/engine/data/` | game data: countries, cities, names, equipment, cars, companies |
| `src/engine/docs.ts` | the formula reference shown in the game |
| `dzygar/game/` | the rules, in Rust on the [Dzygar](https://github.com/gbergara/dzygar) kernel: every action and the daily tick, for every system (hiring, products, finance, markets, life…) |
| `src/testPlay.ts` | how the tests and the bots play: `act`, `tick` and single parts of a day |
| `src/ui/rules.ts` | where the screens hand actions and days to the kernel and get back what changed |
| `src/ui/` | React screens and components; `styles.css` has both themes |
| `src/i18n/` | the translation setup; `locales/*.json` holds one file per language |
| `scripts/` | bots (`monkey.ts`, `sim.ts`, `report.ts`) and helpers |
| `prototype/` | the original prototype: keep it unchanged |

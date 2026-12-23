# Stackforge

A browser tycoon game: you start alone in January 1998 with a little money and no computer, and try to grow a
software company into the world's number one. Money is in euros and you start in Spain by default, but any city
in the world works. History plays out as it happened: the dot-com crash, smartphones, cloud and more.

Every formula in the simulation is a known, cited model (search theory, depreciation, labour-market and
queueing models, and so on). You can see them all in the game, on the **Engine** screen, with links to the sources.

## Run it locally

You need [Node.js](https://nodejs.org/) 22 or newer (CI uses 26).

```sh
git clone https://github.com/gbergara/stackforge.git
cd stackforge
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173). The page reloads by itself as you change the code.

To play without a dev server, build the game once:

```sh
npm run build
```

This makes a single file, `dist/index.html`, with everything inside it. Open it in any browser (double-click it)
and play offline. Each [release](https://github.com/gbergara/stackforge/releases) also has this file attached
as `stackforge-vX.Y.Z.html`, so you can download a version and play it without installing anything.

### Saves

The game saves in your browser's storage (IndexedDB, with a copy in localStorage), and that storage
belongs to the page's address. So a game saved at `localhost:5173` isn't visible from `dist/index.html`
or from the online version, and the other way round. To move a game, use **Save to file** in the game and then
**Load from file** where you want to continue. Saving to a file now and then is a good idea anyway: clearing
browser data deletes the browser's copy.

## Checks

```sh
npm run typecheck        # TypeScript, strict
npm test                 # unit and integration tests (vitest)
npm run build            # the single-file game in dist/
```

Bots that play the game, for finding bugs and checking balance:

```sh
npm run sim -- 3 6 fresh                     # world (seed) 3 plays 6 years from zero, printing what happens
npx vite-node scripts/monkey.ts 1,2,3 4      # random actions on worlds 1–3 for 4 years; lists broken rules
npx vite-node scripts/report.ts 10 11,12,13  # three strategies × three worlds × 10 years, as JSON in shots/
```

## Code layout

- `src/engine/`: the simulation. Pure TypeScript with no browser code. The UI only calls `act(state, action)` and
  `tick(state)`. `docs.ts` holds the Engine screen's description of every formula.
- `src/engine/data/`: historical data (gear and prices by year, cities, countries, roles).
- `src/ui/`: the React interface.
- `scripts/`: bots and tools.
- `prototype/`: the first single-file prototype, kept as the reference for how the game should feel.

## Commits and releases

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), because versions are
computed from them: `type(scope): summary`, e.g. `feat(offices): estate agents search to a brief`.

| Type | Release |
| --- | --- |
| `feat` | minor (0.3.0 → 0.4.0) |
| `fix`, `perf`, `revert` | patch (0.3.0 → 0.3.1) |
| `type!:` or a `BREAKING CHANGE:` footer | major |
| `docs`, `ci`, `chore`, `refactor`, `test`, `style`, `build` | none on their own |

Work goes straight to `main`. Every push to `main` runs the **Release** workflow (`.github/workflows/release.yml`,
config in `.releaserc.json`):
1. It typechecks, tests and builds.
2. If that passes, semantic-release reads the commits since the last `v*` tag and picks the next version.
3. It writes that version to `package.json`, adds the release notes to `CHANGELOG.md` and commits both as
   `chore(release): vX.Y.Z [skip ci]`.
4. It tags the version and publishes a GitHub Release with the built game attached.

So pull before you push again (`git pull --ff-only`). Never edit `CHANGELOG.md` by hand: write a clear commit
subject instead, since it becomes the entry. The game shows its version at the bottom of the sidebar.

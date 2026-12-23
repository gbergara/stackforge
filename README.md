# Stackforge

A browser tycoon game: you start alone in January 1996 with a little money and no computer, and try to grow a
software company into the world's number one. Money is in euros and you start in Spain by default, but any city
in the world works. History plays out as it happened: the dot-com crash, smartphones, cloud and more.

Every formula in the simulation is a known, cited model (search theory, depreciation, labour-market and
queueing models, and so on). You can see them all in the game, on the **Engine** screen, with links to the sources.

## How to play (no installing, no technical knowledge needed)

The whole game is **one file**. You download it once and open it in your web browser, like a document.
It works on Windows, Mac and Linux, with Chrome, Edge, Firefox or Safari, and without an internet connection.

### 1. Download the game

1. Go to the **[Releases page](https://github.com/gbergara/stackforge/releases/latest)**.
2. Under **Assets**, near the bottom, click the file called **`stackforge-v….html`** (for example
   `stackforge-v0.3.0.html`). Your browser downloads it, usually into your **Downloads** folder.
   - Ignore the files called "Source code". You don't need them.
   - If your browser asks whether to keep the file, choose **Keep**. It's a normal web page.

### 2. Open it

- **Windows:** open your **Downloads** folder and **double-click** the file. It opens in your browser.
  If it opens in something else, right-click it, choose **Open with** and pick your browser (Chrome, Edge or Firefox).
- **Mac:** open **Finder → Downloads** and **double-click** the file. It opens in Safari or your usual browser.
  To use another browser, right-click the file, choose **Open With** and pick one.

A new game starts straight away. Press the **space bar** to pause and **1–4** to change the speed.
The game menu is the **☰ button at the top right**. That's where you save, load and start a new game.

Tip: drag the file somewhere you'll find it again, such as your Desktop. Always open it **from the same place**
(see "Your saved games" below for why).

### 3. Your saved games

- The game **saves by itself** as you play, inside your browser. Close it whenever you like. The next time you
  open the same file in the same browser, your game is there.
- Your browser's copy is tied to **that file in that place, in that browser**. If you move the file, open it in
  another browser or on another computer, or clear your browser's history and data, it won't find your game.
- So now and then, open the **☰ menu** (top right) and click **Save to file**. This downloads a small save file you can keep
  anywhere. To carry on from it (after an update, on another computer or in another browser), open the game
  and use **Load from file** in the same menu.

### 4. Updating to a new version

New versions appear on the [Releases page](https://github.com/gbergara/stackforge/releases), each with a list
of what changed. To update:
1. In the game you're playing now, click **☰ → Save to file**.
2. Download the new `stackforge-v….html` and open it.
3. Click **☰ → Load from file** and pick the save file from step 1.

The version you're playing is shown at the bottom left of the game.

### If something goes wrong

- **The page is blank or says it can't run:** use a recent Chrome, Edge, Firefox or Safari. Very old browsers
  can't run it.
- **"This file can't be opened safely" or a warning:** the file is a plain web page with nothing to install.
  Choose to keep or open it.
- **My game is gone:** open the game from the same place and browser you used before. If you saved to a
  file, use **Load from file**.

## For developers: run it from the source code

You need [Node.js](https://nodejs.org/) 22 or newer (CI uses 26) and git.

```sh
git clone https://github.com/gbergara/stackforge.git
cd stackforge
npm install
npm run dev        # then open the address it prints, usually http://localhost:5173
```

The page reloads by itself as you edit. `npm run build` makes the single-file game in `dist/index.html`.
A game saved at `localhost:5173` lives in that address's storage, so it isn't visible from `dist/index.html` or
a downloaded release. Use Save to file and Load from file to move it.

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

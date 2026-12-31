# 🏗️ Stackforge

**Stackforge is a free browser tycoon game: build a software company from nothing into the biggest in the world.**

It's January 1996. You've just left school, you live with your parents, you have a little money saved from summer jobs
and **no computer**. Buy a second-hand PC, fix websites for the bakery round the corner, register a company,
build your first product, hire your first person… and keep going for decades, through the dot-com boom and bust,
smartphones, the cloud, the 2008 crisis, COVID and the AI era.

**Play now:** https://gbergara.github.io/stackforge/ — free, no install, and your game stays in your browser.

🌍 Start in Spain or in any city in the world · 💶 money in euros · 🕹️ plays in your browser, even offline ·
🆓 free, nothing to install

> 📚 Every formula in the game is a real, published model (economics, management, statistics), never a made-up
> number. Open the **Engine** screen in the game to see each one, with links to its source.

## ✨ What you can do

### 🧑‍💻 Start from zero
- Begin with no experience and no computer: buy a second-hand 486, or a brand-new machine if you can afford it.
- Take freelance **gigs** from local shops, bars and law firms: websites, PC set-ups, online payments.
- Or **get a job** at a company: apply, interview, get promoted, ask for raises, or quit to go solo.
- **Register a company** (sole trader, limited company or corporation), open a business bank account, pay
  self-employed social security and taxes. Working unregistered is tolerated, up to a limit.

### 📦 Build products
- Make **websites, business web apps, online shops, desktop software, communities, mobile apps, developer APIs, video games and AI assistants**, each when it really became possible, and sell them by subscription, freemium, licence or ads.
- Choose your **tech stack** (PHP, Java, Ruby, Node, React, the cloud…) as it appears in history.
- Run betas, launch, ship new versions, fix bugs, keep servers up, answer support, set prices.
- Watch users arrive (Bass diffusion), churn, rate you and review you in the press. Rivals compete for your market.
- Do **research** and market research, follow the **hype cycle**, sell or shut down products, **buy other companies**.
- Build business software for one **industry** (retail, health, finance…) with its own market size, prices and laws
  (PCI DSS, GDPR, DORA…); the Industries screen compares them and shows what selling to each means.
- **Rewrite** a layer onto new technology as the market moves to phones. Users of an installed app move to the new
  version over time; keep the old one running or switch it off with notice, and some users leave.
- Your **reputation** follows what users think of your products and how many use them, plus launches, reviews and outages.

### 👥 Grow a team
- Post jobs, use recruiters, interview, negotiate salaries and **hire** around the world: as employees, contractors
  or through an employer-of-record, with **legal entities** in each country.
- Hire across **specialist roles**: backend, front-end, full-stack and mobile developers, QA, designers, ops,
  SREs, DBAs, security engineers, product managers, support… Team → Roles maps who does what, and how fast.
- Everyone has skills that grow as they work: code, design, ops, sales, leadership, support, reliability, security
  and database.
- Organise **teams and departments**: engineering, design, QA, sales, marketing, support, ops, finance, HR, legal…
- Team leads, managers and an **executive team** (CTO, CFO, General Counsel…) with OKRs and executive meetings.
- **Delegate** hiring, budgets, holidays, promotions and probation reviews, or do it all yourself.
- Morale, fatigue, holidays, sick days, training, mentoring, promotions, pay reviews, resignations and
  competing offers. People have hidden potential, side skills and opinions.
- Company events, quarterly **all-hands**, perks, remote / hybrid / on-site work.

### 🏢 Offices and equipment
- Work from your bedroom, then a coworking desk, then **rent or buy offices** in any city, with renovation and
  subletting. Open branches abroad and move people between them.
- **Estate agents** with different fees, reach and skills search for offices and homes to your brief.
- Buy **computers, monitors, desks and chairs** from each era: old machines slow your team down.

### 💰 Money
- Monthly accounts, cash forecasts, unit economics and a CFO's advice.
- **Bank loans** (credit scoring with Altman Z''), late-paying clients, invoices and collections.
- **Venture funding** from angels to Series C, and an **IPO**.
- Corporate tax and employer social security **country by country**. Run out of cash and you face late wages,
  insolvency and being wound up.

### 🏠 Your own life
- Your personal account, salary, living costs and an overdraft that costs real interest.
- Rent or buy a home, move city, buy homes to let, follow the **housing market**, buy a car.

### 🌍 The world
- **321 cities in 198 countries**, with their own prices, salaries, holidays, laws and taxes.
- The economy moves with real **GDP growth** each year, plus tech booms and busts.
- A **world ranking** of software companies: start at #1,000,000 and climb to #1.

### 🎮 Game feel
- One screen per topic, a HUD with your key numbers, events that pop up and ask you to decide.
- Pause with **space**, change speed with **1–4**, search everything with **⌘K / Ctrl+K**.
- Every screen and tab is in the address, so a reload or a shared link opens the same place.
- **English and Spanish**, day and night themes, and accessible to WCAG 2.2 AA (checked on every screen).
- **Autosave**, save files, and an Engine screen that shows the maths behind every number.

## 🚀 How to play

### 🌐 The easiest way: play online

**👉 https://gbergara.github.io/stackforge/**

Open that link in Chrome, Edge, Firefox or Safari and play. Nothing to install, it's always the latest version
and your game is saved in your browser, so it's still there when you come back. Bookmark it.

If you'd rather play offline, there are two more ways:

### 🅰️ Option A: play on your own computer, always up to date

You install two free programs once, then you only ever double-click one file.

**First time only (about 10 minutes):**

1. **Install Node.js** (it runs the game on your computer): go to **https://nodejs.org**, click the big
   **LTS** button, open the file it downloads and click **Next / Continue** until it finishes.
2. **Install Git** (it fetches new versions):
   - 🪟 **Windows:** go to **https://git-scm.com/download/win**, download it, open it and click **Next** on every
     screen (the default choices are fine).
   - 🍎 **Mac:** open the **Terminal** app (press ⌘ Space, type *Terminal*, press Enter), type `git --version`
     and press Enter. If your Mac offers to install the "command line developer tools", click **Install**.
3. **Get the game:**
   - 🪟 **Windows:** open the **Start** menu, type *Git Bash* and open it.
   - 🍎 **Mac:** open **Terminal** as in step 2.

   Then copy this line, paste it into the window and press **Enter**:

   ```sh
   git clone https://github.com/gbergara/stackforge.git
   ```

   That creates a folder called **stackforge** in your user folder (on Windows `C:\Users\<you>\stackforge`,
   on a Mac your home folder in Finder). You can close the window now.

**Every time you want to play:**

- 🪟 **Windows:** open the **stackforge** folder and double-click **`play.bat`**.
- 🍎 **Mac:** open the **stackforge** folder and double-click **`play.command`**. The first time, macOS may say it's
  from an unidentified developer: right-click the file, choose **Open**, then **Open** again. After that a
  double-click works.

A black window opens. It checks for a new version, gets the game ready (the first time takes a minute) and then
opens the game in your browser at **http://localhost:4173**. **Leave the black window open while you play.**
When you're done, close the browser tab and then the black window.

That's it: each time you start it this way, you get the newest version, and your game is still there.

### 🅱️ Option B: download one file (nothing to install)

The whole game is also available as **one file** that opens in your web browser like a document, even offline.

1. Go to the **[Releases page](https://github.com/gbergara/stackforge/releases/latest)**.
2. Under **Assets**, near the bottom, click the file called **`stackforge-v….html`** (for example
   `stackforge-v0.3.0.html`). Your browser downloads it, usually into your **Downloads** folder.
   - Ignore the files called "Source code". You don't need them.
   - If your browser asks whether to keep the file, choose **Keep**. It's a normal web page.
3. Open it:
   - 🪟 **Windows:** open your **Downloads** folder and **double-click** the file. If it opens in something else,
     right-click it, choose **Open with** and pick your browser (Chrome, Edge or Firefox).
   - 🍎 **Mac:** open **Finder → Downloads** and **double-click** the file. To use another browser, right-click it,
     choose **Open With** and pick one.

Tip: move the file somewhere you'll find it again, such as your Desktop, and always open it **from that place**.

To update with this option, see "Updating to a new version" below.

### 🎮 Playing

A new game starts straight away. Press the **space bar** to pause and **1–4** to change the speed.
The game menu is the **☰ button at the top right**: that's where you save, load, start a new game and pick
the language (🇬🇧 English / 🇪🇸 Español). The version you're playing is shown at the bottom left.

### 💾 Keeping your game from one day to the next

- **The game saves by itself** while you play (every game month, and when you close the tab). There's nothing to
  click. Come back tomorrow, next week or next month and carry on where you left off.
- Your browser keeps that save for **one address in one browser**:
  - Online: always **https://gbergara.github.io/stackforge/**, in the same browser.
  - Option A: always **http://localhost:4173**, which `play.bat` / `play.command` always uses, in the same browser.
  - Option B: the **same file in the same place**, in the same browser.

  Open the game another way (another browser, another computer, a moved file, a different address) and it
  starts a new game instead. Your old one is still safe where it was.
- ⚠️ Clearing your browser's history and site data deletes the browser's copy. So now and then (say, once a week)
  open **☰ → Save to file**. It downloads a small save file you can keep anywhere (your Documents folder, a USB stick,
  cloud storage). To carry on from it on another computer or browser, open the game and use **☰ → Load from file**.
- You can keep **several games**: they're all listed in the **☰** menu, and starting a new game never deletes the old one.

### 🔄 Updating to a new version

- **Online:** nothing to do. A new version appears there a few minutes after it's released; reload the page.
- **Option A:** nothing to do. Every time you start the game with `play.bat` / `play.command`, it updates itself
  and keeps your game.
- **Option B:** new versions appear on the [Releases page](https://github.com/gbergara/stackforge/releases), with a
  list of what changed.
  1. In the game you're playing now, click **☰ → Save to file**.
  2. Download the new `stackforge-v….html` and open it.
  3. Click **☰ → Load from file** and pick the save file from step 1.

### 🆘 If something goes wrong

- **The black window says Node.js isn't installed:** do step 1 of Option A, then double-click `play` again.
- **The black window says the port is already in use:** the game is already running in another black window.
  Use that one, or close it and try again.
- **"Couldn't update":** you'll play the version you have. It usually means no internet connection right now.
- **The page is blank or says it can't run:** use a recent Chrome, Edge, Firefox or Safari.
- **My game is gone:** open the game the same way and in the same browser as before (see "Keeping your game"
  above). If you saved to a file, use **☰ → Load from file**.

## 🛠️ For developers: run it from the source code

You need [Node.js](https://nodejs.org/) 22 or newer (CI uses 26), [Rust](https://rustup.rs) and git.

```sh
git clone https://github.com/gbergara/stackforge.git
cd stackforge
npm install
rustup target add wasm32-unknown-unknown
npm run build:rules   # the game's rules, in Rust (a few minutes the first time)
npm run dev        # development server with live reload, usually http://localhost:5173
npm run play       # the built game at http://localhost:4173, as players run it
npm run update     # git pull + npm install
```

The page reloads by itself as you edit. `npm run build` makes the single-file game in `dist/index.html`.
A game saved at `localhost:5173` lives in that address's storage, so it isn't visible from `dist/index.html` or
a downloaded release. Use Save to file and Load from file to move it.

## ✅ Checks

```sh
npm run check            # lint and format (Biome)
npm run typecheck        # TypeScript, strict
npm test                 # unit and integration tests (vitest)
npm run build            # the single-file game in dist/
npm run e2e              # every screen and tab in a real browser, plus accessibility (axe-core) in both themes
```

**Stability:** the *Stability* workflow (Actions tab, run by hand) tests a release the way game studios test a build:
all the checks above, the random-play bot on ten worlds for 80 years, determinism and save-and-resume
(`scripts/stability.ts`), a 300-person company against a time budget per game day, and a long playthrough. If you
tick *Mark the release stable* and everything passes, the release gets a `stable/vX.Y.Z` tag and "✅ stable" on its
GitHub Release and in `CHANGELOG.md`. A failed soak keeps the bot's action log and the game state to download.

Bots that play the game, for finding bugs and checking balance:

```sh
npm run sim -- 3 6 fresh                     # world (seed) 3 plays 6 years from zero, printing what happens
npx vite-node scripts/monkey.ts 1,2,3 4      # random actions on worlds 1–3 for 4 years; lists broken rules
npx vite-node scripts/report.ts 10 11,12,13  # three strategies × three worlds × 10 years, as JSON in shots/
```

## 🗂️ Code layout

- `dzygar/game/`: the rules, in Rust on the [Dzygar](https://github.com/gbergara/dzygar) kernel. Every action and every
  day of the game is played here.
- `src/engine/`: what the screens read the game with. Pure TypeScript with no browser code: the state, new games, loading
  saves, estimates and advice. `docs.ts` holds the Engine screen's description of every formula.
- `src/engine/data/`: historical data (gear and prices by year, cities, countries, roles).
- `src/ui/`: the React interface (`kit.tsx` and `skills.tsx` hold shared pieces).
- `src/i18n/`: translations; `locales/*.json` holds one file per language.
- `scripts/`: bots and tools.
- `prototype/`: the first single-file prototype, kept as the reference for how the game should feel.

## 🏷️ Commits and releases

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
5. It publishes the game to GitHub Pages: https://gbergara.github.io/stackforge/ (Settings → Pages → Source must be
   **GitHub Actions**, set once).

So pull before you push again (`git pull --ff-only`). Never edit `CHANGELOG.md` by hand: write a clear commit
subject instead, since it becomes the entry. The game shows its version at the bottom of the sidebar.

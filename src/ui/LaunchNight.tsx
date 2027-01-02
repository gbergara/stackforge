// [#414] Launch night: plan it, go on stage, choose what to say, and see what it left. The rules play it
// (dzygar/game/src/showtime.rs); this is the show around them.
import { useState } from "react";
import { tr } from "../i18n";
import { say, type FeedMessage } from "../i18n/messages";
import { tx } from "../i18n/core";
import { fmt$, fmt$2, fmtN, year, type GameState, type Product } from "../engine";
import { nightPlan, type Night, type Venue } from "../engine/showtime";
import { peopleOn } from "../engine/work";
import { launchSlides } from "./launchSlides";
import { type Act, type Choice, type Director, LiveDialog, LiveShow, LiveTitle, Pick } from "./live";
import { dispatch, game } from "./store";

const places = (): Record<Venue, string> => ({
  club: tr("Computer club"),
  theatre: tr("Theatre"),
  arena: tr("Arena"),
});
const feeling = (v: number) =>
  v < 20 ? tr("Restless") : v < 40 ? tr("Polite") : v < 58 ? tr("Interested") : v < 76 ? tr("Excited") : tr("Going wild");
/** The choices on stage at each point of the night. */
export function nightChoices(at: Night["at"], n: Pick<Night, "rival">, again: number, alone: boolean): Choice[] {
  if (at === "open")
    return [
      { k: "story", l: tr("Tell a story"), d: tr("Why you built it, one Sunday night") },
      { k: "numbers", l: tr("Show the numbers"), d: tr("What the beta proved. Safe, and a bit dry") },
      ...(n.rival
        ? [{ k: "rival", l: tr("Make fun of {{rival}}", { rival: n.rival }), d: tr("A big laugh. They may answer with their prices") }]
        : []),
    ];
  if (at === "crash")
    return [
      {
        k: "joke",
        l: tr("Joke and restart it"),
        d: tr("It comes back {{n}} times out of 100, to a huge cheer", { n: Math.round(again * 100) }),
      },
      { k: "tape", l: tr("Switch to the recording"), d: tr("Safe. The moment is lost") },
      { k: "blame", l: tr("Blame the computer"), d: tr("“It worked this afternoon.”") },
    ];
  if (at === "close")
    return [
      { k: "more", l: tr("One more thing…"), d: tr("Promise what's next. Ship two new features in three months, or ratings suffer") },
      ...(alone ? [] : [{ k: "team", l: tr("Thank your team"), d: tr("They'll remember it on Monday") }]),
      { k: "buy", l: tr("“You can have it tonight”"), d: tr("More people sign up before they leave") },
    ];
  return [];
}

export function LaunchNight({ s, p, close }: { s: GameState; p: Product; close: () => void }) {
  // a night left halfway goes on where it was
  const [act, setAct] = useState<Act>(p.night && p.night.at !== "done" ? "show" : "plan"),
    title = tr("Launch night of {{name}}", { name: tx(p.name) }),
    n = p.night;
  return (
    <LiveDialog label={title} act={act} close={close}>
      {act === "plan" && <Planner s={s} p={p} close={close} go={() => setAct("show")} />}
      {act !== "plan" && n && (
        <LiveShow
          title={title}
          place={tr("{{place}} · {{came}} of {{seats}} seats", {
            place: places()[n.venue],
            came: fmtN(n.came),
            seats: fmtN(n.seats),
          })}
          meter={tr("Audience")}
          feeling={feeling}
          start={38}
          hall={n.venue === "arena" ? "arena" : year(s) < 2004 ? "club" : "modern"}
          small={n.venue === "club"}
          set={(stage) => {
            stage.presenter(s.people.find((x) => x.founder)?.name ?? "");
            stage.audience(n.venue === "club" ? "few" : n.venue === "arena" ? "crowd" : "many", n.came / n.seats);
          }}
          script={(d) => night(d, s, p)}
          skip={() => void dispatch({ t: "nightStep", id: p.id, k: "skip" })}
          over={act === "after"}
          done={() => setAct("after")}
          after={<After p={p} close={close} />}
        />
      )}
    </LiveDialog>
  );
}
function Planner({ s, p, close, go }: { s: GameState; p: Product; close: () => void; go: () => void }) {
  const plan = nightPlan(s, p);
  // the largest hall they would fill, if there's money for it
  const best = [...(plan?.places ?? [])].reverse().find((x) => !x.why && x.comes >= x.seats * 0.8 && x.cost < s.cash * 0.1);
  const [venue, setVenue] = useState<Venue>(best?.k ?? "club");
  const [feature, setFeature] = useState(plan?.headlines[0]?.name ?? "");
  const [demo, setDemo] = useState<Night["demo"]>("live");
  const [price, setPrice] = useState("now");
  const [why, setWhy] = useState("");
  if (!plan) return null;
  const usual = plan.usual,
    round = (x: number) => (x >= 20 ? Math.round(x) : Math.round(x * 20) / 20),
    prices: Record<string, number> = usual ? { now: p.price, low: round(usual * 0.7), market: round(usual), high: round(usual * 1.4) } : {},
    place = plan.places.find((x) => x.k === venue)!,
    block = plan.why ?? place.why;
  const start = () => {
    const to = price === "now" ? undefined : prices[price],
      no = dispatch({ t: "night", id: p.id, venue, feature, demo, ...(to ? { price: to } : {}) });
    if (no) setWhy(no);
    else go();
  };
  return (
    <div className="live-card">
      <LiveTitle>{tr("Launch night of {{name}}", { name: tx(p.name) })}</LiveTitle>
      <p>{tr("Present it on stage in front of everybody. A great night speeds up a good product, but can't save a bad one.")}</p>
      <div className="live-plan">
        <Pick
          name="venue"
          title={tr("Where")}
          v={venue}
          set={setVenue}
          rows={plan.places.map((x) => ({
            v: x.k,
            l: places()[x.k],
            d: x.why
              ? say(x.why)
              : tr("{{comes}} would come, {{seats}} seats, {{cost}}", { comes: fmtN(x.comes), seats: fmtN(x.seats), cost: fmt$(x.cost) }),
            off: !!x.why,
          }))}
        />
        <Pick
          name="demo"
          title={tr("The demo")}
          v={demo}
          set={setDemo}
          rows={[
            {
              v: "live",
              l: tr("Live, on stage"),
              d: tr("With today's bugs and a team this tired, it works {{n}} times out of 100", { n: Math.round(plan.odds * 100) }),
            },
            { v: "video", l: tr("Recorded"), d: tr("Safe, and everybody can tell") },
            { v: "none", l: tr("No demo"), d: tr("Slides only. They'll be disappointed") },
          ]}
        />
        <Pick
          name="feature"
          title={tr("The headline")}
          v={feature}
          set={setFeature}
          rows={plan.headlines.map((f) => ({ v: f.name, l: tx(f.name), d: tr("{{n}} votes from users", { n: fmtN(f.votes) }) }))}
        />
        {usual != null && (
          <Pick
            name="price"
            title={tr("The price")}
            v={price}
            set={setPrice}
            rows={[
              { v: "now", l: fmt$2(prices.now), d: tr("Today's price") },
              { v: "low", l: fmt$2(prices.low), d: tr("Well below the market: a roar") },
              { v: "market", l: fmt$2(prices.market), d: tr("The market's price: nods") },
              { v: "high", l: fmt$2(prices.high), d: tr("Well above the market: a murmur") },
            ]}
          />
        )}
      </div>
      <div className="live-go">
        <p role="status">{why || (block ? say(block as FeedMessage) : "")}</p>
        <button type="button" className="btn" onClick={close}>
          {tr("Not now")}
        </button>
        <button type="button" className="btn primary" disabled={!!block || !feature} onClick={start}>
          {tr("Go on stage")}
        </button>
      </div>
    </div>
  );
}

const clampCheer = (score: number) => Math.max(0.3, Math.min(1.15, score / 75));
/** The night, from the lights going down to "good night". */
async function night(d: Director, s: GameState, p: Product) {
  const n0 = p.night!,
    { stage: S, noise, cam, pose, to, lights, talk, pause } = d,
    me = s.people.find((x) => x.founder),
    crew = peopleOn(s, { kind: "product", id: p.id }).map((x) => x.p.name.split(" ")[0]),
    Y = year(s),
    dim = n0.venue === "arena" ? 0.22 : 0.26;
  if (!crew.length && me) crew.push(me.name.split(" ")[0]);
  const product = () => game().products.find((x) => x.id === p.id)!,
    now = () => product().night!,
    on = (slide: string) => d.screen(launchSlides(game(), product(), Y, crew)[slide]);
  /** the audience after something happened, as the rules felt it */
  const felt = (k: string, cheer = 0) => {
    const m = now().marks.find((x) => x.k === k);
    if (m) d.feel(m.v, cheer);
  };
  const choose = async (text: string, small?: string) => {
    const again = nightPlan(game(), product())?.again ?? 0.5,
      k = await d.choose(text, nightChoices(now().at, now(), again, game().people.length < 2), small);
    dispatch({ t: "nightStep", id: p.id, k });
    return k;
  };
  const walkOn = async () => {
    lights(0.64, 0.12);
    on("lights");
    cam(960, 560, 1.05);
    noise.tone(90, 2.2, "sine", 0.2, 45);
    d.line(tr("The lights go down."));
    await pause(2600);
    if (S) S.lit = true;
    lights(dim, 0.34);
    pose("talk");
    to(S?.spot ?? 0);
    felt("walk", 0.7);
    S?.cameras(14);
    cam(820, 660, 1.1);
    await pause(2700);
    on("title");
    await talk(
      n0.came < n0.seats * 0.6
        ? tr("Good evening! Come closer, there's plenty of room.")
        : n0.venue === "club"
          ? tr("Good evening! Thank you all for coming.")
          : tr("Good evening! What a view. Welcome, everyone."),
    );
  };
  const opening = async () => {
    const k = await choose(tr("How do you open?"));
    cam(S?.middle ?? 960, 560, 1.16);
    pose("point");
    if (k === "story") {
      on("story");
      await talk(tr("One Sunday night I was still doing this by hand. There had to be a better way."));
      felt(k, 0.3);
    } else if (k === "numbers") {
      on("numbers");
      await talk(tr("We didn't want to tell you it works. We wanted to count it."));
      felt(k, 0.25);
    } else {
      on("rival");
      await talk(tr("This is their manual. This is ours."));
      felt(k, 0.6);
      S?.cameras(6);
    }
    await pause(1200);
    pose("talk");
    on("feature");
    noise.chord();
    if (S) S.shake = 0.5;
    cam(960, 600, 1.02);
    felt("feature", 0.55);
    S?.cameras(16);
    await talk(tr("{{feature}}. That's what we built.", { feature: tx(n0.feature) }));
    if (n0.demo === "none") {
      felt("nodemo");
      return talk(tr("You'll have to take my word for it."), tr("No demo. A few people look at their watches."));
    }
    if (n0.demo === "video") {
      pose("point");
      on("demo");
      cam(S?.middle ?? 960, 540, 1.2);
      await talk(tr("Let's see it on this recording."), undefined, 3600);
      felt("video", 0.25);
      return talk(tr("There it is."), tr("Polite applause. Someone whispers: “Why not live?”"));
    }
    to(S?.desk ?? 0);
    cam(1040, 640, 1.2);
    await talk(tr("No slides now. This is the real thing, live."));
    pose("point");
    on("demo");
    await pause(n0.works ? 3800 : 1500);
    if (!n0.works) return;
    felt("works", 1);
    S?.cameras(24);
    noise.chord();
    await talk(tr("And that's it. Done."), tr("It works, and the hall knows it was live."));
  };
  const crash = async () => {
    on("frozen");
    pose("oops");
    to(S?.desk ?? 0);
    lights(dim + 0.16, 0.08);
    noise.tone(140, 0.7, "sawtooth", 0.12, 70);
    felt("crash");
    cam(1000, 560, 1.32);
    const k = await choose(tr("It froze. Everyone is looking at you."));
    lights(dim, 0.34);
    if (k === "joke") {
      pose("talk");
      felt("joke", 0.45);
      on("black");
      await talk(tr("Even the computer is nervous tonight."), tr("Laughter."));
      on("demo");
      pose("point");
      await pause(2600);
      if (n0.again) {
        felt("saved", 1);
        S?.cameras(26);
        noise.chord();
        await talk(tr("And… there it is!"), tr("The hall is on its feet."));
      } else {
        on("frozen");
        pose("oops");
        felt("again");
        noise.tone(140, 0.7, "sawtooth", 0.12, 70);
        await talk(tr("We'll show you at the stand outside."), tr("It froze again. Some people clap to be kind."));
      }
    } else if (k === "tape") {
      on("demo");
      pose("point");
      felt(k, 0.2);
      await talk(tr("Here's how it looks on a good day."));
    } else {
      pose("talk");
      on("title");
      felt("blame");
      await talk(tr("It worked this afternoon."), tr("Nobody laughs. Somebody writes it down."));
    }
  };
  const price = async () => {
    const marks = now().marks,
      i = marks.findIndex((m) => m.k === "price"),
      up = i > 0 ? marks[i].v - marks[i - 1].v : 0,
      sold = product();
    pose("stand");
    to(S?.spot ?? 0);
    if (sold.model !== "ads") {
      on("drums");
      lights(dim + 0.2, 0.1);
      cam(S?.middle ?? 960, 520, 1.3);
      d.line(tr("So, how much?"));
      noise.drums();
      await pause(2100);
    }
    lights(dim, 0.42);
    pose("cheer");
    on("price");
    if (S) S.shake = 1;
    noise.chord();
    const roar = up > 5;
    felt("price", roar ? 1 : up > 0 ? 0.6 : 0.1);
    S?.cameras(up > 0 ? 20 : 4);
    if (roar) S?.confetti();
    cam(960, 580, 1.06);
    await talk(
      sold.model === "ads" ? tr("And it's free.") : tr("{{price}}.", { price: fmt$2(sold.price) }),
      roar
        ? tr("Gasps, then a roar.")
        : up > 0
          ? tr("Nods all over the hall. It's a fair price.")
          : tr("A murmur. That's more than they expected."),
    );
  };
  const closing = async () => {
    pose("talk");
    const k = await choose(tr("How do you finish?"), tr("People remember the best moment and the last one."));
    if (k === "more") {
      on("more");
      lights(dim + 0.25, 0.2);
      await pause(1700);
      lights(dim, 0.45);
      on("future");
      felt(k, 1);
      S?.cameras(24);
      await talk(tr("And this is where we're going next."));
    } else if (k === "team") {
      on("team");
      felt(k, 0.75);
      await talk(tr("None of this is mine alone. Stand up, please!"));
    } else felt("buy", 0.45);
    const score = now().score ?? 50;
    pose("cheer");
    on("orders");
    lights(dim, 0.5);
    cam(960, 600, 1);
    if (score >= 62) S?.confetti();
    S?.cameras(score / 3);
    noise.clap(score / 110, 4);
    if (S) S.excite = Math.max(S.excite, clampCheer(score));
    d.line(tr("Good night, everybody!"));
    await pause(4600);
  };
  const play = async () => {
    let at = now().at;
    if (at === "open") {
      await walkOn();
      await opening();
      at = now().at;
    } else {
      d.feel(now().mood);
      if (S) S.lit = true;
      to(S?.spot ?? 0);
    }
    if (at === "crash") await crash();
    if (now().at === "close") {
      await price();
      await closing();
    }
  };
  await play();
}

/** What the night left. */
export function After({ p, close }: { p: Product; close: () => void }) {
  const n = p.night!,
    saved = n.crash === "joke" && n.again,
    score = n.score ?? 0,
    talk = Math.round((n.boost ?? 0) * 100);
  const title = saved
    ? tr("It crashed. Then it brought the house down")
    : n.crash != null
      ? tr("The night the demo died")
      : score >= 75
        ? tr("{{name}} steals the show", { name: tx(p.name) })
        : score >= 62
          ? tr("A solid evening for {{name}}", { name: tx(p.name) })
          : tr("{{name}} plays it safe", { name: tx(p.name) });
  return (
    <div className="live-card">
      <LiveTitle>{title}</LiveTitle>
      <div className="live-results">
        <div>
          <b>{fmtN(score)}</b>
          <small>{tr("what people remember, out of 100: their best moment and the last one")}</small>
        </div>
        <div>
          <b>{fmtN(n.signups ?? 0)}</b>
          <small>{tr("signed up on the night")}</small>
        </div>
        <div>
          <b>{`${talk < 0 ? "−" : "+"}${Math.abs(talk)}%`}</b>
          <small>{tr("people hearing of it, fading over a month")}</small>
        </div>
        <div>
          <b>{fmt$(n.cost)}</b>
          <small>{tr("paid for the hall")}</small>
        </div>
      </div>
      {p.press && (
        <p>
          <b>{tr("{{outlet}}: {{score}} out of 10", { outlet: tx(p.press.outlet), score: p.press.score })}</b> “{tx(p.press.quote)}”
        </p>
      )}
      <ul>
        {n.close === "more" && <li>{tr("You promised more: ship two new features within three months, or ratings will suffer.")}</li>}
        {n.close === "team" && <li>{tr("Your team is proud: morale is up.")}</li>}
        {n.crash != null && !saved && <li>{tr("The people who built it took the crash badly.")}</li>}
        {n.open === "rival" && n.rival && <li>{tr("{{rival}} didn't laugh. They may answer with their prices.", { rival: n.rival })}</li>}
      </ul>
      <div className="live-go">
        <p>{tr("{{name}} 1.0 is live.", { name: tx(p.name) })}</p>
        <button type="button" className="btn primary" onClick={close}>
          {tr("Back to work")}
        </button>
      </div>
    </div>
  );
}

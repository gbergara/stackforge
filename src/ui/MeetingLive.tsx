// [#415] The all-hands held live: plan it, tell the quarter, thank people, answer the staff's own questions, and see
// what you promised. The rules play it (dzygar/game/src/meeting.rs); this is the show around them.
import { useState } from "react";
import { tr } from "../i18n";
import { say, type FeedMessage } from "../i18n/messages";
import { fmt$, fmtN, type GameState } from "../engine";
import { allHands } from "../engine/allhands";
import { meetingPlan, promises } from "../engine/meeting";
import type { StaffHand, StaffMeeting } from "../engine/types";
import { Face } from "./face";
import { type Act, type Choice, type Director, LiveDialog, LiveShow, LiveTitle, Pick } from "./live";
import { meetingSlides, newsText } from "./meetingSlides";
import { dispatch, game } from "./store";

/** how many fit in the office kitchen, and when the balcony fills too */
const KITCHEN = 13,
  BALCONY = 55;
const first = (name: string) => name.split(" ")[0];
const feeling = (v: number) =>
  v < 20 ? tr("Arms folded") : v < 40 ? tr("Wary") : v < 58 ? tr("Listening") : v < 76 ? tr("With you") : tr("All in");

interface Answer {
  /** the button, what it means, what you say, and what happens in the room */
  l: string;
  d: string;
  line: string;
  seen: string;
}
interface Question {
  /** why they ask */
  why: string;
  q: string;
  honest: Answer;
  promise: Answer;
  dodge: Answer;
}
/** What somebody asks, and what you can say. `vow` is the broken promise it's about, in words. */
export function question(h: About, vow?: string): Question {
  const a = (l: string, d: string, line: string, seen: string): Answer => ({ l, d, line, seen });
  switch (h.k) {
    case "broken":
      return {
        why: tr("Remembers what you said last time"),
        q: tr("Last time you told us: {{promise}} It didn't happen. Why?", { promise: vow ?? "" }),
        honest: a(
          tr("“I was wrong to promise it”"),
          tr("No excuses"),
          tr("I shouldn't have promised it. I'm sorry."),
          tr("A long silence. Then somebody nods."),
        ),
        promise: a(
          tr("“This time it will”"),
          tr("They've heard that before"),
          tr("This time it will. You have my word, again."),
          tr("Some believe you."),
        ),
        dodge: a(tr("“Things changed”"), tr("They noticed"), tr("Things changed."), tr("Arms fold across the room.")),
      };
    case "cuts":
      return {
        why: tr("Lost a colleague to the job cuts"),
        q: tr("Will there be more job cuts?"),
        honest: a(
          tr("“I can't rule it out”"),
          tr("And say what it depends on"),
          tr("I can't rule it out. If sales hold, no. If they don't, you'll hear it from me first."),
          tr("Nobody claps. Everybody breathes."),
        ),
        promise: a(
          tr("“Nobody else this quarter”"),
          tr("You'll have to keep it, whatever happens"),
          tr("Nobody else loses their job this quarter. You have my word."),
          tr("Applause, and a long breath out."),
        ),
        dodge: a(
          tr("“We review our needs all the time”"),
          tr("They know what that means"),
          tr("We review our needs all the time."),
          tr("Phones come out. CVs get updated."),
        ),
      };
    case "quits":
      return {
        why: tr("Misses the people who left"),
        q: tr("{{n}} people have left in three months. What's going on?", { n: fmtN(h.v) }),
        honest: a(
          tr("“Some had good reasons”"),
          tr("Admit what pushed them out"),
          tr("Some got better offers, and some were tired of how we do things. That second part is on me."),
          tr("A few nods at the back."),
        ),
        promise: a(
          tr("“We'll be more by next quarter”"),
          tr("You'll have to hire, and keep who you have"),
          tr("We're hiring. Next quarter there will be more of us than today."),
          tr("Relief in the teams that lost somebody."),
        ),
        dodge: a(
          tr("“People come and go”"),
          tr("It's what they're afraid of"),
          tr("People come and go. It's normal."),
          tr("Two people look at each other."),
        ),
      };
    case "loss":
      return {
        why: tr("Has read the accounts"),
        q: tr("We lost money this quarter. Are we in trouble?"),
        honest: a(
          tr("“It's serious, and here's the plan”"),
          tr("Show the accounts as they are"),
          tr("We spent more than we earned. It's serious, and these are the three things we're fixing."),
          tr("It's quiet. They'd rather know."),
        ),
        promise: a(
          tr("“Back in profit by next quarter”"),
          tr("You'll have to keep it"),
          tr("By next quarter we'll be back in profit."),
          tr("Somebody writes down the date."),
        ),
        dodge: a(
          tr("“Let's not get lost in numbers”"),
          tr("They were on the screen"),
          tr("Let's not get lost in numbers."),
          tr("They've already done the sums."),
        ),
      };
    case "pay":
      return {
        why: tr("Paid below the market"),
        q: tr("Other companies pay more for my job. Why don't we?"),
        honest: a(
          tr("“You're right, and not yet”"),
          tr("Explain how pay is set"),
          tr("You're right, I've seen the market. There's no money for it this quarter, and I'd rather tell you myself."),
          tr("Not the answer they wanted. A fair one."),
        ),
        promise: a(
          tr("“You'll get a raise”"),
          tr("In front of everyone. Others are listening"),
          tr("You're right. You'll get a raise."),
          tr("A smile. Others start doing sums."),
        ),
        dodge: a(
          tr("“Let's not talk about pay here”"),
          tr("They will, without you"),
          tr("Let's not talk about pay here."),
          tr("They will, at lunch."),
        ),
      };
    case "tired":
      return {
        why: tr("Hasn't stopped in months"),
        q: tr("I'm exhausted. Does this ever slow down?"),
        honest: a(
          tr("“Not this quarter”"),
          tr("Say it as it is"),
          tr("Not this quarter. It's a lot, and I can see what it costs you."),
          tr("Not what they hoped for. At least somebody said it."),
        ),
        promise: a(
          tr("“You'll get a proper rest”"),
          tr("Fewer hours or a holiday, before the next one"),
          tr("That stops now. You'll get a proper rest."),
          tr("The whole room applauds."),
        ),
        dodge: a(
          tr("“We all have to push a bit”"),
          tr("Says nothing, really"),
          tr("We all have to push a bit at this stage."),
          tr("People look at their shoes."),
        ),
      };
    case "step":
      return {
        why: tr("Ready for the next step, and waiting"),
        q: tr("I've been ready for a promotion for months. What am I waiting for?"),
        honest: a(
          tr("“There's no post for you yet”"),
          tr("And say you should have told them"),
          tr("You're ready. There's no post for you yet, and I should have told you sooner."),
          tr("A nod. It took courage to ask."),
        ),
        promise: a(
          tr("“You'll get it”"),
          tr("Before the next all-hands"),
          tr("You've earned it. You'll get it before the next one of these."),
          tr("Their team cheers."),
        ),
        dodge: a(
          tr("“There's a process for that”"),
          tr("Is there?"),
          tr("There's a process for that."),
          tr("“Is there?” whispers somebody."),
        ),
      };
    case "plan":
      return {
        why: tr("Has ideas, and nobody to tell"),
        q: tr("Who decides what we build next? Nobody asks us."),
        honest: a(
          tr("“I do, and I should have asked you”"),
          tr("Admit it"),
          tr("I do. And I should have asked you before now."),
          tr("People sit up straight."),
        ),
        promise: a(
          tr("“A new feature by next quarter”"),
          tr("You'll have to ship it"),
          tr("Tell me what users need, and it'll be out by next quarter."),
          tr("A cheer, and a cough from engineering."),
        ),
        dodge: a(tr("“It's all in the plan”"), tr("Nobody has seen the plan"), tr("It's all in the plan."), tr("“What plan?”")),
      };
    default:
      return {
        why: tr("Curious about the future"),
        q: tr("Where will we be a year from now?"),
        honest: a(
          tr("“I don't know yet”"),
          tr("Share what you do know"),
          tr("I don't know yet. I know what we're good at and what worries me, and I'll tell you both."),
          tr("They like that you didn't make it up."),
        ),
        promise: a(
          tr("“Selling more than now”"),
          tr("Next quarter's sales will tell"),
          tr("Bigger. Next quarter we'll sell more than this one."),
          tr("Good. Now it's on record."),
        ),
        dodge: a(tr("“The sky's the limit”"), tr("It isn't"), tr("The sky's the limit!"), tr("Somebody checks the time.")),
      };
  }
}
type About = { k: StaffHand["k"]; v: number };

/** The choices at each point of the meeting. */
export function meetingChoices(m: StaffMeeting, dinner: { cost: number; off: boolean }, vow?: string): Choice[] {
  if (m.at === "story")
    return m.news
      ? [
          { k: "straight", l: tr("Tell it straight"), d: tr("The bad part too, and your share in it") },
          { k: "spin", l: tr("Put a good face on it"), d: tr("True, more or less") },
          { k: "hide", l: tr("Leave the bad part out"), d: tr("Maybe nobody will mention it") },
        ]
      : [
          { k: "straight", l: tr("Tell it straight"), d: tr("What went well, and what didn't") },
          { k: "spin", l: tr("“The next one will beat it!”"), d: tr("A cheer now. Next quarter has to sell more") },
        ];
  if (m.at === "pick") return m.hands.flatMap((h, i) => (h.said == null ? [{ k: String(i), l: first(h.name), d: question(h).why }] : []));
  if (m.at === "answer") {
    const h = m.hands[m.now ?? 0];
    if (!h) return [];
    const q = question(h, vow);
    return (["honest", "promise", "dodge"] as const).map((k) => ({ k, l: q[k].l, d: q[k].d }));
  }
  if (m.at === "close")
    return [
      { k: "change", l: tr("“What would you change?”"), d: tr("Notes for everyone. You promise to do what most of them ask") },
      ...(dinner.off
        ? []
        : [{ k: "dinner", l: tr("“Dinner's on me”"), d: tr("For everybody, tonight: {{cost}}", { cost: fmt$(dinner.cost) }) }]),
      { k: "work", l: tr("“Back to work!”"), d: tr("Short and honest") },
    ];
  return [];
}

export function MeetingLive({ s, close }: { s: GameState; close: () => void }) {
  const m = s.meeting,
    title = tr("The quarterly all-hands");
  // a meeting left halfway goes on where it was
  const [act, setAct] = useState<Act>(m && m.at !== "done" ? "show" : "plan");
  return (
    <LiveDialog label={title} act={act} close={close}>
      {act === "plan" && <Planner s={s} close={close} go={() => setAct("show")} />}
      {act !== "plan" && m && (
        <LiveShow
          title={title}
          place={tr("{{q}} · {{n}} people", { q: m.q, n: fmtN(m.n) })}
          meter={tr("Trust")}
          feeling={feeling}
          start={m.mood}
          hall={m.n <= KITCHEN ? "kitchen" : "atrium"}
          small={m.n <= KITCHEN}
          set={(stage) => {
            const up = new Set([...m.hands, ...m.winners].map((x) => x.id)),
              rest = s.people.filter((x) => !x.founder && !up.has(x.id)).map((x) => x.name),
              names = [...m.hands.map((x) => x.name), ...rest];
            stage.presenter(s.people.find((x) => x.founder)?.name ?? "");
            stage.staff(m.n <= KITCHEN ? "table" : m.n <= BALCONY ? "many" : "crowd", names);
          }}
          script={(d) => meeting(d, s)}
          skip={() => void dispatch({ t: "meetingStep", k: "skip" })}
          over={act === "after"}
          done={() => setAct("after")}
          after={<After s={s} close={close} />}
        />
      )}
    </LiveDialog>
  );
}

function Planner({ s, close, go }: { s: GameState; close: () => void; go: () => void }) {
  const plan = meetingPlan(s),
    [asks, setAsks] = useState<StaffMeeting["asks"]>("open"),
    [medals, setMedals] = useState<StaffMeeting["medals"]>(plan.top.length ? "top" : "none"),
    [food, setFood] = useState<"0" | "1" | "2">("1"),
    [why, setWhy] = useState(""),
    block = plan.why ?? plan.food[+food].why,
    names = (all: { name: string }[]) => all.map((x) => first(x.name)).join(", ");
  const start = () => {
    const no = dispatch({ t: "meeting", asks, medals, food: +food });
    if (no) setWhy(no);
    else go();
  };
  return (
    <div className="live-card">
      <LiveTitle>{tr("The {{q}} all-hands", { q: plan.quarter })}</LiveTitle>
      <p>
        {plan.news
          ? tr("{{n}} people are waiting, and they already know something: {{news}}. They trust you {{trust}} out of 100.", {
              n: fmtN(plan.n),
              news: newsText(plan.news).join(" "),
              trust: fmtN(plan.trust),
            })
          : tr("{{n}} people are waiting to hear how it went. They trust you {{trust}} out of 100.", {
              n: fmtN(plan.n),
              trust: fmtN(plan.trust),
            })}
      </p>
      <div className="live-plan">
        <Pick
          name="asks"
          title={tr("Questions")}
          v={asks}
          set={setAsks}
          rows={[
            { v: "open", l: tr("Open microphone"), d: tr("Anybody, about anything") },
            { v: "paper", l: tr("Written, without names"), d: tr("Easier for everyone. Good and bad answers count less") },
            { v: "none", l: tr("No time for questions"), d: tr("They'll notice") },
          ]}
        />
        <Pick
          name="medals"
          title={tr("Who goes up on stage")}
          v={medals}
          set={setMedals}
          rows={[
            { v: "top", l: tr("The top performers"), d: names(plan.top) || tr("No medals this quarter"), off: !plan.top.length },
            {
              v: "quiet",
              l: tr("The ones nobody sees"),
              d: plan.quiet.length
                ? tr("{{names}}: no medal in a year. It means more to them", { names: names(plan.quiet) })
                : tr("Everybody has had a medal"),
              off: !plan.quiet.length,
            },
            { v: "none", l: tr("Nobody this time"), d: tr("Straight to business") },
          ]}
        />
        <Pick
          name="food"
          title={tr("What's on the table")}
          v={food}
          set={setFood}
          rows={[
            { v: "0", l: tr("Just coffee"), d: fmt$(plan.food[0].cost), off: !!plan.food[0].why },
            { v: "1", l: tr("Pizza for everyone"), d: fmt$(plan.food[1].cost), off: !!plan.food[1].why },
            {
              v: "2",
              l: tr("A proper party"),
              d:
                plan.news?.k === "cuts"
                  ? tr("{{cost}}. Right after letting people go?", { cost: fmt$(plan.food[2].cost) })
                  : fmt$(plan.food[2].cost),
              off: !!plan.food[2].why,
            },
          ]}
        />
      </div>
      <div className="live-go">
        <p role="status">{why || (block ? say(block as FeedMessage) : "")}</p>
        <button type="button" className="btn" onClick={close}>
          {tr("Not now")}
        </button>
        <button type="button" className="btn primary" disabled={!!block} onClick={start}>
          {tr("Go on stage")}
        </button>
      </div>
    </div>
  );
}

function Asking({ m, h, vow }: { m: StaffMeeting; h: StaffHand; vow?: string }) {
  const paper = m.asks === "paper";
  return (
    <>
      {!paper && (
        <span className="live-face">
          <Face name={h.name} morale={40} />
        </span>
      )}
      <div>
        <b>{paper ? tr("A note, without a name") : first(h.name)}</b>
        <p>{question(h, vow).q}</p>
      </div>
    </>
  );
}
/** The broken promise somebody brings up, in words. */
const vowOf = (s: GameState, h?: StaffHand) => {
  const v = h?.vow && promises(s).find((x) => x.id === h.vow);
  return v ? say(v.said) : undefined;
};

/** The meeting, from walking to the front to "thank you, everyone". */
async function meeting(d: Director, s: GameState) {
  const { stage: S, noise, cam, pose, to, lights, talk, pause } = d,
    m = () => game().meeting!,
    m0 = m(),
    page = allHands(s, m0.q),
    big = m0.n > KITCHEN,
    spot = S?.spot ?? 0,
    many = big ? 9 : 4,
    on = (k: string) => d.screen(meetingSlides(game(), m(), page.report, page.prev)[k]);
  /** how they took it, as the rules felt it */
  const felt = (k: string, cheer = 0) => {
    const x = m()
      .marks.filter((y) => y.k === k)
      .at(-1);
    if (x) d.feel(x.v, cheer);
  };
  const choose = async (text: string, small?: string) => {
    const cost = meetingPlan(game()).dinner,
      now = m(),
      k = await d.choose(text, meetingChoices(now, { cost, off: game().cash < cost }, vowOf(game(), now.hands[now.now ?? -1])), small);
    dispatch({ t: "meetingStep", k });
    return k;
  };
  const sour = () => noise.tone(130, 0.5, "triangle", 0.12, 80);
  const walkOn = async () => {
    lights(big ? 0.08 : 0.1, 0);
    on("title");
    pose("talk");
    to(spot);
    cam(960, 620, 1.04);
    const party = m0.food === 2 && m0.news?.k === "cuts";
    felt("walk", party ? 0 : m0.food ? 0.35 : 0);
    d.line(tr("You walk to the front."), party ? tr("A party, so soon after the cuts? Nobody touches the cake.") : undefined);
    if (party) S?.think("?", many);
    await pause(2800);
    await talk(big ? tr("Good morning. Hello to everyone on the balcony too.") : tr("Everybody here? We'll be quick."));
  };
  const story = async () => {
    on("numbers");
    pose("point");
    cam(S?.middle ?? 960, 540, 1.16);
    await pause(2300);
    const k = await choose(tr("How do you tell the story of {{q}}?", { q: m0.q })),
      news = m0.news;
    if (k === "straight") {
      if (news) on("news");
      pose("talk");
      cam(S?.middle ?? 960, 560, 1.2);
      felt(k, news ? 0.1 : 0.4);
      S?.think("✓", many);
      await talk(
        !news
          ? tr("A good quarter. Here's what went well, and here's what I'd do differently.")
          : news.k === "cuts"
            ? tr("We let {{n}} people go. It was my decision, and I'll explain how I made it.", { n: fmtN(news.v) })
            : news.k === "quits"
              ? tr("{{n}} people have left us. I want to talk about why.", { n: fmtN(news.v) })
              : news.k === "loss"
                ? tr("We lost {{v}} this quarter. I'll show you where it went.", { v: fmt$(news.v) })
                : tr("Sales fell {{n}}% this quarter. Let's start with that.", { n: fmtN(news.v) }),
        news ? tr("It's quiet. They're listening.") : tr("Heads nod around the room."),
        3200,
      );
    } else if (k === "spin") {
      pose("cheer");
      felt(k, news ? 0 : 0.7);
      S?.think(news ? "?" : "♥", many);
      await talk(
        news ? tr("It's been a quarter of change, and we're stronger for it.") : tr("Our best quarter yet. And the next one will beat it!"),
        news ? tr("“Stronger.” You hear somebody repeat the word.") : tr("A cheer. And now it has to."),
      );
    } else {
      pose("cheer");
      await talk(tr("Let's look ahead! There's plenty to be excited about."));
      if (m0.caught) {
        pose("oops");
        on("news");
        sour();
        cam(S?.middle ?? 960, 590, 1.16);
        felt("caught");
        S?.think("!", many);
        await talk(tr("From the back: “Are you going to tell us, or shall we?”"), tr("Hiding it did more harm than saying it."), 3200);
      } else felt("hide", 0.3);
    }
  };
  const medals = async () => {
    const names = m0.winners.map((x) => x.name),
      quiet = m0.medals === "quiet";
    on("medals");
    pose("point");
    to(spot - 110);
    cam(1090, 640, 1.14);
    d.line(tr("And now, the people who made it happen."), tr("{{names}}, come up here!", { names: names.map(first).join(", ") }));
    S?.enter(names, quiet);
    await pause(4200);
    S?.award();
    pose("cheer");
    noise.chord();
    S?.confetti();
    S?.cameras(big ? 14 : 5);
    felt("medals", 0.95);
    S?.think("♥", many);
    await talk(
      quiet
        ? tr("{{name}} never asks for anything. A lot here would stop without them.", { name: first(names[0]) })
        : tr("{{name}}, what a quarter. Thank you.", { name: first(names[0]) }),
      quiet ? tr("The loudest applause of the day.") : tr("Applause. A few wonder what it takes to get up there."),
    );
    S?.leave();
    await pause(1000);
  };
  const ask = async () => {
    const at = m().at;
    if (at === "pick") {
      const free = m().hands.filter((h) => h.said == null),
        paper = m0.asks === "paper";
      on("ask");
      pose("stand");
      to(spot);
      cam(960, 720, 1.12);
      if (!paper) S?.raise(free.map((h) => h.name));
      if (paper || free.length === 1) dispatch({ t: "meetingStep", k: String(m().hands.indexOf(free[0])) });
      else await choose(m().asked ? tr("One more. Who?") : tr("Hands go up. Who do you pick?"));
    }
    const i = m().now ?? 0,
      h = m().hands[i],
      vow = vowOf(game(), h),
      q = question(h, vow),
      name = m0.asks === "paper" ? [] : [h.name];
    S?.raise(name);
    cam(name.length && S ? S.seat(h.name) : 960, 760, 1.26);
    d.card(<Asking m={m0} h={h} vow={vow} />);
    await pause(900);
    const k = (await choose(tr("What do you say?"))) as "honest" | "promise" | "dodge",
      a = q[k] ?? q.honest;
    d.card(null);
    S?.raise([]);
    pose(k === "dodge" ? "oops" : "talk");
    cam(900, 650, 1.18);
    await talk(a.line);
    felt(k, k === "promise" ? 0.7 : k === "honest" ? 0.25 : 0);
    if (k === "dodge") sour();
    S?.think(k === "dodge" ? "…" : k === "promise" ? "♥" : "✓", many);
    await talk(a.seen, undefined, 2000);
  };
  const closing = async () => {
    pose("talk");
    to(spot);
    on("thanks");
    cam(960, 620, 1.08);
    const k = await choose(tr("How do you close?"), tr("People remember the best moment and the last one."));
    if (k === "change") {
      on("change");
      pose("point");
      cam(S?.middle ?? 960, 540, 1.16);
      felt(k, 0.35);
      S?.think("✓", many);
      await talk(tr("Write down one thing. I'll do what most of you ask for."), undefined, 3400);
    } else if (k === "dinner") {
      on("dinner");
      pose("cheer");
      felt(k, 1.1);
      S?.think("♥", many);
      S?.confetti();
      noise.chord();
      await talk(tr("Coats on. Dinner's on me!"), tr("Nobody needs telling twice."));
    } else {
      felt("work", 0.2);
      await talk(tr("Thank you, everyone. Back to work!"), tr("Chairs scrape. Somebody takes the last of the food."));
    }
    cam(960, 600, 1);
    await pause(1200);
  };
  if (m().at === "story") {
    await walkOn();
    await story();
    if (m0.winners.length) await medals();
    if (m0.asks === "none") {
      felt("silence");
      S?.think("…", many);
      await talk(tr("No time for questions today, I'm afraid."), tr("They have them anyway. They'll ask each other."));
    } else {
      pose("talk");
      to(spot);
      on("ask");
      cam(960, 680, 1.06);
      await talk(m0.asks === "paper" ? tr("Let's open the question box.") : tr("Your turn. Ask me anything."));
    }
  } else {
    d.feel(m().mood);
    lights(0.1, 0);
    to(spot);
  }
  while (m().at === "pick" || m().at === "answer") await ask();
  if (m().at === "close") await closing();
}

/** Monday morning. */
export function After({ s, close }: { s: GameState; close: () => void }) {
  const m = s.meeting!,
    score = m.score ?? 0,
    lift = m.lift ?? 0,
    mine = promises(s).filter((x) => x.kept == null),
    dodged = m.hands.filter((h) => h.said === "dodge").length,
    title =
      m.story === "hide" && m.caught
        ? tr("They noticed what you left out")
        : dodged > 1
          ? tr("Plenty of words, no answers")
          : m.news && m.story === "straight" && score >= 55
            ? tr("A hard morning, handled honestly")
            : score >= 72
              ? tr("They walked out taller")
              : score >= 50
                ? tr("A decent all-hands")
                : tr("It could have been an email");
  return (
    <div className="live-card">
      <LiveTitle>{title}</LiveTitle>
      <div className="live-results">
        <div>
          <b>{fmtN(score)}</b>
          <small>{tr("how much they trust you now, out of 100: the best moment and the last one")}</small>
        </div>
        <div>
          <b>{`${lift < 0 ? "−" : "+"}${Math.abs(lift)}`}</b>
          <small>{tr("morale for everyone, fading over the quarter")}</small>
        </div>
        <div>
          <b>{fmtN(mine.length)}</b>
          <small>{tr("promises to keep")}</small>
        </div>
        <div>
          <b>{fmt$(m.cost)}</b>
          <small>{tr("spent")}</small>
        </div>
      </div>
      {mine.length > 0 && (
        <>
          <p>{tr("You said it in front of everybody. Keep it, or somebody will bring it up next time:")}</p>
          <ul>
            {mine.map((x) => (
              <li key={x.id}>{say(x.said)}</li>
            ))}
          </ul>
        </>
      )}
      <div className="live-go">
        <p>{mine.length ? "" : tr("No promises made, so none to break.")}</p>
        <button type="button" className="btn primary" onClick={close}>
          {tr("Back to work")}
        </button>
      </div>
    </div>
  );
}

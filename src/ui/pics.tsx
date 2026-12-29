import { tr, tx } from "../i18n";
// [M126] Pictures drawn from each item's specs (SVG, generic shapes, no brand logos): the look follows the year,
// form factor, size, condition and price, and a seeded hash (FNV-1a) picks stable colours for the same item.
import { fnv } from "../engine/rng";
import type { Gear } from "../engine/data/gear";
import type { Car } from "../engine/data/life";

const pick = <T,>(seed: string, xs: T[], salt = "") => xs[fnv(seed + salt) % xs.length];
const Frame = ({
  children,
  w = 120,
  h = 80,
  size = 64,
  bg = "#1b2433",
  label,
}: {
  children: React.ReactNode;
  w?: number;
  h?: number;
  size?: number;
  bg?: string;
  label: string;
}) => (
  <svg className="pic" viewBox={`0 0 ${w} ${h}`} width={size * (w / h)} height={size} role="img" aria-label={label}>
    <rect width={w} height={h} rx={10} fill={bg} />
    {children}
  </svg>
);

/** Wear shown as grime and cracks: condition 0–100. */
const Wear = ({ cond, x, y, w, h }: { cond: number; x: number; y: number; w: number; h: number }) =>
  cond >= 55 ? null : (
    <g opacity={(60 - cond) / 60} stroke="#3a2a1a" strokeWidth={0.8} fill="none">
      <path d={`M${x + w * 0.2} ${y + h * 0.1} l4 6 l-3 5 l4 7`} />
      <path d={`M${x + w * 0.75} ${y + h * 0.3} l-3 5 l3 4`} />
      <rect x={x} y={y + h * 0.7} width={w} height={h * 0.3} fill="#5b4632" opacity={0.25} stroke="none" />
    </g>
  );

export function GearPic({ g, size = 56 }: { g: Gear; size?: number }) {
  const y = g.from;
  if (g.cat === "pc") {
    if (g.form !== "desktop") {
      // laptops: thinner and with slimmer bezels over the years; netbooks small
      const sc = g.form === "netbook" ? 0.7 : 1,
        body =
          g.brand === "Apple"
            ? y < 2001
              ? "#3a3a3f"
              : /white/.test(g.name)
                ? "#eceff3"
                : "#c9ced6"
            : /ThinkPad|IBM|Lenovo/.test(g.brand + g.name)
              ? "#202226"
              : pick(g.id, ["#8c939e", "#3b4049", "#b9c0ca"]);
      const thick = y < 2003 ? 9 : y < 2012 ? 6 : 4,
        bez = y < 2010 ? 5 : y < 2016 ? 3.5 : 2;
      const W = 84 * sc,
        H = 50 * sc,
        x0 = 60 - W / 2,
        y0 = 8 + (1 - sc) * 22;
      return (
        <Frame label={tx(g.name)} size={size}>
          <g>
            <rect x={x0} y={y0} width={W} height={H} rx={3} fill={body} />
            <rect x={x0 + bez} y={y0 + bez} width={W - 2 * bez} height={H - 2 * bez} rx={1.5} fill={y < 2005 ? "#26405c" : "#173a63"} />
            <rect x={x0 + bez + 4} y={y0 + bez + 4} width={(W - 2 * bez) * 0.5} height={2} fill="#7dd3fc" opacity={0.8} />
            <rect x={x0 + bez + 4} y={y0 + bez + 9} width={(W - 2 * bez) * 0.35} height={2} fill="#a7f3d0" opacity={0.7} />
            <rect x={x0 + bez + 4} y={y0 + bez + 14} width={(W - 2 * bez) * 0.6} height={2} fill="#fcd34d" opacity={0.6} />
            <path
              d={`M${x0 - 8 * sc} ${y0 + H + thick} L${x0} ${y0 + H} L${x0 + W} ${y0 + H} L${x0 + W + 8 * sc} ${y0 + H + thick} Z`}
              fill={body}
            />
            <rect x={x0 - 8 * sc} y={y0 + H + thick} width={W + 16 * sc} height={1.5} fill="#000" opacity={0.3} />
            {/ThinkPad|IBM|Lenovo/.test(g.brand + g.name) && <circle cx={60} cy={y0 + H + thick / 2 + 0.5} r={1.4} fill="#e11d48" />}
          </g>
        </Frame>
      );
    }
    if (g.look === 1 && /iMac/.test(g.name))
      // translucent all-in-one
      return (
        <Frame label={tx(g.name)} size={size}>
          <path d="M30 12 h60 q6 0 6 6 v34 q0 8 -10 10 h-52 q-10 -2 -10 -10 v-34 q0 -6 6 -6z" fill="#14b8c4" opacity={0.85} />
          <rect x={38} y={18} width={44} height={32} rx={3} fill="#173a63" />
          <rect x={44} y={64} width={32} height={6} rx={2} fill="#14b8c4" opacity={0.7} />
        </Frame>
      );
    if (/mini/i.test(g.name))
      return (
        <Frame label={tx(g.name)} size={size}>
          <rect x={35} y={42} width={50} height={14} rx={4} fill="#d7dbe2" />
          <rect x={35} y={54} width={50} height={2} fill="#9aa1ab" />
          <circle cx={78} cy={49} r={1.2} fill="#fff" />
        </Frame>
      );
    const beige = y < 2002,
      col = beige ? "#d9cfb8" : g.brand === "Apple" ? "#c9ced6" : "#2b2f36";
    return (
      <Frame label={tx(g.name)} size={size}>
        <rect x={44} y={10} width={32} height={60} rx={3} fill={col} />
        {[0, 1, 2].map((i) => (
          <rect key={i} x={48} y={15 + i * 7} width={24} height={5} rx={1} fill={beige ? "#bfb49a" : "#454b55"} />
        ))}
        <circle cx={60} cy={56} r={2.5} fill={beige ? "#8f8770" : "#22c55e"} />
        {g.brand === "Apple" && (
          <>
            <rect x={44} y={8} width={32} height={4} rx={2} fill="#9aa1ab" />
            <rect x={44} y={68} width={32} height={4} rx={2} fill="#9aa1ab" />
          </>
        )}
      </Frame>
    );
  }
  if (g.cat === "mon") {
    const inch = g.inch ?? 17,
      wide = y >= 2005,
      w = Math.min(96, 30 + inch * 1.9),
      h = w * (wide ? 0.6 : 0.75) * (g.panel === "CRT" ? 0.95 : 1),
      x0 = 60 - w / 2,
      y0 = 40 - h / 2 - 4;
    const screen = g.panel === "OLED" ? "#0b1220" : g.panel === "5K" ? "#1d3557" : g.panel === "IPS" ? "#1e3a5f" : "#24405f";
    if (g.panel === "CRT")
      return (
        <Frame label={tx(g.name)} size={size}>
          <rect x={x0 + w * 0.2} y={y0 + 4} width={w * 0.6} height={h} rx={4} fill={y < 2001 ? "#bfb49a" : "#9aa1ab"} />
          <rect x={x0} y={y0} width={w} height={h} rx={5} fill={y < 2001 ? "#d9cfb8" : "#c3c8cf"} />
          <rect x={x0 + 5} y={y0 + 4} width={w - 10} height={h - 11} rx={5} fill={screen} />
          <rect x={50} y={y0 + h} width={20} height={6} fill={y < 2001 ? "#bfb49a" : "#9aa1ab"} />
        </Frame>
      );
    const bez = y < 2012 ? 3 : 1.5,
      frame = g.panel === "5K" || g.brand === "Apple" ? "#c9ced6" : "#22262d";
    return (
      <Frame label={tx(g.name)} size={size}>
        <rect x={x0} y={y0} width={w} height={h} rx={2} fill={frame} />
        <rect x={x0 + bez} y={y0 + bez} width={w - 2 * bez} height={h - 2 * bez} fill={screen} />
        <path
          d={`M${x0 + bez} ${y0 + h - bez} L${x0 + w * 0.6} ${y0 + bez} L${x0 + w - bez} ${y0 + bez} L${x0 + w - bez} ${y0 + h - bez}Z`}
          fill="#fff"
          opacity={0.04}
        />
        <rect x={57} y={y0 + h} width={6} height={74 - (y0 + h)} fill={frame} />
        <rect x={46} y={72} width={28} height={3} rx={1.5} fill={frame} />
      </Frame>
    );
  }
  if (g.cat === "chair") {
    const e = g.ergo ?? 0;
    if (e === 0)
      return (
        <Frame label={tx(g.name)} size={size}>
          <rect x={44} y={18} width={32} height={26} rx={3} fill="#a16207" />
          <rect x={40} y={44} width={40} height={6} rx={2} fill="#ca8a04" />
          <path d="M43 50 l-3 22 M77 50 l3 22 M50 50 l-1 22 M70 50 l1 22" stroke="#713f12" strokeWidth={3} />
        </Frame>
      );
    const col = pick(g.id, ["#334155", "#1f2937", "#3f3f46", "#14532d", "#1e3a8a"]),
      mesh = e >= 2;
    return (
      <Frame label={tx(g.name)} size={size}>
        <g>
          {e >= 3 && <rect x={50} y={6} width={20} height={9} rx={4} fill={col} />}
          <rect x={42} y={e >= 3 ? 16 : 14} width={36} height={30} rx={8} fill={col} />
          {mesh && <path d="M46 20 h28 M46 26 h28 M46 32 h28 M46 38 h28" stroke="#94a3b8" strokeWidth={0.6} opacity={0.6} />}
          {e >= 2 && <rect x={46} y={36} width={28} height={5} rx={2} fill="#64748b" />}
          <rect x={38} y={46} width={44} height={8} rx={4} fill={col} />
          {e >= 1 && (
            <>
              <rect x={34} y={38} width={4} height={10} rx={2} fill="#475569" />
              <rect x={82} y={38} width={4} height={10} rx={2} fill="#475569" />
            </>
          )}
          <rect x={58} y={54} width={4} height={12} fill="#94a3b8" />
          <path d="M60 66 L42 72 M60 66 L78 72 M60 66 L50 74 M60 66 L70 74" stroke="#94a3b8" strokeWidth={2.5} />
          {[42, 78, 50, 70].map((x, i) => (
            <circle key={i} cx={x} cy={i < 2 ? 73 : 75} r={1.8} fill="#111" />
          ))}
        </g>
      </Frame>
    );
  }
  if (g.cat === "per") {
    // [M135] keyboard, mouse, headset
    const e = g.ergo ?? 0,
      col = e === 0 ? "#d6d3c4" : pick(g.id, ["#1f2937", "#334155", "#3f3f46"]),
      split = /Natural|Kinesis|Advantage/.test(g.name + g.brand);
    return (
      <Frame label={tx(g.name)} size={size}>
        {split ? (
          <>
            <rect x={14} y={44} width={38} height={22} rx={5} fill={col} transform="rotate(-8 33 55)" />
            <rect x={58} y={44} width={38} height={22} rx={5} fill={col} transform="rotate(8 77 55)" />
          </>
        ) : (
          <rect x={14} y={46} width={80} height={20} rx={3} fill={col} />
        )}
        <path
          d={`M${split ? 20 : 18} 52 h${split ? 70 : 72} M${split ? 20 : 18} 58 h${split ? 70 : 72}`}
          stroke="#000"
          strokeOpacity={0.25}
          strokeWidth={2}
          strokeDasharray="4 2"
        />
        <rect x={100} y={48} width={12} height={18} rx={6} fill={col} />
        <rect x={105} y={50} width={2} height={5} rx={1} fill="#94a3b8" />
        {/Headset|Evolve/.test(g.name) && (
          <>
            <path d="M40 34 a20 20 0 0 1 40 0" stroke="#475569" strokeWidth={4} fill="none" />
            <rect x={35} y={30} width={8} height={12} rx={3} fill="#334155" />
            <rect x={77} y={30} width={8} height={12} rx={3} fill="#334155" />
          </>
        )}
      </Frame>
    );
  }
  // desks
  const e = g.ergo ?? 0,
    top = g.stand ? 30 : 40,
    wood = e === 0 ? "#b45309" : pick(g.id, ["#d6c3a1", "#e5e7eb", "#a8a29e", "#78350f"]);
  return (
    <Frame label={tx(g.name)} size={size}>
      <rect x={18} y={top} width={84} height={6} rx={2} fill={wood} />
      {g.stand ? (
        <>
          <rect x={28} y={top + 6} width={5} height={70 - top} fill="#64748b" />
          <rect x={87} y={top + 6} width={5} height={70 - top} fill="#64748b" />
          <rect x={22} y={70} width={17} height={3} fill="#64748b" />
          <rect x={81} y={70} width={17} height={3} fill="#64748b" />
          <rect x={92} y={top + 1} width={6} height={3} rx={1} fill="#22c55e" />
        </>
      ) : (
        <>
          <rect x={22} y={top + 6} width={4} height={28} fill={e === 0 ? "#78350f" : "#475569"} />
          <rect x={94} y={top + 6} width={4} height={28} fill={e === 0 ? "#78350f" : "#475569"} />
          {e >= 1 && <rect x={70} y={top + 6} width={24} height={16} rx={1} fill="#475569" />}
        </>
      )}
      <rect x={48} y={top - 14} width={24} height={14} rx={1} fill="#22262d" />
      <rect x={50} y={top - 12} width={20} height={10} fill="#1e3a5f" />
    </Frame>
  );
}

export function CarPic({ c, size = 56 }: { c: Car; size?: number }) {
  const col = pick(c.id, ["#dc2626", "#2563eb", "#e5e7eb", "#4b5563", "#9ca3af", "#0d9488", "#f59e0b", "#7c3aed"]);
  const sporty = c.price >= 60000,
    small = c.price < 14000,
    sedan = !small && !sporty && c.price >= 26000,
    old = c.from < 2005;
  const L = small ? 72 : sporty ? 92 : 86,
    x0 = 60 - L / 2,
    base = 60,
    roofH = sporty ? 12 : small ? 18 : 16;
  const r = old ? 3 : 9; // boxier before the mid-2000s
  const cabin = sporty
    ? `M${x0 + L * 0.3} ${base - 12} Q${x0 + L * 0.45} ${base - 12 - roofH} ${x0 + L * 0.62} ${base - 12 - roofH + 1} Q${x0 + L * 0.75} ${base - 14} ${x0 + L * 0.85} ${base - 12}Z`
    : sedan
      ? `M${x0 + L * 0.22} ${base - 12} L${x0 + L * 0.32} ${base - 12 - roofH} L${x0 + L * 0.66} ${base - 12 - roofH} L${x0 + L * 0.8} ${base - 12}Z`
      : `M${x0 + L * 0.18} ${base - 12} L${x0 + L * 0.28} ${base - 12 - roofH} L${x0 + L * 0.86} ${base - 12 - roofH} L${x0 + L * 0.92} ${base - 12}Z`;
  return (
    <Frame label={`${c.brand} ${tx(c.name)}`} size={size} bg="#2a3547">
      <g transform="translate(60 42) scale(1.3) translate(-60 -46)">
        <path d={cabin} fill={col} />
        <path
          d={cabin}
          fill="#9ad1f5"
          opacity={0.55}
          transform={`translate(${L * 0.02} 2.5) scale(0.96 0.82)`}
          style={{ transformOrigin: `${x0 + L / 2}px ${base - 12}px` }}
        />
        <rect x={x0} y={base - 13} width={L} height={14} rx={r} fill={col} />
        <rect x={x0 + 2} y={base - 7} width={L - 4} height={1.5} fill="#000" opacity={0.15} />
        <circle cx={x0 + L * 0.2} cy={base + 1} r={7} fill="#111" />
        <circle cx={x0 + L * 0.2} cy={base + 1} r={3} fill="#9ca3af" />
        <circle cx={x0 + L * 0.8} cy={base + 1} r={7} fill="#111" />
        <circle cx={x0 + L * 0.8} cy={base + 1} r={3} fill="#9ca3af" />
        <rect x={x0 + L - 5} y={base - 10} width={4} height={3} rx={1} fill="#fde68a" />
      </g>
      {c.ev && <path d="M104 6 l-6 10 h5 l-3 9 l8 -12 h-5 l3 -7z" fill="#22c55e" />}
    </Frame>
  );
}

/** Homes: the building type, size, condition; colours stable per listing. */
export function HomePic({
  type,
  cond = 70,
  m2 = 70,
  seed = type,
  size = 56,
}: {
  type: string;
  cond?: number;
  m2?: number;
  seed?: string;
  size?: number;
}) {
  const wall = pick(seed, ["#e7d8c0", "#d9b99b", "#c7d2dd", "#e5c3a8", "#d4d4d8", "#f1e3c8"]),
    fade = cond < 50 ? 0.75 : 1;
  const win = (x: number, y: number, k: number) => (
    <rect key={k} x={x} y={y} width={7} height={8} rx={1} fill={cond < 40 && k % 3 === 0 ? "#3f3f46" : "#fde68a"} opacity={0.85} />
  );
  if (type === "house" || type === "parents") {
    const W = type === "house" ? Math.min(76, 50 + m2 / 8) : 54,
      x0 = 60 - W / 2;
    return (
      <Frame label={tr("House")} size={size} bg="#16302a">
        <rect x={0} y={62} width={120} height={18} fill="#166534" opacity={0.8} />
        <g opacity={fade}>
          <rect x={x0} y={34} width={W} height={30} fill={wall} />
          <path d={`M${x0 - 5} 36 L60 12 L${x0 + W + 5} 36Z`} fill="#9a3412" />
        </g>
        {[x0 + 6, x0 + W - 13].map((x, i) => win(x, 40, i))}
        <rect x={56} y={48} width={9} height={16} fill="#78350f" />
        <circle cx={x0 - 8} cy={52} r={8} fill="#15803d" />
        <rect x={x0 - 9} y={58} width={2} height={6} fill="#713f12" />
        {type === "parents" && <path d="M88 20 a4 4 0 0 1 7 -3 a4 4 0 0 1 7 3 q0 5 -7 9 q-7 -4 -7 -9z" fill="#f43f5e" />}
        <Wear cond={cond} x={x0} y={34} w={W} h={30} />
      </Frame>
    );
  }
  // blocks of flats; the penthouse has a terrace with plants; a room shows a shared doorbell panel
  const floors = type === "attic" ? 5 : type === "room" ? 4 : type === "studio" ? 4 : 5,
    fh = 10,
    H = floors * fh,
    x0 = 34,
    W = 52,
    top = 70 - H;
  return (
    <Frame label={tr("Flat")} size={size}>
      <g opacity={fade}>
        <rect x={x0} y={top} width={W} height={H} fill={wall} />
      </g>
      {Array.from({ length: floors }, (_, f) => [0, 1, 2, 3].map((c) => win(x0 + 4 + c * 12, top + 2 + f * fh, f * 4 + c)))}
      {type === "attic" && (
        <>
          <rect x={x0 + 10} y={top - 9} width={32} height={9} fill={wall} />
          <rect x={x0 - 2} y={top - 1} width={W + 4} height={2} fill="#64748b" />
          <circle cx={x0 + 6} cy={top - 4} r={4} fill="#16a34a" />
          <circle cx={x0 + W - 5} cy={top - 4} r={4} fill="#16a34a" />
        </>
      )}
      {(type === "studio" || type === "room" || type === "flat") && (
        <rect
          x={x0 + (type === "studio" ? 16 : type === "room" ? 28 : 4)}
          y={top + 2 + fh * 2}
          width={7}
          height={8}
          rx={1}
          fill="#f59e0b"
          stroke="#fff"
          strokeWidth={1}
        />
      )}
      {type === "room" && (
        <g>
          {[0, 1, 2].map((i) => (
            <circle key={i} cx={96} cy={30 + i * 6} r={2} fill="#fde68a" />
          ))}
        </g>
      )}
      <rect x={x0 - 4} y={70} width={W + 8} height={3} fill="#475569" />
      <Wear cond={cond} x={x0} y={top} w={W} h={H} />
    </Frame>
  );
}

/** Offices: coworking storefront, or a building whose height grows with the desks. */
export function OfficePic({
  kind,
  desks,
  cond = 70,
  seed = "o",
  size = 56,
}: {
  kind: "cowork" | "office";
  desks: number;
  cond?: number;
  seed?: string;
  size?: number;
}) {
  const glass = pick(seed, ["#7dd3fc", "#93c5fd", "#a5b4fc", "#99f6e4"]);
  if (kind === "cowork")
    return (
      <Frame label={tr("Coworking")} size={size}>
        <rect x={18} y={26} width={84} height={44} rx={2} fill="#334155" />
        <rect x={22} y={32} width={76} height={30} fill={glass} opacity={0.35} />
        {Array.from({ length: Math.min(8, desks) }, (_, i) => (
          <g key={i}>
            <rect x={26 + (i % 4) * 18} y={i < 4 ? 40 : 52} width={12} height={3} fill="#e5e7eb" />
            <rect x={30 + (i % 4) * 18} y={i < 4 ? 35 : 47} width={4} height={5} fill="#1e293b" />
          </g>
        ))}
        <rect x={18} y={20} width={84} height={7} fill="#f59e0b" />
        <circle cx={98} cy={64} r={5} fill="#16a34a" />
        <Wear cond={cond} x={18} y={26} w={84} h={44} />
      </Frame>
    );
  const floors = Math.min(7, 2 + Math.ceil(desks / 12)),
    fh = 8,
    H = floors * fh,
    W = Math.min(70, 34 + desks / 2),
    x0 = 60 - W / 2,
    top = 72 - H;
  return (
    <Frame label={tr("Office")} size={size}>
      <rect x={x0} y={top} width={W} height={H} fill="#475569" />
      {Array.from({ length: floors }, (_, f) => (
        <rect key={f} x={x0 + 3} y={top + 2 + f * fh} width={W - 6} height={fh - 3} fill={glass} opacity={cond < 45 ? 0.35 : 0.7} />
      ))}
      <rect x={56} y={64} width={8} height={8} fill="#1e293b" />
      <Wear cond={cond} x={x0} y={top} w={W} h={H} />
    </Frame>
  );
}

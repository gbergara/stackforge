// Cartoon faces and flags, ported from the prototype. Looks come from a hash of the name, so they never change.
import { fnv } from "../engine/rng";
import { tr, tx } from "../i18n";
import { CNAME, FEMALE } from "../engine/data/people";

const SKIN = ["#ffdcb8", "#f3c48c", "#e0ac69", "#c68642", "#8d5524", "#5e3b22"],
  HAIRC = ["#2b1b12", "#5a3825", "#9c5a2c", "#d9a441", "#141414", "#a9a9b3", "#b83a2b"];
const SHIRTS = ["#3b6ea5", "#6b4fa0", "#2f8f6b", "#a55b3b", "#4a5568", "#b0892f"];
export const looks = (n: string) => {
  const h = fnv(n),
    f = FEMALE.has(n.split(" ")[0]);
  // women: long hair most of the time, never bald or bearded; grey hair only for some
  return {
    skin: SKIN[h % 6],
    hair: HAIRC[(h >>> 3) % 7],
    style: f ? [1, 1, 1, 2, 3, 5][(h >>> 6) % 6] : (h >>> 6) % 6,
    glasses: (h >>> 9) % 4 === 0,
    beard: !f && (h >>> 11) % 5 === 0,
    shirt: SHIRTS[(h >>> 13) % 6],
  };
};
const HAIR = [
  <path key="0" d="M9 20Q9 8 20 8Q31 8 31 20Q28 13 20 13Q12 13 9 20Z" />,
  <path key="1" d="M8 29Q7 8 20 8Q33 8 32 29L29 29Q30 14 20 14Q10 14 11 29Z" />,
  <g key="2">
    <circle cx="20" cy="6.5" r="4" />
    <path d="M9 19Q9 9 20 9Q31 9 31 19Q27 13 20 13Q13 13 9 19Z" />
  </g>,
  <g key="3">
    <circle cx="12" cy="13" r="4" />
    <circle cx="16.5" cy="9.5" r="4" />
    <circle cx="23.5" cy="9.5" r="4" />
    <circle cx="28" cy="13" r="4" />
  </g>,
  null,
  <path key="5" d="M9 18L11 8.5L14 12.5L17 6.5L20 11.5L23 6.5L26 12.5L29 8.5L31 18Q26 13 20 13Q14 13 9 18Z" />,
];
export function Face({ name, morale = 72, shirt }: { name: string; morale?: number; shirt?: string }) {
  const L = looks(name),
    m = morale;
  const mouth = m >= 68 ? "M16 25.5Q20 29.5 24 25.5" : m >= 45 ? "M16.8 27H23.2" : "M16 28.5Q20 25 24 28.5";
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <path d="M5 41Q5 31 20 31Q35 31 35 41Z" fill={shirt || L.shirt} />
      <rect x="17" y="27" width="6" height="5" fill={L.skin} />
      <circle cx="20" cy="20" r="10.5" fill={L.skin} />
      {L.beard && <path d="M10.5 21Q11.5 31.5 20 31.5Q28.5 31.5 29.5 21Q27 27.5 20 27.8Q13 27.5 10.5 21Z" fill={L.hair} />}
      <g fill={L.hair}>{HAIR[L.style]}</g>
      <ellipse cx="16" cy="20.5" rx="1.3" ry={m < 45 ? 1 : 1.5} fill="#1b1b24" />
      <ellipse cx="24" cy="20.5" rx="1.3" ry={m < 45 ? 1 : 1.5} fill="#1b1b24" />
      {L.glasses && (
        <g fill="none" stroke="#1b1b24" strokeWidth="1">
          <circle cx="16" cy="20.5" r="2.9" />
          <circle cx="24" cy="20.5" r="2.9" />
          <path d="M18.9 20.5h2.2" />
        </g>
      )}
      <circle cx="13.3" cy="24" r="1.6" fill="#ff7a7a" opacity=".35" />
      <circle cx="26.7" cy="24" r="1.6" fill="#ff7a7a" opacity=".35" />
      <path d={mouth} fill="none" stroke="#1b1b24" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
const emoji = (cc: string) => String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
export const Flag = ({ cc }: { cc?: string }) =>
  cc ? (
    <span className="flag" title={tx(CNAME[cc] || cc)} aria-label={tx(CNAME[cc] || cc)} role="img">
      {emoji(cc)}
    </span>
  ) : null;

/** Open anyone's card from anywhere. */
export const openPerson = (id: string) => dispatchEvent(new CustomEvent("sf:person", { detail: id }));

/** [#123] A company's office countries as flags, the first few shown and the rest counted; every name in the label. */
export function Flags({ list, max = 8 }: { list: string[]; max?: number }) {
  if (!list.length) return null;
  const names = list.map((cc) => tx(CNAME[cc] || cc)).join(", ");
  return (
    <span className="flags" title={names}>
      <span className="sr-only">{tr("Offices in {{n}} countries: {{names}}", { n: list.length, names })}</span>
      <span aria-hidden="true">
        {list
          .slice(0, max)
          .map((cc) => emoji(cc))
          .join(" ")}
        {list.length > max ? ` +${list.length - max}` : ""}
      </span>
    </span>
  );
}

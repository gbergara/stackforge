// The Engine screen's references, one bullet per document, each with a link where it can have one. A reference line
// is split at "; " and at ". " before the next author ("Surname, I."), never inside brackets.
const AUTHOR = /^[A-Z][\p{L}'’-]+(?: (?:[a-z]{1,3} )?[A-Z][\p{L}'’-]+)*, [A-Z]\./u;
export function splitRefs(ref: string): string[] {
  const out: string[] = [];
  let depth = 0,
    cur = "";
  for (let i = 0; i < ref.length; i++) {
    const c = ref[i];
    if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && depth > 0) depth--;
    const rest = ref.slice(i + 2);
    if (depth === 0 && ref[i + 1] === " " && (c === ";" || (c === "." && AUTHOR.test(rest)))) {
      out.push(cur + (c === "." ? "." : ""));
      cur = "";
      i++;
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x.length > 1);
}
/** a DOI or a web address in the reference, else a Google Scholar search when it cites a dated work */
export function refLink(ref: string): string | null {
  const url = ref.match(/https?:\/\/[^\s)]+/);
  if (url) return url[0].replace(/[.,;]$/, "");
  const doi = ref.match(/\b10\.\d{4,9}\/[^\s)]+/);
  if (doi) return `https://doi.org/${doi[0].replace(/[.,;]$/, "")}`;
  if (!/\b(1[6-9]|20)\d\d\b/.test(ref)) return null;
  return `https://scholar.google.com/scholar?q=${encodeURIComponent(ref.slice(0, 240))}`;
}

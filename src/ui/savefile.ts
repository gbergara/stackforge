import { tr } from "../i18n";
// [M120] Save files: the game written to a file on the player's computer (downloads capability: the player confirms
// each file). Nothing is stored anywhere else.
type Use = (name: string) => Promise<unknown>;
const use = (): Use | undefined => (window as unknown as { claude?: { use?: Use } }).claude?.use;

/** Save to a file on the player's computer (asks them to confirm). Falls back to a plain browser download. */
export async function downloadFile(name: string, text: string): Promise<string> {
  const u = use();
  const d = u
    ? ((await Promise.race([u("downloads").catch(() => null), new Promise((r) => setTimeout(() => r(null), 8000))])) as {
        save(r: { filename: string; data: Blob }): Promise<unknown>;
      } | null)
    : null;
  const blob = new Blob([text], { type: "application/json" });
  if (d) {
    try {
      await d.save({ filename: name, data: blob });
      return tr("Saved to your computer.");
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "declined") return tr("Not saved.");
      if (code !== "unavailable" && code !== "not_granted") return tr("Couldn't save the file ({{v0}}).", { v0: code ?? "error" });
    }
  }
  try {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return tr("Saved to your Downloads folder.");
  } catch {
    return tr("This browser blocked the file: use Copy save instead.");
  }
}

/** [M120] In the installed desktop app the game saves itself to files in ~/Documents/Stackforge: latest.json (the
 * last game played), <game>.json for each game, and a copy per game year (<game> 2003.json). Written to a temp file,
 * then renamed, so a crash mid-write never leaves a broken save. Nothing else on the computer is touched. */
type Fs = {
  readFile(p: string, e: "utf8"): Promise<string>;
  writeFile(p: string, d: string, e?: "utf8"): Promise<void>;
  mkdir(p: string, o?: { recursive?: boolean }): Promise<void>;
  rename(a: string, b: string): Promise<void>;
  exists(p: string): Promise<boolean>;
};
type Desktop = {
  fs?: Fs;
  install: { state(): Promise<string>; request(): Promise<string>; open?(): Promise<string> };
  permissions?: { state(n: string): Promise<string> };
};
export const DIR = "~/Documents/Stackforge";
let dk: Promise<Desktop | null> | null = null;
export function desktop(): Promise<Desktop | null> {
  if (dk) return dk;
  const u = use();
  if (!u) return (dk = Promise.resolve(null));
  return (dk = Promise.race([
    u("desktop").catch(() => null),
    new Promise((r) => setTimeout(() => r(null), 10000)),
  ]) as Promise<Desktop | null>);
}
let fsOk: boolean | null = null; // null: not tried yet
/** Write a game to its files. Resolves the file name, or null if files aren't available. */
export async function fileAutosave(gameFile: string, year: number, text: string): Promise<string | null> {
  const d = await desktop();
  if (!d?.fs || fsOk === false) return null;
  try {
    await d.fs.mkdir(DIR, { recursive: true });
    const put = async (name: string) => {
      const tmp = `${DIR}/.${name}.tmp`;
      await d.fs!.writeFile(tmp, text, "utf8");
      await d.fs!.rename(tmp, `${DIR}/${name}`);
    };
    await put(`${gameFile}.json`);
    const yf = `${gameFile} ${year}.json`;
    if (!(await d.fs.exists(`${DIR}/${yf}`))) await put(yf);
    await put("latest.json");
    fsOk = true;
    return `${DIR}/${gameFile}.json`;
  } catch (e) {
    if (/^EPERM|^ENOSYS/.test(String((e as Error)?.message))) fsOk = false;
    return null;
  }
}
/** The last game saved to files, as text, or null. */
export async function fileLatest(): Promise<string | null> {
  const d = await desktop();
  if (!d?.fs) return null;
  try {
    return (await d.fs.exists(`${DIR}/latest.json`)) ? await d.fs.readFile(`${DIR}/latest.json`, "utf8") : null;
  } catch {
    return null;
  }
}
export const filesOn = () => fsOk === true;

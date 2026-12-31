import { phraseIn, t, tr, tx } from "./core";
import "./kept";

/** A JSON-safe translation, with values captured on the day of the event. */
export interface FeedMessage {
  key: string;
  params?: Record<string, string | number | boolean | FeedMessage | null | undefined>;
}
export type FeedText = string | FeedMessage;

export function feedMsg(key: string, params?: FeedMessage["params"]): FeedMessage {
  return params ? { key, params } : { key };
}

/** Several messages as one: a list, a paragraph of sentences, or paragraphs. */
export const listMsg = (all: FeedText[]): FeedText => (all.length ? all.reduce((a, b) => feedMsg("{{a}}, {{b}}", { a, b })) : "");
export const sentencesMsg = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}} {{b}}", { a, b }));
export const paragraphsMsg = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}}\n\n{{b}}", { a, b }));

export function renderMessage(message: FeedText, english = false): string {
  if (typeof message === "string") return message;
  if (!message.params) {
    if (english) return message.key;
    const out = tr(message.key);
    return out === message.key ? tx(out) : out; // a sentence with its values already in it: what a client answered
  }
  const values = Object.entries(message.params).map(([k, v]) => [
    k,
    v && typeof v === "object" ? renderMessage(v, english) : typeof v === "string" && !english ? phraseIn(v) : v,
  ]);
  const params = Object.fromEntries(values);
  return english ? t(message.key, { ...params, lng: "en" }) : tr(message.key, params);
}

/** A kept text in the player's language, whether it was saved as a message or (in older games) as a sentence. */
export const say = (x: FeedText | null | undefined): string => (typeof x === "string" ? tx(x) : x ? renderMessage(x) : "");
/** The same text in English, to compare. */
export const plain = (x: FeedText | null | undefined): string => (x ? renderMessage(x, true) : "");

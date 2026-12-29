import { phraseIn, t, tr } from "./core";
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
export const listMsg = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}}, {{b}}", { a, b }));
export const sentencesMsg = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}} {{b}}", { a, b }));
export const paragraphsMsg = (all: FeedMessage[]) => all.reduce((a, b) => feedMsg("{{a}}\n\n{{b}}", { a, b }));

export function renderMessage(message: FeedText, english = false): string {
  if (typeof message === "string") return message;
  if (!message.params) return english ? message.key : tr(message.key);
  const values = Object.entries(message.params).map(([k, v]) => [
    k,
    v && typeof v === "object" ? renderMessage(v, english) : typeof v === "string" && !english ? phraseIn(v) : v,
  ]);
  const params = Object.fromEntries(values);
  return english ? t(message.key, { ...params, lng: "en" }) : tr(message.key, params);
}

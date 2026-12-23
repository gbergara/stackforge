import type { FeedItem } from "./types";
import { renderMessage, type FeedText } from "../i18n/messages";

export function messageFields(title: FeedText, text: FeedText) {
  return {
    title: renderMessage(title),
    text: renderMessage(text),
    ...(typeof title === "string" ? {} : { titleMsg: title }),
    ...(typeof text === "string" ? {} : { textMsg: text }),
  };
}

/** A view only. Keep the original English routing keys even on English-created saves. */
export function displayFeed(f: FeedItem): FeedItem {
  return {
    ...f,
    en: f.en ?? f.title,
    fromEn: f.fromEn ?? f.from,
    title: f.titleMsg ? renderMessage(f.titleMsg) : f.title,
    text: f.textMsg ? renderMessage(f.textMsg) : f.text,
    from: f.fromMsg ? renderMessage(f.fromMsg) : f.from,
    choices: f.choices?.map((c) => (c.labelMsg ? { ...c, label: renderMessage(c.labelMsg) } : c)),
  };
}

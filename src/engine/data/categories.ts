import type { StackGroup } from "./tech";

export type CategoryId = "website" | "saas" | "desktop" | "shop" | "community" | "mobile" | "api" | "game" | "ai";
export interface Category {
  l: string;
  from: number;
  b2b: boolean;
  /** market potential (people or businesses who could ever use it) */
  M: number;
  /** Bass coefficients per year */
  p: number;
  q: number;
  /** monthly churn */
  churn: number;
  features: string[];
  /** later feature requests users ask for */
  requests: string[];
  need?: { group: StackGroup; any: string[]; msg: string };
  hype: [number, number, number, number, number, number];
}
// hype = [A peak height, peak year, sd (years), B plateau, k steepness, plateau midpoint year]
export const CATS: Record<CategoryId, Category> = {
  website: {
    l: "Content website",
    from: 1995,
    b2b: false,
    M: 300000,
    p: 0.02,
    q: 0.45,
    churn: 0.06,
    hype: [50, 1999.5, 1.2, 25, 1, 1997],
    features: ["Articles", "Search", "Newsletter", "Comments", "Forums", "RSS feeds"],
    requests: ["User profiles", "Mobile version", "Video", "Tagging", "Dark mode", "Bookmarks"],
  },
  saas: {
    l: "Business web app",
    from: 1998,
    b2b: true,
    M: 120000,
    p: 0.02,
    q: 0.4,
    churn: 0.02,
    hype: [35, 2008, 3, 55, 0.6, 2004],
    features: ["Dashboards", "Invoicing", "Team accounts", "Reports", "Integrations", "Audit log"],
    requests: [
      "Single sign-on",
      "Public API",
      "Exports",
      "Roles & permissions",
      "Mobile access",
      "Custom fields",
      "Webhooks",
      "Multi-currency",
    ],
  },
  desktop: {
    l: "Desktop software",
    from: 1990,
    b2b: true,
    M: 80000,
    p: 0.02,
    q: 0.3,
    churn: 0.015,
    hype: [40, 1996, 3, 20, -0.4, 2006],
    need: { group: "client", any: ["win32", "electron"], msg: "Desktop software needs a desktop client: Windows desktop or Electron" },
    features: ["File formats", "Printing", "Plugin system", "Auto-update", "Scripting", "Templates"],
    requests: ["Cloud sync", "Dark theme", "Collaboration", "Keyboard shortcuts", "Localisation"],
  },
  shop: {
    l: "Online shop platform",
    from: 1998,
    b2b: true,
    M: 60000,
    p: 0.015,
    q: 0.45,
    churn: 0.03,
    hype: [55, 2000, 1, 40, 0.8, 2003],
    features: ["Product catalogue", "Cart", "Payments", "Order emails", "Stock", "Discount codes"],
    requests: ["Multi-language", "Shipping rates", "Reviews", "Gift cards", "Analytics", "Marketplace sync"],
  },
  community: {
    l: "Social community",
    from: 1999,
    b2b: false,
    M: 900000,
    p: 0.01,
    q: 0.7,
    churn: 0.07,
    hype: [60, 2009, 2, 30, 1.2, 2007],
    features: ["Profiles", "Friends", "Photo albums", "Messages", "Groups", "News feed"],
    requests: ["Events", "Video", "Mobile app", "Likes", "Privacy controls", "Live chat"],
  },
  mobile: {
    l: "Mobile app",
    from: 2008,
    b2b: false,
    M: 1500000,
    p: 0.02,
    q: 0.6,
    churn: 0.08,
    hype: [70, 2010.5, 1.5, 35, 1.5, 2009.5],
    need: {
      group: "client",
      any: ["ios", "android", "rn", "flutter"],
      msg: "A mobile app needs a mobile client: iOS, Android, React Native or Flutter",
    },
    features: ["Onboarding", "Social feed", "Push notifications", "In-app purchases", "Offline mode", "Widgets"],
    requests: ["Dark mode", "Apple Watch", "Sharing", "Stories", "Accessibility", "Tablet layout"],
  },
  api: {
    l: "Developer API",
    from: 2005,
    b2b: true,
    M: 40000,
    p: 0.02,
    q: 0.5,
    churn: 0.02,
    hype: [45, 2012, 2.5, 40, 0.8, 2010],
    features: ["REST API", "SDKs", "Webhooks", "Usage billing", "Docs portal", "Sandbox"],
    requests: ["GraphQL", "Rate-limit tiers", "Status page", "CLI", "SLA", "EU region"],
  },
  game: {
    l: "Video game",
    from: 1990,
    b2b: false,
    M: 500000,
    p: 0.04,
    q: 0.35,
    churn: 0.12,
    hype: [45, 2012, 4, 40, 0.3, 2000],
    need: {
      group: "client",
      any: ["win32", "unity", "ios", "android"],
      msg: "A game needs a game client: Windows, Unity or a mobile platform",
    },
    features: ["Core gameplay", "Story mode", "Multiplayer", "Leaderboards", "Level editor", "Sound"],
    requests: ["New levels", "Mod support", "Cosmetics", "Controller support", "Cloud saves", "Achievements"],
  },
  ai: {
    l: "AI assistant",
    from: 2023,
    b2b: false,
    M: 3000000,
    p: 0.03,
    q: 0.6,
    churn: 0.06,
    hype: [80, 2024, 1.5, 40, 1.5, 2023],
    features: ["Chat", "Memory", "Tool use", "Voice", "Agents", "Team workspace"],
    requests: ["File uploads", "Integrations", "Fine-tuning", "On-prem", "Image input"],
  },
};

export type Model = "sub" | "freemium" | "once" | "ads";
/** How each business model works in the engine (shown in the product designer). */
export const MODEL_HOW: Record<Model, { reach: number; how: string[]; good: string; bad: string }> = {
  sub: {
    reach: 1,
    how: [
      "Every paying user pays the price every month (MRR).",
      "About 5% of users pay; sales raise that.",
      "Churn removes users, and their revenue, every month: support and quality keep them.",
    ],
    good: "Predictable recurring revenue that compounds as you grow.",
    bad: "Slow start, and slow support or bugs bleed revenue.",
  },
  freemium: {
    reach: 1.25,
    how: [
      "Free for everyone: new users arrive 25% faster (the pull of free).",
      "About 3% upgrade and pay monthly; sales raise that.",
      "Free users still cost hosting and send support tickets.",
    ],
    good: "Fastest growth of a paid model; word of mouth does the marketing.",
    bad: "Most users never pay, but they all cost hosting and support.",
  },
  once: {
    reach: 0.9,
    how: [
      "Each new buyer pays once (about 8% of new users).",
      "No monthly revenue: income stops when growth stops.",
      "Churn doesn't cost money, but shipping new versions is what drives new sales.",
    ],
    good: "Cash up front, strong in the early years of desktop software.",
    bad: "You have to keep selling: no recurring base to fall back on.",
  },
  ads: {
    reach: 1.4,
    how: [
      "Free: new users arrive 40% faster.",
      "Every active user earns the ad rate each month; sales sell sponsorships.",
      "More ads per page (a higher rate) raises churn: users hate ads.",
    ],
    good: "Huge reach for consumer products; every user earns.",
    bad: "Tiny revenue per user: you need a lot of them, and hosting grows with them.",
  },
};
/** [M54] constant-elasticity demand: conversion × (reference price ÷ price)^ε (Tellis 1988 meta-analysis, mean ε ≈ 1.8). */
export const ELASTICITY = { b2b: 1.1, consumer: 1.8 };
export const MODELS: Record<Model, { l: string; price: number; conv: number; note: string }> = {
  sub: { l: "Subscription", price: 19, conv: 0.05, note: "Monthly fee from every paying user." },
  freemium: { l: "Freemium", price: 9, conv: 0.03, note: "Free for most, a few upgrade." },
  once: { l: "One-off licence", price: 49, conv: 0.08, note: "Paid once per new buyer; no recurring revenue." },
  ads: { l: "Ads", price: 0.25, conv: 1, note: "Every active user earns a little ad money." },
};

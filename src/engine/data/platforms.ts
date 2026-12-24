// [#28] Where people use software, worldwide, by year. StatCounter Global Stats: platform market share (desktop, mobile,
// tablet; % of page views) and mobile operating system share (iOS, Android), 2009–2025, yearly CSV exports
// (https://gs.statcounter.com/platform-market-share/desktop-mobile-tablet/worldwide,
// https://gs.statcounter.com/os-market-share/mobile/worldwide). Before 2009 mobile use of the web is taken as nil.
// [year, desktop %, mobile %, tablet %, iOS % of mobile, Android % of mobile]
export const PLATFORM_SHARE: [number, number, number, number, number, number][] = [
  [2009, 98.98, 1.02, 0, 37.55, 2.66],
  [2010, 97.06, 2.94, 0, 27.23, 9.42],
  [2011, 93.91, 6.09, 0, 23.6, 20.11],
  [2012, 87.96, 10.74, 1.31, 25.21, 28.75],
  [2013, 79.18, 16.24, 4.59, 25.11, 40.97],
  [2014, 66.57, 27.14, 6.29, 24.75, 55.43],
  [2015, 59.17, 35.1, 5.73, 20.86, 66.29],
  [2016, 51.37, 43.59, 5.04, 19.98, 71.58],
  [2017, 43.75, 51.56, 4.69, 20.41, 75.45],
  [2018, 45.11, 50.88, 4.02, 20.87, 76.94],
  [2019, 46.04, 50.39, 3.57, 22.77, 75.69],
  [2020, 45.64, 51.61, 2.75, 26.31, 73.16],
  [2021, 42.31, 55.01, 2.69, 27.38, 71.98],
  [2022, 39.43, 58.32, 2.25, 27.88, 71.56],
  [2023, 42.88, 55.19, 1.94, 29.06, 70.37],
  [2024, 37.02, 60.95, 2.03, 27.85, 71.66],
  [2025, 39.92, 58.5, 1.58, 26.94, 72.77],
];
/** Share of time on phones spent in a browser rather than in apps (Flurry Analytics 2015: apps 86%, browsers 14%). */
export const MOBILE_WEB_TIME = 0.14;

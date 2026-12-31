import { newGame } from "../testPlay";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { setLang } from "../i18n/core";
import { PlacePicker, placeOfCity } from "./place";
import { searchPlaces } from "./PlaceSearch";

afterEach(() => {
  setLang("en");
});

it("searches globally and keeps eligibility restrictions in country-only pickers", () => {
  expect(searchPlaces("  SAO PAULO ")[0].cc).toBe("BR");
  expect(searchPlaces("wroclaw")[0].cc).toBe("PL");
  expect(searchPlaces("Paris", ["PT"])).toEqual([]);
  expect(searchPlaces("  ")).toEqual([]);
  expect(searchPlaces("Lisbon", ["PT"])[0].city).toBe("lis");
});

it("follows language switches without changing the city used to start a game", () => {
  setLang("es");
  expect(searchPlaces("espana")[0].cc).toBe("ES");
  expect(searchPlaces("munich")[0].label).toBe("Múnich, Alemania");
  const { city } = searchPlaces("lisboa")[0];
  expect(city).toBe("lis");
  expect(newGame(7, city).home.city).toBe("lis");
  const picker = () => renderToStaticMarkup(createElement(PlacePicker, { value: placeOfCity(city!), all: false, onChange: () => {} }));
  expect(picker()).toContain("Buscar países y ciudades");
  expect(picker()).toContain("Lisboa");
  setLang("en");
  expect(picker()).toContain("Search countries and cities");
  expect(searchPlaces("lisbon")[0].label).toBe("Lisbon, Portugal");
});

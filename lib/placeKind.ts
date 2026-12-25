import { translator, type Lang } from "./i18n";
import { en } from "./i18n/en";

type Kind = keyof typeof en.suggest.kind;

/** Google's names, and OpenStreetMap's rarer ones, for the kinds TripDeck has a word for. */
const SAME: Record<string, Kind> = {
  art_gallery: "gallery",
  tourist_attraction: "attraction",
  observation_deck: "viewpoint",
  amusement_park: "theme_park",
  national_park: "nature_reserve",
  historical_landmark: "landmark",
  fort: "castle",
  pub: "bar",
  coffee_shop: "cafe",
  dive_centre: "scuba_diving",
};

/** "muzeum" for "museum"; empty for a kind without a word in a language other than English. */
export function placeKindLabel(type: string | undefined, lang: Lang): string {
  if (!type) return "";
  const kind = SAME[type] ?? type;
  if (Object.hasOwn(en.suggest.kind, kind)) return translator(lang)(`suggest.kind.${kind as Kind}`);
  return lang === "en" && type !== "yes" ? type.replace(/_/g, " ") : "";
}

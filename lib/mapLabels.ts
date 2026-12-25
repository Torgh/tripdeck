import type { ExpressionSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { Lang } from "./i18n";

/** OpenFreeMap's labels are English or local; this puts the app's language first where the map knows the name. */
export function labelIn(textField: unknown, lang: Lang): ExpressionSpecification | undefined {
  if (lang === "en" || !Array.isArray(textField) || !JSON.stringify(textField).includes('"name')) return undefined;
  return ["coalesce", ["get", `name:${lang}`], textField] as unknown as ExpressionSpecification;
}

/** Call it once a style has loaded; a map without labels of its own (Google's tiles) is left as it is. */
export function nameInLanguage(map: MapLibreMap, lang: Lang) {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== "symbol") continue;
    const field = labelIn(layer.layout?.["text-field"], lang);
    if (field) map.setLayoutProperty(layer.id, "text-field", field);
  }
}

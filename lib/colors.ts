/** The colours of days, stays and rentals are picked for a light page; these are the same hues for a dark one. */
export const ON_DARK: Record<string, string> = {
  // Days (DAY_COLORS)
  "#0e7490": "#2bb0cd",
  "#c2410c": "#fb7c45",
  "#7c3aed": "#a98bff",
  "#15803d": "#3fbf6f",
  "#be185d": "#f06aa6",
  "#1d4ed8": "#7ea6ff",
  "#a16207": "#d9a441",
  "#475569": "#a9b4c6",
  // Travellers (PERSON_COLORS)
  "#9d174d": "#f9a8d4",
  "#1e40af": "#a5c4ff",
  "#166534": "#7ee2a8",
  "#854d0e": "#f3c969",
  // Stays and rentals (Board)
  "#0d9488": "#2dd4bf",
  "#db2777": "#f472b6",
  "#4f46e5": "#9b95ff",
  "#65a30d": "#9ccc3c",
  "#0891b2": "#38bdf8",
  "#9333ea": "#c084fc",
  "#dc2626": "#f87171",
  "#8a6a4f": "#c9a98c",
  "#0f766e": "#4fb8ad",
  "#9f1239": "#f0708e",
};

/** `color` as it shows on dark; one that is not ours (a metro line's own colour) stays as it is. */
export const onDark = (color: string) => ON_DARK[color] ?? color;

/** A CSS colour that follows the theme, like the tokens in app/palette.css. */
export const themed = (color: string) => `light-dark(${color}, ${onDark(color)})`;

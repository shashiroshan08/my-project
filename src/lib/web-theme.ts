export type ThemeChoice = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";
export const THEME_CHOICE_COOKIE = "roomieflow-theme";
export const THEME_RESOLVED_COOKIE = "roomieflow-theme-resolved";

export function parseThemeChoice(value: string | undefined | null): ThemeChoice {
  return value === "dark" || value === "system" ? value : "light";
}

export function resolveThemeChoice(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  return choice === "system" ? (systemDark ? "dark" : "light") : choice;
}

export function initialWebTheme(choiceCookie: string | undefined, resolvedCookie: string | undefined) {
  const choice = parseThemeChoice(choiceCookie);
  return { choice, theme: resolveThemeChoice(choice, resolvedCookie === "dark") };
}

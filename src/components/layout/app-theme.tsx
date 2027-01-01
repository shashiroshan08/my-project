"use client";
import { createContext, useContext, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_CHOICE_COOKIE, THEME_RESOLVED_COOKIE, parseThemeChoice, resolveThemeChoice, type ThemeChoice, type ResolvedTheme } from "@/lib/web-theme";
export type { ThemeChoice, ResolvedTheme } from "@/lib/web-theme";

const KEY = "roomieflow-web-theme";
const EVENT = "roomieflow-theme-change";
const QUERY = "(prefers-color-scheme: dark)";
let transient: ThemeChoice | null = null;
const InitialThemeContext = createContext<{ choice: ThemeChoice; theme: ResolvedTheme }>({ choice: "light", theme: "light" });

function readCookie(name: string) {
  try { return document.cookie.split("; ").find(pair => pair.startsWith(name + "="))?.slice(name.length + 1); }
  catch { return undefined; }
}

function readChoice(): ThemeChoice {
  if (transient) return transient;
  try {
    const value = window.localStorage.getItem(KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {}
  return parseThemeChoice(readCookie(THEME_CHOICE_COOKIE));
}

function systemDark() {
  return typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches;
}

function persistCookie(choice: ThemeChoice) {
  try {
    const attrs = "; Path=/; Max-Age=31536000; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");
    const theme = resolveThemeChoice(choice, systemDark());
    // No personal data: these two cookies contain only an appearance preference.
    if (readCookie(THEME_CHOICE_COOKIE) !== choice) document.cookie = THEME_CHOICE_COOKIE + "=" + choice + attrs;
    if (readCookie(THEME_RESOLVED_COOKIE) !== theme) document.cookie = THEME_RESOLVED_COOKIE + "=" + theme + attrs;
  } catch {}
}

function subscribe(callback: () => void) {
  const update = () => { persistCookie(readChoice()); callback(); };
  window.addEventListener(EVENT, update);
  window.addEventListener("storage", update);
  const media = typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;
  if (media?.addEventListener) media.addEventListener("change", update);
  else media?.addListener?.(update);
  // Migrate an existing local preference to first-paint SSR cookies.
  persistCookie(readChoice());
  return () => {
    window.removeEventListener(EVENT, update);
    window.removeEventListener("storage", update);
    if (media?.removeEventListener) media.removeEventListener("change", update);
    else media?.removeListener?.(update);
  };
}

function resolvedTheme(): ResolvedTheme {
  return resolveThemeChoice(readChoice(), systemDark());
}

export function useThemePreference() {
  const initial = useContext(InitialThemeContext);
  const choice = useSyncExternalStore(subscribe, readChoice, () => initial.choice);
  const theme = useSyncExternalStore(subscribe, resolvedTheme, () => initial.theme);
  const setChoice = (next: ThemeChoice) => {
    try { window.localStorage.setItem(KEY, next); transient = null; }
    catch { transient = next; }
    persistCookie(next);
    window.dispatchEvent(new Event(EVENT));
  };
  return { choice, theme, setChoice };
}

export function AppTheme({ children, initialChoice = "light", initialTheme = "light" }: { children: React.ReactNode; initialChoice?: ThemeChoice; initialTheme?: ResolvedTheme }) {
  const theme = useSyncExternalStore(subscribe, resolvedTheme, () => initialTheme);
  return <InitialThemeContext.Provider value={{choice: initialChoice, theme: initialTheme}}>
    <div className="rf-app-theme min-h-screen bg-page text-ink-900" data-theme={theme}>{children}</div>
  </InitialThemeContext.Provider>;
}

export function ThemeQuickToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setChoice } = useThemePreference();
  const target = theme === "dark" ? "light" : "dark";
  return <button type="button" onClick={() => setChoice(target)} aria-label={`Switch to ${target} theme`} title={`Switch to ${target} theme`} className={`rf-neu-control inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface text-xs font-semibold text-ink-700 hover:bg-surface-subtle ${compact ? "h-9 w-9" : "min-h-9 px-3 py-2"}`}>
    {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{!compact && (target === "light" ? "Light" : "Dark")}
  </button>;
}

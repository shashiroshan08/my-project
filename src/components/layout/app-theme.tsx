"use client";
import { useSyncExternalStore } from "react";

export type ThemeChoice = "light" | "dark" | "system";
const KEY = "roomieflow-web-theme";
const EVENT = "roomieflow-theme-change";
let transient: ThemeChoice | null = null;

function readChoice(): ThemeChoice {
  if (transient) return transient;
  try {
    const value = window.localStorage.getItem(KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {}
  return "light";
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
    media.removeEventListener("change", callback);
  };
}

function resolvedTheme(): "light" | "dark" {
  const choice = readChoice();
  return choice === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : choice;
}

export function useThemePreference() {
  const choice = useSyncExternalStore(subscribe, readChoice, () => "light" as ThemeChoice);
  const setChoice = (next: ThemeChoice) => {
    try { window.localStorage.setItem(KEY, next); transient = null; }
    catch { transient = next; }
    window.dispatchEvent(new Event(EVENT));
  };
  return { choice, setChoice };
}

export function AppTheme({ children }: { children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, resolvedTheme, () => "light");
  return <div className="rf-app-theme min-h-screen bg-surface-muted text-ink-900" data-theme={theme}>{children}</div>;
}

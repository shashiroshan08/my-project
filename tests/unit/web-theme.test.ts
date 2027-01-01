import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { initialWebTheme, parseThemeChoice, resolveThemeChoice } from "@/lib/web-theme";

const css = readFileSync("src/app/globals.css", "utf8");
function colors(block: string) {
  return Object.fromEntries([...block.matchAll(/--color-([\w-]+):\s*(#[a-f\d]{6}|#[a-f\d]{3});/gi)].map(([, name, value]) => [name,value]));
}
const light = colors(css.slice(css.indexOf("@theme static"), css.indexOf("@theme inline {")));
const dark = {...light,...colors(css.slice(css.indexOf('.rf-app-theme[data-theme="dark"] {'),css.indexOf("/* Bridge legacy")))};
function luminance(hex: string) {
  const source = hex.length === 4 ? [...hex.slice(1)].map(c=>c+c).join("") : hex.slice(1);
  const components = [0,2,4].map(i => Number.parseInt(source.slice(i,i+2),16)/255)
    .map(c=>c<=0.04045 ? c/12.92 : ((c+0.055)/1.055) ** 2.4);
  return components[0]*0.2126 + components[1]*0.7152 + components[2]*0.0722;
}
function contrast(a: string,b: string) {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);
}

describe("runtime web theme", () => {
  it("keeps colors in non-inline theme tokens", () => {
    expect(css).toContain("@theme static");
    expect(css.slice(css.indexOf("@theme inline {"),css.indexOf(":root {"))).not.toContain("--color-");
    expect(light.page).toBe("#e8edf4");
    expect(dark.page).not.toBe(light.page);
    expect(dark.surface).not.toBe(light.surface);
  });
  it("resolves system theme and safely ignores invalid cookie values", () => {
    expect(resolveThemeChoice("system", true)).toBe("dark");
    expect(resolveThemeChoice("system", false)).toBe("light");
    expect(parseThemeChoice("invalid")).toBe("light");
    expect(initialWebTheme("dark", "light")).toEqual({ choice:"dark",theme:"dark" });
    expect(initialWebTheme("system", "dark")).toEqual({ choice:"system",theme:"dark" });
    expect(initialWebTheme(undefined, "dark")).toEqual({ choice:"light",theme:"light" });
  });
  for (const [name,palette] of [["light",light],["dark",dark]] as const) {
    it(`${name}: readable body/secondary text on page, cards and muted surfaces`, () => {
      for (const bg of ["page","surface","surface-muted","surface-subtle"]) {
        for (const fg of ["ink-900","ink-700","ink-600","ink-500","ink-400"]) {
          expect(contrast(palette[fg],palette[bg]),`${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
    it(`${name}: status and accent text stays readable on actual semantic backgrounds`, () => {
      for (const [fg,bg] of [["accent-ink","sky-soft-50"],["accent-strong","accent-surface-strong"],["success-ink","success-50"],["warning-ink","warning-50"],["danger-ink","danger-50"]]) {
        expect(contrast(palette[fg],palette[bg]),`${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast("#ffffff",palette["royal-700"])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(palette["control-border"],palette.surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(palette["control-border"],palette["surface-muted"])).toBeGreaterThanOrEqual(3);
      expect(contrast(palette["accent-strong"],palette["surface-subtle"])).toBeGreaterThanOrEqual(4.5);
    });
  }
});


describe("liquid navigation and comet cursor", () => {
  it("keeps glass active state, opaque fallback and accessibility modes", () => {
    const shell=readFileSync("src/components/layout/app-shell.tsx","utf8");
    expect(shell).toContain("data-glass-index={mobileGlassIndex}");
    expect(shell).toContain('aria-label="Mobile quick navigation"');
    expect(css).toContain("backdrop-filter: blur(20px) saturate(165%)");
    expect(css).toContain("background: var(--rf-glass-solid)");
    expect(css).toContain(".rf-liquid-glass-nav::before { transition: none; }");
  });
  it("limits animation to desktop mouse and stops drawing when inactive", () => {
    const cursor=readFileSync("src/components/layout/comet-cursor.tsx","utf8");
    expect(cursor).toContain('event.pointerType !== "mouse"');
    expect(cursor).toContain("prefers-reduced-motion: no-preference");
    expect(cursor).toContain("MAX_POINTS = 22");
    expect(cursor).toContain("cancelAnimationFrame(frame)");
    expect(cursor).toContain('data-active="false"');
    expect(css).toMatch(/\.rf-comet-cursor\s*\{[^}]*pointer-events:\s*none/);
  });
});

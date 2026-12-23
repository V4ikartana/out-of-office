import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, parsePrefs, prefsAttributes } from "@/lib/display-prefs";

describe("display preferences (D-056)", () => {
  it("reads only known values and falls back to defaults", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("not json")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"plain":true,"text":"larger","motion":"reduce","contrast":"high"}')).toEqual({
      plain: true,
      text: "larger",
      motion: "reduce",
      contrast: "high",
      theme: "dark",
      sound: true,
      festive: true,
    });
    expect(parsePrefs('{"plain":"yes","text":"huge","motion":1}')).toEqual(DEFAULT_PREFS);
  });

  it("sets an attribute only when something differs from the default", () => {
    expect(Object.values(prefsAttributes(DEFAULT_PREFS)).every((v) => v === null)).toBe(true);
    expect(prefsAttributes({ ...DEFAULT_PREFS, plain: true, text: "large" })).toMatchObject({ "data-plain": "", "data-text": "large" });
  });

  it("keeps dark as the default and accepts light or match-my-phone (D-075)", () => {
    expect(parsePrefs('{"theme":"light"}').theme).toBe("light");
    expect(parsePrefs('{"theme":"system"}').theme).toBe("system");
    expect(parsePrefs('{"theme":"neon"}').theme).toBe("dark");
    expect(prefsAttributes({ ...DEFAULT_PREFS, theme: "light" })["data-theme"]).toBe("light");
    expect(prefsAttributes(DEFAULT_PREFS)["data-theme"]).toBeNull();
  });

  it("dresses the flat up unless this device says not to (D-087)", () => {
    expect(parsePrefs('{"festive":false}').festive).toBe(false);
    expect(prefsAttributes({ ...DEFAULT_PREFS, festive: false })["data-festive"]).toBe("off");
    expect(prefsAttributes(DEFAULT_PREFS)["data-festive"]).toBeNull();
  });

  it("plays sounds unless this device says not to (D-085)", () => {
    expect(parsePrefs('{"sound":false}').sound).toBe(false);
    expect(parsePrefs('{"sound":0}').sound).toBe(true);
    expect(prefsAttributes({ ...DEFAULT_PREFS, sound: false })["data-sound"]).toBe("off");
    expect(prefsAttributes(DEFAULT_PREFS)["data-sound"]).toBeNull();
  });
});

/**
 * Display and accessibility preferences (D-056). Kept on this device only (localStorage), never sent
 * to the server: they say nothing the household needs to know. Applied as attributes on <html> before
 * first paint by PREFS_BOOT, and styled in globals.css.
 */
export interface DisplayPrefs {
  plain: boolean; // plain-language mode: plain labels, no jokes
  text: "normal" | "large" | "larger";
  motion: "system" | "reduce";
  contrast: "normal" | "high";
  theme: "dark" | "light" | "system"; // D-075: dark is the brand default
  sound: boolean; // D-085: small effects after your own taps
  festive: boolean; // D-087: the flat dresses up on festivals and birthdays
}

export const PREFS_KEY = "ooo-display";
export const DEFAULT_PREFS: DisplayPrefs = { plain: false, text: "normal", motion: "system", contrast: "normal", theme: "dark", sound: true, festive: true };

export function parsePrefs(raw: string | null): DisplayPrefs {
  try {
    const p = JSON.parse(raw ?? "{}") as Partial<DisplayPrefs>;
    return {
      plain: p.plain === true,
      text: p.text === "large" || p.text === "larger" ? p.text : "normal",
      motion: p.motion === "reduce" ? "reduce" : "system",
      contrast: p.contrast === "high" ? "high" : "normal",
      theme: p.theme === "light" || p.theme === "system" ? p.theme : "dark",
      sound: p.sound !== false,
      festive: p.festive !== false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** The attributes for <html>; absent means default. */
export function prefsAttributes(p: DisplayPrefs): Record<string, string | null> {
  return {
    "data-plain": p.plain ? "" : null,
    "data-text": p.text === "normal" ? null : p.text,
    "data-motion": p.motion === "reduce" ? "reduce" : null,
    "data-contrast": p.contrast === "high" ? "high" : null,
    "data-theme": p.theme === "dark" ? null : p.theme,
    "data-sound": p.sound ? null : "off",
    "data-festive": p.festive ? null : "off",
  };
}

/** Runs inline in <head> before paint; mirrors parsePrefs/prefsAttributes. */
export const PREFS_BOOT = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)})||"{}"),d=document.documentElement;if(p.plain===true)d.setAttribute("data-plain","");if(p.text==="large"||p.text==="larger")d.setAttribute("data-text",p.text);if(p.motion==="reduce")d.setAttribute("data-motion","reduce");if(p.contrast==="high")d.setAttribute("data-contrast","high");if(p.theme==="light"||p.theme==="system")d.setAttribute("data-theme",p.theme);if(p.sound===false)d.setAttribute("data-sound","off");if(p.festive===false)d.setAttribute("data-festive","off");}catch(e){}})();`;

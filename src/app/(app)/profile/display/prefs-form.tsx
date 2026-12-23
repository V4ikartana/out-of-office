"use client";

import { useEffect, useState } from "react";
import { DEFAULT_PREFS, PREFS_KEY, parsePrefs, prefsAttributes, type DisplayPrefs } from "@/lib/display-prefs";

const box = "card flex flex-col gap-3 rounded-3xl p-5";
const option =
  "flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-line px-4 has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus";

/** Changes apply at once and are kept on this device only. */
export function PrefsForm() {
  const [p, setP] = useState<DisplayPrefs>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device's storage
    setP(parsePrefs(localStorage.getItem(PREFS_KEY)));
    setReady(true);
  }, []);

  function update(next: Partial<DisplayPrefs>) {
    const merged = { ...p, ...next };
    setP(merged);
    localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
    const html = document.documentElement;
    for (const [k, v] of Object.entries(prefsAttributes(merged))) {
      if (v === null) html.removeAttribute(k);
      else html.setAttribute(k, v);
    }
  }

  const radio = <K extends keyof DisplayPrefs>(key: K, value: DisplayPrefs[K], label: string, hint?: string) => (
    <label className={option}>
      <input type="radio" name={key} checked={ready && p[key] === value} onChange={() => update({ [key]: value } as Partial<DisplayPrefs>)} className="size-5 accent-[var(--accent)]" />
      <span className="flex flex-col">
        <span className="font-medium">{label}</span>
        {hint ? <span className="text-xs text-muted">{hint}</span> : null}
      </span>
    </label>
  );

  return (
    <>
      <fieldset className={box}>
        <legend className="sr-only">Appearance</legend>
        <h2 className="font-semibold">Appearance</h2>
        {radio("theme", "dark", "Dark", "The usual OOO look")}
        {radio("theme", "light", "Light", "Warm light background, dark text")}
        {radio("theme", "system", "Match my phone", "Light or dark, following your phone's setting")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Language</legend>
        <h2 className="font-semibold">Language</h2>
        {radio("plain", false, "Brand voice", "“Cost Centre”, “Mandatory Downtime” and the jokes")}
        {radio("plain", true, "Plain language", "“Money”, “Movies”, no jokes. Same features.")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Text size</legend>
        <h2 className="font-semibold">Text size</h2>
        {radio("text", "normal", "Standard")}
        {radio("text", "large", "Large", "About 12% bigger everywhere")}
        {radio("text", "larger", "Larger", "About 25% bigger everywhere")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Motion</legend>
        <h2 className="font-semibold">Motion</h2>
        {radio("motion", "system", "Follow my phone", "Animations play unless your phone asks to reduce motion")}
        {radio("motion", "reduce", "Reduce motion", "No bobbing, waving or sliding in this app")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Sound</legend>
        <h2 className="font-semibold">Sound</h2>
        {radio("sound", true, "Sound effects", "A tear, a stamp, a click, only when you do something")}
        {radio("sound", false, "Silent", "No sounds from this app")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Festive decorations</legend>
        <h2 className="font-semibold">Festive decorations</h2>
        {radio("festive", true, "Dress up", "The flat gets decorated on festivals and birthdays")}
        {radio("festive", false, "Keep it plain", "The usual flat every day. The words on Home still tell you what day it is.")}
      </fieldset>
      <fieldset className={box}>
        <legend className="sr-only">Contrast</legend>
        <h2 className="font-semibold">Contrast</h2>
        {radio("contrast", "normal", "Standard")}
        {radio("contrast", "high", "Higher contrast", "Brighter secondary text and stronger outlines")}
      </fieldset>
      <p className="text-xs text-muted" aria-live="polite">
        {ready ? "Saved on this device. Each phone keeps its own settings; nobody else sees them." : ""}
      </p>
    </>
  );
}

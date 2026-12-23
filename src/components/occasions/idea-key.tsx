"use client";

import { useState } from "react";

/** One id per filled-in form, so a double tap adds one idea. The form is rebuilt after each save, which makes a new one. */
export function IdeaKey() {
  const [key] = useState(() => crypto.randomUUID());
  return <input type="hidden" name="key" value={key} suppressHydrationWarning />;
}

/** UPI deep links (D-058). The app only opens the payer's UPI app; it never moves money itself. */
const UPI_ID = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,48}$/;

export function isUpiId(s: string): boolean {
  return UPI_ID.test(s.trim());
}

/** `upi://pay?...` with the amount filled in, or null if it can't be built safely. */
export function upiPayLink(p: { upiId: string; name: string; paise: number; note: string }): string | null {
  if (!isUpiId(p.upiId) || !Number.isInteger(p.paise) || p.paise <= 0) return null;
  const rupees = `${Math.floor(p.paise / 100)}.${String(p.paise % 100).padStart(2, "0")}`;
  const q = [
    ["pa", p.upiId.trim().toLowerCase()],
    ["pn", p.name.slice(0, 40)],
    ["am", rupees],
    ["cu", "INR"],
    ["tn", p.note.slice(0, 50)],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("&");
  return `upi://pay?${q}`;
}

/**
 * Guards against storing payment credentials in free text (FSD §5.2: "Please don't store card numbers here.").
 * Flags any 13–19 digit run (spaces or dashes allowed between digits) that passes the Luhn check.
 */
export const CARD_NUMBER_MESSAGE = "Please don't store card numbers here.";

function luhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function containsCardNumber(text: string): boolean {
  // Whole digit runs only: sliding windows would flag almost any long reference number.
  const runs = text.match(/\d(?:[ -]?\d)*/g) ?? [];
  return runs.some((run) => {
    const digits = run.replace(/[ -]/g, "");
    return digits.length >= 13 && digits.length <= 19 && luhn(digits);
  });
}

export const ID_NUMBER_MESSAGE = "Please don't store ID numbers (Aadhaar, PAN and the like) here.";

/**
 * Flags ID-document numbers in free text (FSD §6.5, FSD-STAFF-01-AC4): a 12-digit Aadhaar-like run
 * (spaces or dashes allowed in 4-4-4 groups) or a PAN pattern (5 letters, 4 digits, 1 letter).
 * Matches the database check in migration 0011, which is the one that can't be bypassed.
 */
export function containsIdNumber(text: string): boolean {
  return /(^|[^0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}([^0-9]|$)/.test(text) || /(^|[^A-Za-z0-9])[A-Za-z]{5}[0-9]{4}[A-Za-z]([^A-Za-z0-9]|$)/.test(text);
}

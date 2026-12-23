/** A sign-in link that came back with an error (expired, already used) goes back to /login. */
export function callbackFailed(params: URLSearchParams): boolean {
  return params.has("error") || params.has("error_code") || params.has("error_description");
}

/** A sign-in code from the email: Supabase sends 6–10 digits depending on project settings. */
export function normaliseSignInCode(raw: string): string | null {
  const code = raw.replace(/[\s-]/g, "");
  return /^\d{6,10}$/.test(code) ? code : null;
}

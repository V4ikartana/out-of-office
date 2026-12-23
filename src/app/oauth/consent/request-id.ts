import { z } from "zod";

/** Supabase's OAuth authorization id, as it arrives in the consent link (D-081). */
export const AuthorizationId = z.string().regex(/^[A-Za-z0-9_-]{8,200}$/);

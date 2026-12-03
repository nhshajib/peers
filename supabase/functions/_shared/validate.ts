// Shared Zod pieces. Every action schema is z.object({...}).strict() (see http.ts `action`).
import { z } from "./deps.ts";

export const uuid = z.string().uuid();
export const uuidArray = (max = 200) => z.array(uuid).max(max);
export const pin = z.string().regex(/^\d{4}$/, "pin must be 4 digits");
export const email = z.string().trim().toLowerCase().email().max(320);
/** Sign-up and password-change flows (Auth enforces the same minimum of 12 in its settings). */
export const newPassword = z.string().min(12, "password must be at least 12 characters").max(128);
/** Login accepts any non-empty password; the length rule is applied where passwords are created. */
export const loginPassword = z.string().min(1).max(256);
export const shortText = (max = 200) => z.string().trim().min(1).max(max);
export const optText = (max = 200) => z.string().trim().max(max);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => {
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, "invalid date");
export const isoTimestamp = z.string().datetime({ offset: true });
export const submitCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/);
export const claimCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,16}$/);
export const confirmationCode = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/);
export const docType = z.enum(["privacy", "terms", "cookies"]);
export const provider = z.enum(["gemini", "openrouter", "groq"]);
export const rating = z.number().int().min(1).max(5);
export const ratings = z.object({
  preparation: rating, nonverbals: rating, clarity: rating, interest: rating, dynamism: rating,
}).strict();
export const criteria = z.array(z.object({
  key: z.enum(["preparation", "nonverbals", "clarity", "interest", "dynamism"]),
  label: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).optional(),
}).strict()).length(5);

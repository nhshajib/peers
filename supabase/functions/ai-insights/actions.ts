import { action } from "../_shared/http.ts";
import type { Actions } from "../_shared/http.ts";
import { A, rateLimit, rpc } from "../_shared/rpc.ts";
import { fromHex, openBlob, sealBlob } from "../_shared/crypto.ts";
import { HttpError } from "../_shared/errors.ts";
import { provider, uuid } from "../_shared/validate.ts";
import { z } from "../_shared/deps.ts";
import { fetchModels, PROVIDER_ORDER_DEFAULT, pseudonymise, runChain, safeModel } from "./ai.ts";
import type { Attempt, Provider } from "./ai.ts";

const aad = (user: string, p: string) => `ai-key:${user}:${p}`;

interface AiContext {
  criteria: unknown;
  count: number;
  averages: unknown;
  comments: string[] | null;
  provider_order: string[] | null;
  ai_models: Record<string, string> | null;
}
interface KeyRows {
  keys: { provider: Provider; ciphertext_hex: string; key_version: number }[];
}

async function decryptKey(user: string, k: KeyRows["keys"][number]): Promise<string | null> {
  try {
    return await openBlob("AI_KEY_SECRET", k.key_version, fromHex(k.ciphertext_hex), aad(user, k.provider));
  } catch {
    return null; // unreadable key (rotated secret): treated as "no key", the chain continues
  }
}

export const actions: Actions = {
  generate: action({ section_id: uuid, presenter_id: uuid.optional(), speech_type_id: uuid.optional() },
    ["ai_context", "ai_keys_get", "students_list", "ai_run_record", "rl_hit"], async (ctx, i) => {
      const user = ctx.user!.id;
      await rateLimit("ai_generate", user, 20, "1 hour", "1 hour");
      const c = (await rpc("ai_context", {
        p_user: A.uuid(user), p_section: A.uuid(i.section_id), p_presenter: A.uuid(i.presenter_id), p_speech_type: A.uuid(i.speech_type_id),
      })) as AiContext;
      const aggregates = { criteria: c.criteria, count: c.count, averages: c.averages, comments: c.comments ?? [] };
      if (!c.count) return { fallback: true, reason: "no_feedback", aggregates };

      const [keyRows, roster] = await Promise.all([
        rpc("ai_keys_get", { p_user: A.uuid(user) }) as Promise<KeyRows>,
        rpc("students_list", { p_user: A.uuid(user), p_section: A.uuid(i.section_id) }) as Promise<{
          students: { first_name: string; last_name: string; display_name: string }[];
        }>,
      ]);
      const names = roster.students.flatMap((s) => [s.first_name, s.last_name, s.display_name]);
      const input = {
        criteria: c.criteria, count: c.count, averages: c.averages,
        comments: (c.comments ?? []).map((t) => pseudonymise(String(t), names)),
      };
      const order = (c.provider_order?.length ? c.provider_order : PROVIDER_ORDER_DEFAULT)
        .filter((p): p is Provider => (PROVIDER_ORDER_DEFAULT as string[]).includes(p));
      const attempts: Attempt[] = [];
      for (const p of order) {
        const row = keyRows.keys.find((k) => k.provider === p);
        const key = row ? await decryptKey(user, row) : null;
        if (key) attempts.push({ provider: p, apiKey: key, model: safeModel(p, c.ai_models?.[p]) });
      }
      const out = await runChain(attempts, input);
      if (!out.ok) return { fallback: true, reason: attempts.length ? "providers_failed" : "no_keys", tried: out.tried, aggregates };
      await rpc("ai_run_record", {
        p_user: A.uuid(user), p_section: A.uuid(i.section_id), p_provider: A.text(out.provider), p_model: A.text(out.model),
        p_scope: A.jsonb({ presenter_id: i.presenter_id ?? null, speech_type_id: i.speech_type_id ?? null }), p_result: A.jsonb(out.insights),
      });
      return { fallback: false, provider: out.provider, model: out.model, tried: out.tried, insights: out.insights };
    }),

  fetch_models: action({ provider, key: z.string().trim().min(8).max(300).optional() }, ["ai_keys_get", "rl_hit"], async (ctx, i) => {
    const user = ctx.user!.id;
    await rateLimit("ai_models", user, 30, "1 hour", "1 hour");
    let key = i.key ?? null;
    if (!key) {
      const rows = (await rpc("ai_keys_get", { p_user: A.uuid(user) })) as KeyRows;
      const row = rows.keys.find((k) => k.provider === i.provider);
      key = row ? await decryptKey(user, row) : null;
    }
    if (!key) throw new HttpError(404, "no_key", "No key saved for this provider");
    try {
      return { provider: i.provider, models: await fetchModels(i.provider, key) };
    } catch {
      throw new HttpError(502, "provider_unavailable", "The provider did not answer");
    }
  }),

  save_key: action({ provider, key: z.string().trim().min(8).max(300).regex(/^[\x21-\x7e]+$/) }, ["ai_key_put"], async (ctx, i) => {
    const sealed = await sealBlob("AI_KEY_SECRET", i.key, aad(ctx.user!.id, i.provider));
    return rpc("ai_key_put", {
      p_user: A.uuid(ctx.user!.id), p_provider: A.text(i.provider), p_ciphertext: A.bytea(sealed.blob),
      p_hint: A.text("*" + i.key.slice(-4)), p_key_version: A.int(sealed.version),
    });
  }),

  delete_key: action({ provider }, ["ai_key_delete"], (ctx, i) =>
    rpc("ai_key_delete", { p_user: A.uuid(ctx.user!.id), p_provider: A.text(i.provider) })),
};

import { z } from "./deps.ts";
import { action } from "./http.ts";
import type { Action, AuthKind, Ctx } from "./http.ts";
import { A, rpc } from "./rpc.ts";
import type { RpcArgs } from "./rpc.ts";

/** An action that is exactly one app.<fn> call. */
export function rpcAction<S extends z.ZodRawShape>(
  fn: string,
  shape: S,
  args: (ctx: Ctx, input: z.infer<z.ZodObject<S>>) => RpcArgs,
  auth?: AuthKind,
): Action {
  return action(shape, [fn], (ctx, input) => rpc(fn, args(ctx, input)), auth);
}

/** p_token for student actions, p_user for instructor actions. */
export const tok = (ctx: Ctx) => A.text(ctx.token);
export const usr = (ctx: Ctx) => A.uuid(ctx.user!.id);

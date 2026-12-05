import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { aiInsights, instructorApi, instructorAuth, superAdmin } from "@/lib/api/instructor";
import { ik, useInstructorAuth } from "@/lib/queries/instructor";

/* Profile and security, terms and privacy, and the super-admin tools (invites, legal versions, vault). */

export const PROVIDERS = ["gemini", "openrouter", "groq"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const providerName: Record<Provider, string> = { gemini: "Google Gemini", openrouter: "OpenRouter", groq: "Groq" };

export type Profile = {
  user_id: string;
  display_name: string | null;
  time_zone: string | null;
  ai_provider_order: Provider[] | null;
  ai_models: Partial<Record<Provider, string>> | null;
  email: string | null;
  is_super_admin: boolean;
  /** Only the provider and a hint like "*abcd" ever come back; the key itself never does. */
  ai_keys: { provider: Provider; key_hint: string | null }[];
};
export type ProfilePatch = {
  display_name?: string;
  time_zone?: string;
  ai_provider_order?: Provider[];
  ai_models?: Partial<Record<Provider, string>>;
};

export const DOC_TYPES = ["privacy", "terms", "cookies"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export type LegalDoc = { doc_type: DocType; version: number; body_md: string | null; published_at?: string | null };
export type LegalVersion = { id: string; version: number; body_md: string; published_by: string | null; published_at: string; is_current: boolean };

export type InstructorRow = {
  email: string;
  is_super_admin: boolean;
  invited_at: string;
  accepted: boolean;
  accepted_user_id: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  section_count: number;
};
export type InviteResult = { ok: boolean; email: string; status: "invited" | "reactivated" | "already_active"; invited: true };
export type VaultLabel = { label: string; created_at: string; last_revealed_at: string | null };

const key = (uid: string, ...rest: string[]) => [...ik.all, uid, "account", ...rest] as const;

function useUid() {
  const a = useInstructorAuth();
  return a.session?.user.id ?? null;
}

/* ---------- profile ---------- */

export function useProfile() {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "profile"),
    queryFn: ({ signal }) => instructorApi<Profile>("get_profile", {}, signal),
    enabled: !!uid,
    staleTime: 60_000,
  });
}

/** Saves a patch; the answer is the whole profile, so the cache takes it as is. The sidebar name lives in batch_init. */
export function useUpdateProfile() {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => instructorApi<Profile>("update_profile", patch),
    onSuccess: (p, patch) => {
      qc.setQueryData(key(uid, "profile"), p);
      if (patch.display_name !== undefined || patch.time_zone !== undefined) void qc.invalidateQueries({ queryKey: ik.init(uid) });
    },
  });
}

export function useSaveKey() {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { provider: Provider; key: string }) => aiInsights<{ ok: true; provider: Provider; key_hint: string }>("save_key", v),
    onSuccess: (r) => {
      qc.setQueryData<Profile>(key(uid, "profile"), (p) =>
        p ? { ...p, ai_keys: [...p.ai_keys.filter((k) => k.provider !== r.provider), { provider: r.provider, key_hint: r.key_hint }] } : p,
      );
      qc.removeQueries({ queryKey: key(uid, "models", r.provider) });
    },
  });
}

export function useDeleteKey() {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: Provider) => aiInsights<{ ok: true }>("delete_key", { provider }),
    onSuccess: (_r, provider) => {
      qc.setQueryData<Profile>(key(uid, "profile"), (p) => (p ? { ...p, ai_keys: p.ai_keys.filter((k) => k.provider !== provider) } : p));
      qc.removeQueries({ queryKey: key(uid, "models", provider) });
    },
  });
}

/** Model list from the provider, using the saved key. Loaded on demand (30 per hour server-side). */
export function useModels(provider: Provider, enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "models", provider),
    queryFn: ({ signal }) => aiInsights<{ provider: Provider; models: { id: string; name: string }[] }>("fetch_models", { provider }, signal),
    enabled: enabled && !!uid,
    staleTime: 30 * 60_000,
    retry: false,
  });
}

/** Replaces every earlier code; the ten new ones are shown once. */
export const generateBackupCodes = () => instructorAuth.generateBackupCodes();
export const deleteAccount = () => instructorApi<{ ok: true }>("delete_account", { confirm: true });

/* ---------- terms and privacy ---------- */

export function useLegalCurrent(doc: DocType) {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "legal", doc),
    queryFn: ({ signal }) => instructorApi<LegalDoc>("legal_get_current", { doc_type: doc }, signal),
    enabled: !!uid,
    staleTime: 5 * 60_000,
  });
}

export function useLegalHistory(doc: DocType, enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "legal-history", doc),
    queryFn: ({ signal }) => superAdmin<{ versions: LegalVersion[] }>("legal.history", { doc_type: doc }, signal),
    enabled: enabled && !!uid,
  });
}

export function usePublishLegal() {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { doc_type: DocType; body_md: string }) => superAdmin<{ ok: true; version: number; id: string }>("legal.publish", v),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: key(uid, "legal", v.doc_type) });
      void qc.invalidateQueries({ queryKey: key(uid, "legal-history", v.doc_type) });
    },
  });
}

/* ---------- super admin: instructors ---------- */

export function useInstructors(enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "instructors"),
    queryFn: ({ signal }) => superAdmin<{ instructors: InstructorRow[] }>("list_instructors", {}, signal),
    enabled: enabled && !!uid,
  });
}

function useInstructorsMutation<V, R>(fn: (v: V) => Promise<R>) {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // invite_email_failed still saved the row, so refresh on failure too
    onSettled: () => qc.invalidateQueries({ queryKey: key(uid, "instructors") }),
  });
}

/** New address: an invitation email. A revoked instructor: lifts the sign-in ban and sends a password-reset link. */
export const useInvite = () =>
  useInstructorsMutation((v: { email: string; is_super_admin?: boolean }) => superAdmin<InviteResult>("invite", v));
export const useRevoke = () => useInstructorsMutation((email: string) => superAdmin<{ ok: true }>("revoke", { email }));

/* ---------- super admin: vault ---------- */

export function useVault(enabled: boolean) {
  const uid = useUid();
  return useQuery({
    queryKey: key(uid ?? "none", "vault"),
    queryFn: ({ signal }) => superAdmin<{ labels: VaultLabel[] }>("vault.list", {}, signal),
    enabled: enabled && !!uid,
  });
}

function useVaultMutation<V, R>(fn: (v: V) => Promise<R>) {
  const uid = useUid() ?? "none";
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: key(uid, "vault") }) });
}

export const useVaultPut = () => useVaultMutation((v: { label: string; secret: string }) => superAdmin("vault.put", v));
export const useVaultDelete = () => useVaultMutation((label: string) => superAdmin("vault.delete", { label }));
/** Never cached: the secret lives only in the dialog's state. Refreshes "last revealed". */
export const useVaultReveal = () =>
  useVaultMutation((v: { label: string; password: string }) => superAdmin<{ label: string; secret: string }>("vault.reveal", v));

import { ComingNext } from "@/pages/instructor/ComingNext";

export default function AdminVaultPage() {
  return (
    <ComingNext
      title="Key vault"
      lead="Site administrator tools."
      will={[
        "Invite instructors and remove their access",
        "Manage the shared AI keys behind coaching insights, with a fresh password check"
      ]}
    />
  );
}

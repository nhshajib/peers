import { useEffect } from "react";
import { useInstructorAuth, useInstructorInit } from "@/lib/queries/instructor";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { buttonVariants } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { Instructors } from "@/pages/instructor/account/Instructors";
import { SettingsSection } from "@/pages/instructor/account/SettingsSection";
import { Vault } from "@/pages/instructor/account/Vault";

/**
 * Site administration (super admin only; batch_init `is_super_admin`, enforced again in SQL):
 * who can sign in as an instructor, and the encrypted vault. `content` width.
 */
export default function AdminVaultPage() {
  const init = useInstructorInit();
  const auth = useInstructorAuth();

  useEffect(() => {
    document.title = "Site administration | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, []);

  if (init.isPending) {
    return (
      <div className="max-w-[936px]" role="status" aria-label="Loading">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-2 h-5 w-80" />
      </div>
    );
  }

  if (!init.data?.is_super_admin) {
    return (
      <div className="max-w-[640px]">
        <PageHeader title="Site administration" />
        <EmptyState className="mt-6" title="This page is for the site administrator">
          Inviting instructors, publishing the terms and the vault are kept to the site administrator. To get another instructor added, ask them.
        </EmptyState>
        <TLink to="/instructor/dashboard" className={cn(buttonVariants({ variant: "secondary", size: "md" }), "mt-1")}>
          Back to class day
        </TLink>
      </div>
    );
  }

  return (
    <div className="max-w-[936px]">
      <PageHeader
        title="Site administration"
        lede={
          <>
            Who can sign in as an instructor, and the vault. The{" "}
            <TLink to="/instructor/legal" className="font-medium text-foreground underline decoration-1 underline-offset-[3px]">
              terms and privacy notice
            </TLink>{" "}
            are published from their own page.
          </>
        }
        className="pb-6"
      />
      <SettingsSection
        stacked
        id="instructors"
        title="Instructors"
        intro="Only invited addresses can create an instructor account. Removing access signs the instructor out and blocks sign-in; their sections stay."
      >
        <Instructors me={init.data.profile.email ?? auth.session?.user.email ?? null} />
      </SettingsSection>
      <SettingsSection stacked id="vault" title="Vault" intro="Encrypted secrets for running the site. Showing one asks for your password again and is recorded.">
        <Vault />
      </SettingsSection>
    </div>
  );
}

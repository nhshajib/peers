import { useEffect } from "react";
import { useInstructorInit } from "@/lib/queries/instructor";
import { useProfile } from "@/lib/queries/instructor/account";
import { TLink } from "@/components/nav/TLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { AiKeys } from "@/pages/instructor/account/AiKeys";
import { BackupCodes } from "@/pages/instructor/account/BackupCodes";
import { DeleteAccount } from "@/pages/instructor/account/DeleteAccount";
import { DetailsForm } from "@/pages/instructor/account/DetailsForm";
import { PasswordForm } from "@/pages/instructor/account/PasswordForm";
import { TwoStep } from "@/pages/instructor/account/TwoStep";
import { SettingsSection } from "@/pages/instructor/account/SettingsSection";

const link = "font-medium text-foreground underline decoration-1 underline-offset-[3px]";

/**
 * Profile and security: the name students see and the time zone, password, backup codes, the
 * AI keys behind coaching insights, and deleting the account. `content` width; each group is a
 * settings section with its explanation on the left from 1024 px.
 */
export default function InstructorProfilePage() {
  const profile = useProfile();
  const init = useInstructorInit();

  useEffect(() => {
    document.title = "Profile and security | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, []);

  const p = profile.data;

  return (
    <div className="max-w-[936px]">
      <PageHeader
        title="Profile and security"
        lede={p?.email ? <>Signed in as <span className="[overflow-wrap:anywhere]">{p.email}</span>.</> : "Your name, password and sign-in safety."}
        className="pb-6"
      />
      {profile.isError ? (
        <div className="border-t border-border pt-6">
          <ErrorState onRetry={() => profile.refetch()}>Your profile did not load. Check your connection and try again.</ErrorState>
        </div>
      ) : !p ? (
        <ProfileSkeleton />
      ) : (
        <>
          <SettingsSection id="details" title="Your details" intro="Students see this name on schedules and feedback.">
            <DetailsForm key={`${p.display_name}|${p.time_zone}`} profile={p} />
          </SettingsSection>
          <SettingsSection id="password" title="Password" intro="Changing it keeps you signed in here.">
            <PasswordForm email={p.email} />
          </SettingsSection>
          <SettingsSection
            id="two-step"
            title="Two-step sign-in"
            intro="After your password, sign-in also asks for a 6-digit code from an app on your phone, so a stolen password alone cannot open your class records."
          >
            <TwoStep />
          </SettingsSection>
          <SettingsSection
            id="backup"
            title="Backup codes"
            intro="If two-step sign-in is on and you lose your phone, one of these codes turns it off so you can sign in with your password."
          >
            <BackupCodes email={p.email} />
          </SettingsSection>
          <SettingsSection
            id="ai"
            title="AI keys for coaching insights"
            intro={
              <>
                Insights use your own provider keys, tried in this order until one answers. Only feedback averages and comments are sent, with names
                removed. Without a key, insights are worked out on this device.
              </>
            }
          >
            <AiKeys profile={p} />
          </SettingsSection>
          <SettingsSection
            id="delete"
            title="Delete account"
            intro={
              <>
                Deletes your sections and everything in them. Read the <TLink to="/instructor/legal" className={link}>terms and privacy notice</TLink>{" "}
                for what is kept.
              </>
            }
          >
            <DeleteAccount email={p.email} sectionCount={init.data?.sections.length ?? 0} isSuperAdmin={p.is_super_admin} />
          </SettingsSection>
        </>
      )}
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Loading your profile" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="grid gap-4 border-t border-border py-8 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-10">
          <div>
            <Skeleton className="h-6 w-36" />
            <Skeleton className="mt-2 h-4 w-52" />
          </div>
          <div className="max-w-[480px]">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="mt-1.5 h-11 w-full" />
            <Skeleton className="mt-5 h-5 w-24" />
            <Skeleton className="mt-1.5 h-11 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

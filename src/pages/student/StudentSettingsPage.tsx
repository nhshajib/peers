import { useState } from "react";
import { formatTime, formatWhen } from "@/lib/format";
import { useStudentSession } from "@/lib/session/studentSession";
import { getThemePref, setThemePref, type ThemePref } from "@/lib/theme";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useSignOut } from "./AccountSheet";

/** "at midnight tonight" rather than "tomorrow at 12:00 AM". */
function endsPhrase(at: number) {
  const t = formatTime(at);
  return t.startsWith("12:00") && t.endsWith("AM") ? "at midnight tonight" : formatWhen(at);
}

/**
 * `/dashboard/settings`: theme, how long this device stays signed in, sign out.
 * The session lives in this tab only (sessionStorage), so there is no "remember this
 * device" switch to offer; the page says so instead.
 */
export default function StudentSettingsPage() {
  const session = useStudentSession();
  const signOut = useSignOut();
  const [theme, setTheme] = useState<ThemePref>(getThemePref);
  const [said, setSaid] = useState("");

  const pick = (v: ThemePref) => {
    setTheme(v);
    setThemePref(v);
    setSaid(v === "system" ? "Theme follows your device." : `${v === "dark" ? "Dark" : "Light"} theme on.`);
  };

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <div className="pf-stagger max-w-[560px]">
        <h1 className="text-h1 lg:text-title" style={{ ["--i" as string]: 0 }}>
          Settings
        </h1>

        <section aria-labelledby="theme-h" className="mt-7" style={{ ["--i" as string]: 1 }}>
          <h2 id="theme-h" className="border-b border-rule-strong pb-2 font-display text-h2">
            Theme
          </h2>
          <p className="mt-3 text-small text-ink-2">System matches your phone or computer, and switches with it.</p>
          <SegmentedControl
            legend="Theme"
            className="mt-3"
            value={theme}
            onChange={pick}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "System" },
            ]}
          />
          <p className="sr-only" aria-live="polite">
            {said}
          </p>
        </section>

        <section aria-labelledby="device-h" className="mt-10" style={{ ["--i" as string]: 2 }}>
          <h2 id="device-h" className="border-b border-rule-strong pb-2 font-display text-h2">
            This device
          </h2>
          <p className="mt-3 text-small text-ink-2">
            You stay signed in in this tab until you close it or until midnight, whichever comes first
            {session ? <>; this session ends <span className="tnum font-semibold text-foreground">{endsPhrase(session.expiresAt)}</span></> : null}.
            Nothing is remembered after that, so a shared computer is safe once the tab is closed.
          </p>
          <Button variant="secondary" className="mt-4 w-full sm:w-auto" onClick={signOut}>
            Sign out of this device
          </Button>
        </section>

        <p className="mt-10 text-small text-ink-2" style={{ ["--i" as string]: 3 }}>
          Change your PIN on{" "}
          <TLink to="/dashboard/profile" className="font-semibold underline decoration-1 underline-offset-[3px]">
            Profile and PIN
          </TLink>
          . Read the{" "}
          <TLink to="/privacy" className="font-semibold underline decoration-1 underline-offset-[3px]">
            privacy policy
          </TLink>
          .
        </p>
      </div>
    </div>
  );
}

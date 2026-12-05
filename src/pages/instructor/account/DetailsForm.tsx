import { useMemo, useState, type FormEvent } from "react";
import { useUpdateProfile, type Profile } from "@/lib/queries/instructor/account";
import { COURSE_TZ } from "@/lib/dateOnly";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { toast } from "@/components/ui/Toast";
import { accountProblem, type AccountProblem } from "./errors";
import { Select } from "./SettingsSection";

const FALLBACK_ZONES = [COURSE_TZ, "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "UTC"];

/** Every IANA zone the browser knows, the course zone first. */
export function timeZones(current?: string | null): string[] {
  const intl = Intl as typeof Intl & { supportedValuesOf?: (k: "timeZone") => string[] };
  let all: string[];
  try {
    all = intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : FALLBACK_ZONES;
  } catch {
    all = FALLBACK_ZONES;
  }
  const set = new Set([COURSE_TZ, ...(current ? [current] : []), ...all]);
  return [...set];
}

const zoneLabel = (z: string) => z.replace(/_/g, " ").replace(/\//g, " / ");

/** Display name (what students see) and time zone. Save only lights up when something changed. */
export function DetailsForm({ profile }: { profile: Profile }) {
  const [name, setName] = useState(profile.display_name ?? "");
  const [zone, setZone] = useState(profile.time_zone ?? COURSE_TZ);
  const [problem, setProblem] = useState<AccountProblem | null>(null);
  const save = useUpdateProfile();
  const zones = useMemo(() => timeZones(profile.time_zone), [profile.time_zone]);

  const nameChanged = name.trim() !== (profile.display_name ?? "").trim();
  const zoneChanged = zone !== (profile.time_zone ?? COURSE_TZ);
  const dirty = nameChanged || zoneChanged;
  const nameErr = name.trim().length === 0 ? "Enter the name students see, for example Dr. Rivera." : null;
  const [tried, setTried] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (nameErr || !dirty || save.isPending) return;
    setProblem(null);
    try {
      await save.mutateAsync({
        ...(nameChanged ? { display_name: name.trim() } : {}),
        ...(zoneChanged ? { time_zone: zone } : {}),
      });
      setTried(false);
      toast({ message: nameChanged && zoneChanged ? "Saved your name and time zone." : nameChanged ? "Saved your name." : "Saved your time zone." });
    } catch (err) {
      setProblem(accountProblem(err, "Your details were not saved. Try again."));
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex max-w-[480px] flex-col gap-5">
      <Field
        label="Name shown to students"
        error={(tried && nameErr) || (problem?.field === "display_name" ? problem.message : undefined)}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" name="display_name" />
      </Field>
      <Field
        label="Time zone"
        hint="Used for your own times. Class days and booking windows always follow the course calendar (New York)."
        error={problem?.field === "time_zone" ? problem.message : undefined}
      >
        <Select value={zone} onChange={(e) => setZone(e.target.value)} name="time_zone">
          {zones.map((z) => (
            <option key={z} value={z}>
              {zoneLabel(z)}
            </option>
          ))}
        </Select>
      </Field>
      <div>
        <p className="text-small font-semibold">Sign-in email</p>
        <p className="mt-1 text-ink-2 [overflow-wrap:anywhere]">{profile.email ?? "Not available"}</p>
        <p className="mt-1 text-small text-muted-foreground">To change it, ask the site administrator.</p>
      </div>
      {problem && !problem.field ? (
        <div role="alert">
          <Callout tone="destructive">{problem.message}</Callout>
        </div>
      ) : null}
      <div>
        <Button type="submit" variant={dirty ? "primary" : "secondary"} disabled={!dirty} loading={save.isPending} loadingLabel="Saving…">
          Save details
        </Button>
      </div>
    </form>
  );
}

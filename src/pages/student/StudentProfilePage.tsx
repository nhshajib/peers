import { useRef, useState, type FormEvent } from "react";
import { isApiError } from "@/lib/api/http";
import { studentApi } from "@/lib/api/student";
import { formatWhen, initials, plural } from "@/lib/format";
import { getStudentToken, useStudentSession } from "@/lib/session/studentSession";
import { isWeakPin, WEAK_PIN_RULE } from "@/lib/weakPin";
import { TLink } from "@/components/nav/TLink";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PinInput } from "@/components/ui/PinInput";
import { SuccessSheet } from "@/components/ui/SuccessSheet";
import { accountLinks, useSignOut } from "./AccountSheet";

/**
 * `/dashboard/profile`: who is signed in, change PIN (current PIN, new PIN twice,
 * the weak-PIN rule checked before the request), links to bookings and settings,
 * and Sign out.
 */

type Which = "old" | "next" | "again";
type Errors = Partial<Record<Which, string>>;

function changePinError(e: unknown): Errors {
  if (!isApiError(e)) return { old: "Couldn’t change your PIN. Try again." };
  switch (e.code) {
    case "weak_pin":
      return { next: `That PIN is too easy to guess. ${WEAK_PIN_RULE}` };
    case "invalid_credentials": {
      const left = typeof e.extras.attempts_left === "number" ? e.extras.attempts_left : null;
      return {
        old:
          left !== null
            ? `That is not your current PIN. ${plural(left, "try", "tries")} left before PIN entry locks for 24 hours.`
            : "That is not your current PIN. Check it and try again.",
      };
    }
    case "locked": {
      const until = typeof e.extras.locked_until === "string" ? formatWhen(e.extras.locked_until) : null;
      return {
        old: `Too many wrong PINs, so PIN entry is locked${until ? ` until ${until}` : " for 24 hours"}. You stay signed in on this device. Ask your instructor if you need it sooner.`,
      };
    }
    case "ip_throttled":
    case "rate_limited":
      return { old: "Too many tries from this network. Wait 15 minutes, then try again." };
    case "network_error":
      return { old: "You appear to be offline. Your PIN is unchanged. Check your connection and try again." };
    default:
      return { old: "Couldn’t change your PIN. Try again in a moment." };
  }
}

export default function StudentProfilePage() {
  const session = useStudentSession();
  const signOut = useSignOut();
  if (!session) return null;
  const s = session.student;

  return (
    <div className="px-5 pt-5 lg:px-0 lg:pt-8">
      <div className="pf-stagger max-w-[640px]">
        <header className="flex items-center gap-4" style={{ ["--i" as string]: 0 }}>
          <span
            aria-hidden="true"
            className="grid h-14 w-14 flex-none place-items-center rounded-full border border-border bg-paper-2 font-display text-[20px]"
          >
            {initials(s.display_name)}
          </span>
          <div className="min-w-0">
            <h1 className="text-h1 lg:text-title [overflow-wrap:anywhere]">{s.display_name}</h1>
            <p className="text-small text-ink-2">{s.section_name}</p>
          </div>
        </header>
        <p className="mt-3 text-small text-ink-2" style={{ ["--i" as string]: 0 }}>
          Name spelled wrong? Ask your instructor to correct it on the roster.
        </p>

        <nav aria-label="Account" className="mt-7 lg:hidden" style={{ ["--i" as string]: 1 }}>
          <ul role="list" className="border-t border-border">
            {accountLinks
              .filter((l) => l.to !== "/dashboard/profile")
              .map((l) => (
                <li key={l.to} className="border-b border-border">
                  <TLink
                    to={l.to}
                    prefetchData={l.prefetch}
                    className="-mx-2 grid min-h-[60px] grid-cols-[24px_minmax(0,1fr)_20px] items-center gap-3 rounded px-2 no-underline transition-[background-color] duration-1 ease-out hover:bg-accent"
                  >
                    <Icon name={l.icon} size={20} className="text-ink-2" />
                    <span className="min-w-0">
                      <span className="block font-medium">{l.label}</span>
                      <span className="block text-small text-ink-2">{l.hint}</span>
                    </span>
                    <Icon name="chevron-right" size={18} className="text-ink-2" />
                  </TLink>
                </li>
              ))}
          </ul>
        </nav>

        <ChangePin />

        <section aria-labelledby="out-h" className="mt-10 border-t border-border pt-5" style={{ ["--i" as string]: 3 }}>
          <h2 id="out-h" className="font-display text-h2">
            Sign out
          </h2>
          <p className="mt-1 text-small text-ink-2">Signs you out on this device. Use it on a shared or lab computer.</p>
          <Button variant="secondary" className="mt-3 w-full sm:w-auto" onClick={signOut}>
            Sign out of this device
          </Button>
        </section>
      </div>
    </div>
  );
}

function ChangePin() {
  const [oldPin, setOld] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const pinHeading = useRef<HTMLHeadingElement>(null);
  // Remount the PIN inputs after a change so they start empty.
  const [round, setRound] = useState(0);
  // A rejected new PIN also empties the repeat, so the two are typed fresh together.
  const [againRound, setAgainRound] = useState(0);
  const refs = { old: useRef<HTMLInputElement>(null), next: useRef<HTMLInputElement>(null), again: useRef<HTMLInputElement>(null) };

  const clear = (k: Which) => errors[k] && setErrors((e) => ({ ...e, [k]: undefined }));
  // A PIN input clears its digits when it turns invalid; keep our copy in step.
  const show = (found: Errors) => {
    setErrors(found);
    if (found.old) setOld("");
    if (found.next) {
      setNext("");
      setAgain("");
      setAgainRound((r) => r + 1);
    }
    if (found.again) setAgain("");
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: Errors = {};
    if (oldPin.length !== 4) found.old = "Enter your current 4-digit PIN.";
    if (next.length !== 4) found.next = "Enter a new 4-digit PIN.";
    else if (next === oldPin) found.next = "Pick a PIN that is different from your current one.";
    else if (isWeakPin(next)) found.next = `That PIN is too easy to guess. ${WEAK_PIN_RULE}`;
    if (!found.next && again !== next) found.again = "The two new PINs do not match. Type the new PIN again.";
    show(found);
    const first = (["old", "next", "again"] as Which[]).find((k) => found[k]);
    if (first) {
      refs[first].current?.focus();
      return;
    }
    setBusy(true);
    try {
      await studentApi.changePin({ studentToken: getStudentToken() }, oldPin, next);
      setOld("");
      setNext("");
      setAgain("");
      setRound((r) => r + 1);
      setChanged(true);
    } catch (err) {
      const mapped = changePinError(err);
      show(mapped);
      // The inputs are disabled while the request runs; focus once they are enabled again.
      const el = mapped.next ? refs.next : refs.old;
      requestAnimationFrame(() => el.current?.focus());
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="pin-h" className="mt-10" style={{ ["--i" as string]: 2 }}>
      <h2 id="pin-h" ref={pinHeading} tabIndex={-1} className="border-b border-rule-strong pb-2 font-display text-h2 outline-none">
        Change PIN
      </h2>
      <SuccessSheet
        open={changed}
        onOpenChange={setChanged}
        returnFocus={pinHeading}
        title="PIN changed"
        description="Use your new PIN next time you sign in. Other devices were signed out; this one stays signed in."
      />
      <p className="mt-3 text-small text-ink-2">
        Use 4 digits that are hard to guess. {WEAK_PIN_RULE} Changing it signs you out everywhere else.
      </p>
      <form onSubmit={submit} noValidate className="mt-5 flex flex-col gap-6" key={round}>
        <Field label="Current PIN" error={errors.old}>
          <PinInput
            ref={refs.old}
            mode="current"
            name="old-pin"
            disabled={busy}
            onChange={(v) => {
              setOld(v);
              clear("old");
            }}
          />
        </Field>
        <Field label="New PIN" error={errors.next}>
          <PinInput
            ref={refs.next}
            mode="new"
            name="new-pin"
            disabled={busy}
            onChange={(v) => {
              setNext(v);
              clear("next");
            }}
          />
        </Field>
        <Field label="New PIN again" error={errors.again}>
          <PinInput
            key={againRound}
            ref={refs.again}
            mode="new"
            name="new-pin-again"
            disabled={busy}
            onChange={(v) => {
              setAgain(v);
              clear("again");
            }}
          />
        </Field>
        <div>
          <Button type="submit" variant="primary" size="lg" loading={busy} loadingLabel="Changing PIN…" className="w-full sm:w-auto">
            Change PIN
          </Button>
        </div>
      </form>
    </section>
  );
}

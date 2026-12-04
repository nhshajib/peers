import { forwardRef, useEffect, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { Icon } from "@/components/ui/Icon";
import { Input } from "@/components/ui/Input";
import { SkipLink } from "@/components/ui/SkipLink";

/**
 * Frame for the instructor's signed-out pages (sign in, set a password, account deleted).
 * Phone: one column under a slim bar. From 1024 px: the deep-ink band on the left says
 * what the instructor side is for, the form sits in a 440 px column on the right.
 */
export function AuthShell({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | PeerFeedback`;
    return () => {
      document.title = "PeerFeedback";
    };
  }, [title]);

  return (
    <div className="min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <SkipLink />
      <BrandPanel />
      <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col lg:max-w-[440px] lg:justify-center lg:py-10">
        <header className="box-content flex h-14 items-center gap-2 border-b border-border px-5 pt-[env(safe-area-inset-top)] lg:hidden">
          <TLink to="/" aria-label="PeerFeedback home" className="inline-flex min-h-11 items-center no-underline">
            <Wordmark />
          </TLink>
          <span className="ml-auto truncate text-small text-muted-foreground">Instructors</span>
        </header>
        <main id="main" tabIndex={-1} className="flex-1 overflow-x-clip px-5 pb-4 pt-7 focus:outline-none lg:flex-none lg:px-0 lg:pt-0">
          {children}
        </main>
        <footer className="mx-5 mt-10 flex flex-wrap items-center gap-x-5 border-t border-border pb-6 pt-3 text-small lg:mx-0">
          <TLink to="/" className="mr-auto inline-flex min-h-11 items-center underline-offset-[3px]">
            Student home
          </TLink>
          <TLink to="/privacy" className="inline-flex min-h-11 items-center underline-offset-[3px]">
            Privacy
          </TLink>
          <TLink to="/terms" className="inline-flex min-h-11 items-center underline-offset-[3px]">
            Terms
          </TLink>
        </footer>
      </div>
    </div>
  );
}

function BrandPanel() {
  return (
    <aside
      data-theme="dark"
      aria-label="About the instructor side"
      className="sticky top-0 hidden h-dvh flex-col bg-band px-12 py-10 text-foreground lg:flex xl:px-16"
    >
      <TLink to="/" aria-label="PeerFeedback home" className="inline-flex min-h-11 w-fit items-center no-underline">
        <Wordmark />
      </TLink>
      <div className="my-auto max-w-[440px]">
        <p className="text-small font-medium text-ink-2">For instructors</p>
        <p className="mt-3 font-display text-display-s">Run class day from one page</p>
        <ul className="mt-6 flex flex-col gap-3 text-ink-2">
          {[
            "Show today's submit code and running order",
            "Release feedback once you have read it",
            "Keep the roster, PIN resets and bookings in order",
          ].map((t) => (
            <li key={t} className="flex items-start gap-3">
              <Icon name="check" size={20} className="mt-0.5 text-success" />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-small text-muted-foreground">Students sign in with their PIN on the home page.</p>
    </aside>
  );
}

/** Password field with a Show toggle (aria-pressed) inside the input's right edge. Use inside a Field. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  function PasswordInput(props, ref) {
    const [shown, setShown] = useState(false);
    return (
      <div className="relative">
        <Input
          ref={ref}
          {...props}
          type={shown ? "text" : "password"}
          className="pr-[84px]"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <button
          type="button"
          aria-pressed={shown}
          aria-label="Show password"
          onClick={() => setShown((v) => !v)}
          className="absolute right-0 top-0 inline-flex h-11 min-w-[76px] items-center justify-center gap-1.5 rounded px-2.5 text-small font-medium text-ink-2 transition-[color] duration-1 ease-out hover:text-foreground"
        >
          <Icon name={shown ? "eye-off" : "eye"} size={18} />
          <span aria-hidden="true">{shown ? "Hide" : "Show"}</span>
        </button>
      </div>
    );
  },
);

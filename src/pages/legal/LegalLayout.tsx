import { useEffect, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Wordmark } from "@/components/brand/Logo";
import { SkipLink } from "@/components/ui/SkipLink";

export type LegalSection = { id: string; title: string; body: ReactNode };

export const LAST_UPDATED = "4 December 2026";

const wrap = "mx-auto w-full max-w-[1200px] px-5 sm:px-8 lg:px-10";

/**
 * Long-form reading page for the privacy notice and the terms: a contents list (sticky
 * beside the text from 1024 px, at the top on a phone), a 66-character measure, and
 * section heads that keep clear of the top edge when jumped to.
 */
export function LegalLayout({
  title,
  lead,
  sections,
  other,
}: {
  title: string;
  lead: ReactNode;
  sections: LegalSection[];
  other: { to: string; label: string };
}) {
  useEffect(() => {
    document.title = `${title} | PeerFeedback`;
    return () => {
      document.title = "PeerFeedback";
    };
  }, [title]);

  return (
    <div className="min-h-dvh pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <SkipLink />
      <header className="border-b border-border">
        <div className={cn(wrap, "flex h-16 items-center gap-4 pt-[env(safe-area-inset-top)]")}>
          <TLink to="/" aria-label="PeerFeedback home" className="-ml-1 mr-auto inline-flex min-h-11 items-center rounded px-1 no-underline">
            <Wordmark />
          </TLink>
          <TLink to={other.to} className="inline-flex min-h-11 items-center text-small font-medium underline-offset-[3px]">
            {other.label}
          </TLink>
        </div>
      </header>

      <div className={cn(wrap, "pb-20 pt-8 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16 lg:pt-14")}>
        <div className="lg:col-start-2">
          <h1 className="text-[32px] leading-[38px] tracking-[-0.015em] lg:text-display-m">{title}</h1>
          <p className="tnum mt-3 text-small text-ink-2">Last updated {LAST_UPDATED}</p>
          <div className="mt-5 max-w-[66ch] text-lead text-ink-2">{lead}</div>
        </div>

        <nav
          aria-labelledby="toc-h"
          className="mt-8 border-y border-border py-4 lg:sticky lg:top-8 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mt-1 lg:self-start lg:border-y-0 lg:border-l lg:py-0 lg:pl-5"
        >
          <h2 id="toc-h" className="text-label font-medium text-ink-2">
            On this page
          </h2>
          <ol className="mt-2 flex flex-col">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="flex min-h-11 items-center gap-2.5 text-small text-ink-2 no-underline transition-[color] duration-1 ease-out hover:text-foreground lg:min-h-9"
                >
                  <span className="tnum w-4 flex-none text-right text-muted-foreground">{i + 1}</span>
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <main id="main" tabIndex={-1} className="focus:outline-none lg:col-start-2">
          <div className="max-w-[66ch]">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-6 border-t border-border pt-6 mt-10">
                <h2 id={`${s.id}-h`} className="font-display text-[22px] leading-[28px]">
                  <span className="tnum mr-2 text-muted-foreground">{i + 1}.</span>
                  {s.title}
                </h2>
                <div className="legal-prose mt-3 flex flex-col gap-3.5 text-[17px] leading-[28px] [&_li]:pl-1 [&_strong]:font-semibold [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5 marker:text-muted-foreground">
                  {s.body}
                </div>
              </section>
            ))}
          </div>
        </main>

        <footer className="mt-16 border-t border-border pt-4 text-small text-ink-2 lg:col-start-2">
          <div className="flex max-w-[66ch] flex-wrap items-center gap-x-6">
            <TLink to="/" className="mr-auto inline-flex min-h-11 items-center underline-offset-[3px]">
              Student home
            </TLink>
            <TLink to="/privacy" className="inline-flex min-h-11 items-center underline-offset-[3px]">
              Privacy
            </TLink>
            <TLink to="/terms" className="inline-flex min-h-11 items-center underline-offset-[3px]">
              Terms
            </TLink>
            <TLink to="/instructor" className="inline-flex min-h-11 items-center underline-offset-[3px]">
              Instructor sign in
            </TLink>
          </div>
        </footer>
      </div>
    </div>
  );
}

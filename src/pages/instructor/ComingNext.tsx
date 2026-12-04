import { useEffect, type ReactNode } from "react";
import { useCurrentSection } from "@/lib/queries/instructor";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { buttonVariants } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

type Props = {
  title: string;
  /** One line on what the page is for, under the H1. `{section}` is replaced by the section name. */
  lead: string;
  /** What the page will let the instructor do. */
  will: string[];
  /** Where the work can be done meanwhile, if anywhere. */
  meanwhile?: ReactNode;
};

/**
 * A page whose tools are not built yet: says what it will do and where to go now,
 * so no route in the instructor shell is ever blank.
 */
export function ComingNext({ title, lead, will, meanwhile }: Props) {
  const { section } = useCurrentSection();
  useEffect(() => {
    document.title = `${title} | PeerFeedback`;
    return () => {
      document.title = "PeerFeedback";
    };
  }, [title]);

  return (
    <div className="pf-stagger max-w-[680px]">
      <h1 style={{ ["--i" as string]: 0 }} className="pf-lcp text-h1 lg:text-title">
        {title}
      </h1>
      <p style={{ ["--i" as string]: 1 }} className="mt-1 text-ink-2">
        {lead.replace("{section}", section?.name ?? "your section")}
      </p>

      <section style={{ ["--i" as string]: 2 }} aria-labelledby="next-h" className="mt-8 rounded-lg border border-border bg-card px-5 py-5 lg:px-6">
        <p className="text-small font-medium text-ink-2">Coming next</p>
        <h2 id="next-h" className="mt-1 font-display text-h2">
          This page is being built
        </h2>
        <p className="mt-2 text-small text-ink-2">When it is ready, you will be able to:</p>
        <ul role="list" className="mt-3 flex flex-col gap-2.5 border-t border-border pt-3">
          {will.map((t) => (
            <li key={t} className="flex items-start gap-2.5 text-small">
              <Icon name="check" size={18} className="mt-px text-ink-2" />
              <span className="min-w-0">{t}</span>
            </li>
          ))}
        </ul>
        {meanwhile ? <p className="mt-4 border-t border-border pt-3 text-small text-ink-2">{meanwhile}</p> : null}
      </section>

      <div style={{ ["--i" as string]: 3 }} className="mt-6">
        <TLink to="/instructor/dashboard" back className={cn(buttonVariants({ variant: "secondary", size: "md" }))}>
          <Icon name="chevron-left" size={18} />
          Back to class day
        </TLink>
      </div>
    </div>
  );
}

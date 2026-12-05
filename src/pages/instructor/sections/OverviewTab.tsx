import type { ReactNode } from "react";
import type { Section } from "@/lib/api/instructor";
import { useBookingConfig } from "@/lib/queries/instructor/sections";
import { formatWhen } from "@/lib/format";
import { serverNow } from "@/lib/serverClock";
import { TLink } from "@/components/nav/TLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusLabel } from "@/components/ui/StatusLabel";
import { Table, TableFrame, TableScroll, TBody, Td, Th, THead, Tr } from "@/components/ui/Table";
import { windowState } from "./bookingModel";

const link = "inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px] lg:min-h-0";

/** The section at a glance: who can get in, and where booking stands for each speech. */
export default function OverviewTab({ section }: { section: Section }) {
  const cfg = useBookingConfig(section.id);
  const now = serverNow();
  const configs = cfg.data?.configs ?? [];
  const tabLink = (tab: string, extra = "") => `/instructor/sections/${section.id}?tab=${tab}${extra}`;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-10">
      <section aria-labelledby="access-h" className="min-w-0">
        <h2 id="access-h" className="font-display text-h2">
          Access
        </h2>
        <dl className="mt-3 border-t border-rule-strong">
          <Fact label="Roster">
            <span className="tnum">
              {section.student_count ?? 0} students, {section.claimed_count ?? 0} signed in
            </span>
            <TLink to="/instructor/students" className={`${link} ml-3`}>
              Open roster
            </TLink>
          </Fact>
          <Fact label="Student sign-in">
            {section.sign_in_enabled === false ? <StatusLabel tone="warning">Off</StatusLabel> : <StatusLabel tone="success">Open</StatusLabel>}
          </Fact>
          <Fact label="Claim code">{section.require_claim_code ? "Needed at first sign-in" : "Not needed"}</Fact>
          <Fact label="Booking and running order">
            {section.schedule_enabled === false ? <StatusLabel tone="muted">Hidden from students</StatusLabel> : "Shown to students"}
          </Fact>
        </dl>
        <TLink to={tabLink("settings")} className={`${link} mt-2`}>
          Change access
        </TLink>
      </section>

      <section aria-labelledby="booking-h" className="min-w-0">
        <h2 id="booking-h" className="font-display text-h2">
          Booking by speech
        </h2>
        {cfg.isPending ? (
          <div aria-busy="true" className="mt-3">
            <span role="status" className="sr-only">
              Loading booking
            </span>
            <Skeleton className="h-36 w-full" />
          </div>
        ) : cfg.isError ? (
          <ErrorState className="mt-3" onRetry={() => cfg.refetch()}>
            Couldn’t load booking for this section. Check your connection and try again.
          </ErrorState>
        ) : configs.length === 0 ? (
          <div className="mt-3 border-t border-foreground py-4">
            <p className="text-small text-ink-2">No speech is open for booking yet. Set up booking to give students slots to choose from.</p>
            <TLink to={tabLink("booking")} className={`${link} mt-2`}>
              Set up booking
            </TLink>
          </div>
        ) : (
          <TableFrame className="mt-3">
            <TableScroll>
              <Table caption="Booking by speech" className="min-w-[480px]">
                <THead>
                  <tr>
                    <Th>Speech</Th>
                    <Th>Window</Th>
                    <Th numeric>Booked</Th>
                  </tr>
                </THead>
                <TBody>
                  {configs.map((c) => {
                    const w = windowState(c, now);
                    return (
                      <Tr key={c.id}>
                        <Td>
                          <TLink to={tabLink("booking", `&type=${c.speech_type_id}`)} className="font-semibold underline-offset-[3px] hover:underline">
                            {c.speech_type}
                          </TLink>
                        </Td>
                        <Td>
                          {w === "off" ? (
                            <StatusLabel tone="muted">Off</StatusLabel>
                          ) : w === "upcoming" ? (
                            <span>Opens {formatWhen(c.opens_at!, now)}</span>
                          ) : w === "closed" ? (
                            <span className="text-ink-2">Closed {formatWhen(c.closes_at!, now)}</span>
                          ) : c.closes_at ? (
                            <StatusLabel tone="primary">Open until {formatWhen(c.closes_at, now)}</StatusLabel>
                          ) : (
                            <span>Open, no closing time</span>
                          )}
                        </Td>
                        <Td numeric>
                          {c.booked_count}
                          <span className="text-ink-2"> of {c.slot_count}</span>
                        </Td>
                      </Tr>
                    );
                  })}
                </TBody>
              </Table>
            </TableScroll>
          </TableFrame>
        )}
      </section>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border py-3 sm:flex-row sm:items-center sm:gap-4">
      <dt className="text-small text-ink-2 sm:w-44 sm:flex-none">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center text-small">{children}</dd>
    </div>
  );
}

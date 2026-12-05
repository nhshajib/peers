import { lazy, Suspense, useEffect, useRef } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { setSelectedSection, useCurrentSection } from "@/lib/queries/instructor";
import { TLink } from "@/components/nav/TLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { FilterTabs } from "@/components/ui/Tabs";

const OverviewTab = lazy(() => import("./sections/OverviewTab"));
const BookingTab = lazy(() => import("./sections/BookingTab"));
const SpeechTypesTab = lazy(() => import("./sections/SpeechTypesTab"));
const SettingsTab = lazy(() => import("./sections/SettingsTab"));

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "booking", label: "Booking" },
  { key: "types", label: "Speech types" },
  { key: "settings", label: "Settings" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

/**
 * One section: overview, booking administration, speech types and settings, as tabs kept in the
 * URL (?tab=). The page follows the sidebar's section switcher: switching there opens the
 * same tab for the newly chosen section.
 */
export default function SectionDetailPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { section: current, sections, init } = useCurrentSection();
  const section = sections.find((s) => s.id === id) ?? null;
  const raw = params.get("tab");
  const tab: TabKey = TABS.some((t) => t.key === raw) ? (raw as TabKey) : "overview";

  // opening a section's page selects it in the sidebar
  useEffect(() => {
    if (section) setSelectedSection(section.id);
  }, [section]);

  // a switch in the sidebar moves this page to the chosen section
  const prev = useRef(current?.id);
  useEffect(() => {
    const was = prev.current;
    prev.current = current?.id;
    if (was && current && current.id !== was && current.id !== id) navigate(`/instructor/sections/${current.id}?tab=${tab}`, { replace: true });
  }, [current, id, tab, navigate]);

  useEffect(() => {
    const label = TABS.find((t) => t.key === tab)?.label ?? "";
    document.title = section ? `${label}, ${section.name} | PeerFeedback` : "Section | PeerFeedback";
    return () => {
      document.title = "PeerFeedback";
    };
  }, [section, tab]);

  if (init.isPending) {
    return (
      <div aria-busy="true" className="max-w-[1200px]">
        <span role="status" className="sr-only">
          Loading section
        </span>
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-2 h-9 w-64" />
        <Skeleton className="mt-6 h-9 w-full max-w-[420px]" />
        <Skeleton className="mt-8 h-64 w-full" />
      </div>
    );
  }

  if (!section) {
    return (
      <div className="max-w-[680px]">
        <h1 className="text-h1 lg:text-title">Section not found</h1>
        <EmptyState
          className="mt-6"
          action={
            <TLink to="/instructor/sections" className="inline-flex min-h-11 items-center text-small font-medium underline underline-offset-[3px]">
              See all sections
            </TLink>
          }
        >
          This section does not exist or is not one of yours. It may have been deleted.
        </EmptyState>
      </div>
    );
  }

  const term = init.data?.semesters.find((s) => s.id === section.semester_id);

  return (
    <div className="max-w-[1200px]">
      <TLink to="/instructor/sections" back className="-ml-0.5 inline-flex min-h-11 items-center gap-1 text-small font-medium text-ink-2 no-underline hover:text-foreground lg:min-h-0">
        <Icon name="chevron-left" size={18} />
        Sections
      </TLink>
      <PageHeader
        className="mt-1"
        title={section.name}
        lede={`${term ? `${term.name}. ` : ""}${section.student_count ?? 0} students, ${section.claimed_count ?? 0} signed in.`}
      />
      <FilterTabs
        label={`${section.name} pages`}
        className="mt-5 border-b border-border pb-2"
        current={tab}
        items={TABS.map((t) => ({ key: t.key, label: t.label, to: `/instructor/sections/${section.id}?tab=${t.key}` }))}
      />
      <div className="mt-6">
        <Suspense fallback={<TabFallback />}>
          {tab === "overview" ? <OverviewTab key={section.id} section={section} /> : null}
          {tab === "booking" ? <BookingTab key={section.id} section={section} /> : null}
          {tab === "types" ? <SpeechTypesTab /> : null}
          {tab === "settings" ? <SettingsTab key={section.id} section={section} /> : null}
        </Suspense>
      </div>
    </div>
  );
}

function TabFallback() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        Loading
      </span>
      <Skeleton className="h-6 w-48" />
      <Skeleton className="mt-4 h-40 w-full" />
    </div>
  );
}

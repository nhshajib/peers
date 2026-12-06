import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { setSelectedSection, useCurrentSection } from "@/lib/queries/instructor";
import { useRoster } from "@/lib/queries/instructor/students";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/Dialog";
import { Icon, type IconName } from "@/components/ui/Icon";
import { adminNav, mainNav, settingsNav } from "./sidebar";

type Item = { id: string; group: "Go to" | "Sections" | "Students"; label: string; hint?: string; icon: IconName; run: () => void };

/** Normalised "starts a word" match, so "ok" finds "Maya Okafor". */
export function matches(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const t = text.toLowerCase();
  return t.startsWith(q) || t.includes(` ${q}`) || (q.length > 2 && t.includes(q));
}

/**
 * Jump anywhere from the keyboard (the old site's command palette): pages, a section, or a
 * student in the selected section (opens their record). Ctrl K or ⌘K opens it.
 */
export function CommandPalette({ open, onOpenChange, superAdmin }: { open: boolean; onOpenChange: (o: boolean) => void; superAdmin: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent className="sm:max-w-[560px]" aria-describedby={undefined}>
          <Palette close={() => onOpenChange(false)} superAdmin={superAdmin} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function Palette({ close, superAdmin }: { close: () => void; superAdmin: boolean }) {
  const navigate = useNavigate();
  const { section, sections } = useCurrentSection();
  const roster = useRoster(section?.id);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => {
      close();
      navigate(to);
    };
    const pages: Item[] = [...mainNav(), ...settingsNav, ...(superAdmin ? adminNav : [])].map((n) => ({
      id: `p:${n.to}`,
      group: "Go to",
      label: n.label,
      icon: n.icon,
      run: go(n.to),
    }));
    const secs: Item[] = sections.map((s) => ({
      id: `s:${s.id}`,
      group: "Sections",
      label: s.name,
      hint: s.id === section?.id ? "Selected" : "Switch to this section",
      icon: "list",
      run: () => {
        setSelectedSection(s.id);
        close();
      },
    }));
    const studs: Item[] = (roster.data?.students ?? []).map((s) => ({
      id: `st:${s.id}`,
      group: "Students",
      label: s.display_name,
      hint: s.is_active ? section?.name : "Inactive",
      icon: "users",
      run: go(`/instructor/students?student=${encodeURIComponent(s.id)}`),
    }));
    return [...pages, ...secs, ...studs];
  }, [sections, section, roster.data, superAdmin, close, navigate]);

  const shown = useMemo(() => {
    const hits = items.filter((i) => matches(i.label, q));
    // With no query, keep the list short: pages and sections only.
    return (q.trim() ? hits : hits.filter((i) => i.group !== "Students")).slice(0, 30);
  }, [items, q]);
  const cur = Math.min(at, Math.max(0, shown.length - 1));

  useEffect(() => {
    document.getElementById(`cmd-${cur}`)?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAt((cur + 1) % Math.max(1, shown.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAt((cur - 1 + shown.length) % Math.max(1, shown.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      shown[cur]?.run();
    }
  };

  let lastGroup = "";
  return (
    <div>
      <DialogTitle className="sr-only">Search pages, sections and students</DialogTitle>
      <div className="relative">
        <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="cmd-list"
          aria-activedescendant={shown.length ? `cmd-${cur}` : undefined}
          aria-label="Search pages, sections and students"
          placeholder="Search pages, sections, students"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKey}
          className="h-11 w-full rounded-md border border-input bg-background pl-10 pr-3 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <ul id="cmd-list" role="listbox" aria-label="Results" className="mt-3 max-h-[50dvh] overflow-y-auto">
        {shown.length === 0 ? (
          <li className="px-3 py-6 text-small text-ink-2">
            {roster.isPending && q.trim() ? "Loading students…" : `Nothing matches “${q}”.`}
          </li>
        ) : (
          shown.map((item, i) => {
            const head = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            return (
              <li key={item.id} role="presentation">
                {head ? <p className="px-3 pb-1 pt-3 text-small font-semibold text-ink-2">{head}</p> : null}
                <div
                  id={`cmd-${i}`}
                  role="option"
                  aria-selected={i === cur}
                  onMouseMove={() => setAt(i)}
                  onClick={item.run}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-2",
                    i === cur ? "bg-accent text-foreground" : "text-foreground",
                  )}
                >
                  <Icon name={item.icon} size={18} className="flex-none text-ink-2" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint ? <span className="flex-none truncate text-small text-ink-2">{item.hint}</span> : null}
                </div>
              </li>
            );
          })
        )}
      </ul>
      <p className="mt-3 hidden text-small text-ink-2 sm:block">Arrow keys to move, Enter to open, Esc to close.</p>
    </div>
  );
}

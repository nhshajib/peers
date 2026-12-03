import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes,
} from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { TLink } from "@/components/nav/TLink";
import { Icon } from "./Icon";

/**
 * Table primitives (DESIGN-SYSTEM.md "Table"). Every table sits in the same frame:
 * card fill, 1 px border, 8 px radius, footer inside the frame above a hairline.
 * Below 1024 px the table scrolls inside its frame, never the page.
 */
export function TableFrame({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-card", className)} {...rest}>
      {children}
    </div>
  );
}

/** Scroll container; give the table a `min-w-[…]` so columns never squash. */
export function TableScroll({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("relative overflow-x-auto overscroll-x-contain", className)}>{children}</div>;
}

export const Table = forwardRef<HTMLTableElement, HTMLAttributes<HTMLTableElement> & { caption?: ReactNode }>(
  function Table({ className, caption, children, ...rest }, ref) {
    return (
      <table ref={ref} className={cn("w-full border-collapse text-small", className)} {...rest}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        {children}
      </table>
    );
  },
);

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...props} />;
}

export function TBody({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&>tr:last-child>td]:border-b-0", className)} {...rest} />;
}

export function Tr({
  className,
  inactive,
  selected,
  ...rest
}: HTMLAttributes<HTMLTableRowElement> & { inactive?: boolean; selected?: boolean }) {
  return (
    <tr
      aria-selected={selected}
      className={cn(
        "transition-[background-color] duration-1 ease-out [tbody>&]:hover:bg-paper-2/60",
        inactive && "text-muted-foreground",
        className,
      )}
      {...rest}
    />
  );
}

type Align = { numeric?: boolean; align?: "left" | "right" };

export function Th({ className, numeric, align, scope = "col", ...rest }: ThHTMLAttributes<HTMLTableCellElement> & Align) {
  return (
    <th
      scope={scope}
      className={cn(
        "whitespace-nowrap border-b border-rule-strong bg-card px-3 py-2.5 text-left text-label font-medium text-ink-2",
        (numeric || align === "right") && "text-right",
        className,
      )}
      {...rest}
    />
  );
}

export function Td({ className, numeric, align, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & Align) {
  return (
    <td
      className={cn(
        "border-b border-border p-3 align-middle",
        numeric && "tnum text-right",
        align === "right" && "text-right",
        className,
      )}
      {...rest}
    />
  );
}

/** The 44 px checkbox column. */
export const checkboxCellClass = "w-11 pr-0";

type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  indeterminate?: boolean;
  "aria-label": string;
};

/** Native checkbox, ink accent, 18 px. `indeterminate` for "some selected". */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { indeterminate = false, className, ...rest },
  forwarded,
) {
  const inner = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (inner.current) inner.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={(el) => {
        inner.current = el;
        if (typeof forwarded === "function") forwarded(el);
        else if (forwarded) forwarded.current = el;
      }}
      type="checkbox"
      className={cn("m-0 h-[18px] w-[18px] cursor-pointer align-middle accent-foreground", className)}
      {...rest}
    />
  );
});

/** Selection state for a page of rows. Derived values, no syncing effects. */
export function useRowSelection(ids: ReadonlyArray<string>) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  // Only ids still on the page count (rows can leave after a filter or page change).
  const selected = ids.filter((id) => picked.has(id));
  const all = ids.length > 0 && selected.length === ids.length;
  const some = selected.length > 0 && !all;
  return {
    selected,
    isSelected: (id: string) => picked.has(id),
    toggle: (id: string) =>
      setPicked((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    toggleAll: () => setPicked(all ? new Set() : new Set(ids)),
    clear: () => setPicked(new Set()),
    all,
    some,
  };
}

/** Appears above the header when any row is selected: "2 selected", then the actions. */
export function BulkBar({ count, noun, children }: { count: number; noun?: string; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center gap-2 border-b border-border bg-paper-2 px-3 py-2 text-small"
    >
      <b className="tnum mr-2 font-semibold">
        {count} {noun ? `${noun} ` : ""}selected
      </b>
      {children}
    </div>
  );
}

/** Footer inside the frame, above a hairline (pagination or a release bar). */
export function TableFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-4 border-t border-border py-3 pl-4 pr-3 text-small text-ink-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Reads `?page=` (1-based, clamped). */
export function usePageParam(pageCount: number) {
  const [params] = useSearchParams();
  const raw = Number.parseInt(params.get("page") ?? "1", 10);
  return Math.min(Math.max(Number.isFinite(raw) ? raw : 1, 1), Math.max(pageCount, 1));
}

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  /** Plural noun for the summary: "students". */
  noun: string;
};

/** 1 … 4 5 6 … 12: first, last and the current page's neighbours. */
export function pageWindow(page: number, pages: number): Array<number | null> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | null> = [1];
  const start = Math.max(2, Math.min(page - 1, pages - 4));
  const end = Math.min(pages - 1, Math.max(page + 1, 5));
  if (start > 2) out.push(null);
  for (let p = start; p <= end; p++) out.push(p);
  if (end < pages - 1) out.push(null);
  out.push(pages);
  return out;
}

/** "Showing 1 to 10 of 25 students", previous, page numbers, next. The page lives in the URL. */
export function Pagination({ page, pageSize, total, noun }: PaginationProps) {
  const { pathname, search } = useLocation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const href = (p: number) => {
    const q = new URLSearchParams(search);
    if (p === 1) q.delete("page");
    else q.set("page", String(p));
    const s = q.toString();
    return `${pathname}${s ? `?${s}` : ""}`;
  };
  const cell =
    "grid h-9 min-w-9 place-items-center rounded px-2 font-medium text-foreground no-underline transition-[background-color] duration-1 ease-out hover:bg-accent";
  const disabledCell = "grid h-9 min-w-9 place-items-center rounded px-2 text-muted-foreground";

  return (
    <TableFooter>
      <span className="tnum">
        Showing {from} to {to} of {total} {noun}
      </span>
      <nav aria-label="Pages" className="flex items-center gap-1">
        {page > 1 ? (
          <TLink to={href(page - 1)} aria-label="Previous page" className={cell} back>
            <Icon name="chevron-left" size={16} />
          </TLink>
        ) : (
          <span aria-hidden="true" className={disabledCell}>
            <Icon name="chevron-left" size={16} />
          </span>
        )}
        {pageWindow(page, pages).map((p, i) =>
          p === null ? (
            <span key={`gap${i}`} aria-hidden="true" className={disabledCell}>
              …
            </span>
          ) : (
          <TLink
            key={p}
            to={href(p)}
            aria-current={p === page ? "page" : undefined}
            aria-label={`Page ${p}`}
            className={cn(cell, "tnum", p === page && "font-semibold shadow-[inset_0_0_0_1px_hsl(var(--foreground))]")}
          >
            {p}
          </TLink>
          ),
        )}
        {page < pages ? (
          <TLink to={href(page + 1)} aria-label="Next page" className={cell}>
            <Icon name="chevron-right" size={16} />
          </TLink>
        ) : (
          <span aria-hidden="true" className={disabledCell}>
            <Icon name="chevron-right" size={16} />
          </span>
        )}
      </nav>
    </TableFooter>
  );
}

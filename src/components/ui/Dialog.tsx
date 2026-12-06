import { forwardRef, useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import * as D from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { IconButton } from "./IconButton";

/**
 * Dialog (DESIGN-SYSTEM.md "Dialog"). Radix handles the focus trap, Escape, outside
 * click, scroll lock and returning focus to the trigger. Focus moves to the title on open.
 * Desktop: centered, 480 px max, fades and scales from 0.98 (200 ms).
 * Phone (below 640 px): bottom sheet rising 280 ms. Exits run at 0.7x.
 */
export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

type ContentProps = Omit<ComponentPropsWithoutRef<typeof D.Content>, "title"> & {
  /** Portal target (the dev gallery uses it to keep a themed subtree). */
  container?: HTMLElement | null;
  /** Show a close button in the corner. Off by default: dialogs end with Cancel. */
  showClose?: boolean;
};

// Radix Portal hands a ref to its children, so the scrim forwards it.
const Scrim = forwardRef<HTMLDivElement, { className?: string }>(function Scrim({ className }, ref) {
  return <D.Overlay ref={ref} className={cn("pf-scrim fixed inset-0 z-50 bg-foreground/40", className)} />;
});

function focusTitle(root: HTMLElement | null, e: Event) {
  const title = root?.querySelector<HTMLElement>("[data-dialog-title]");
  if (title) {
    e.preventDefault();
    title.focus();
  }
}

export const DialogContent = forwardRef<HTMLDivElement, ContentProps>(function DialogContent(
  { className, children, container, showClose = false, onOpenAutoFocus, ...rest },
  ref,
) {
  const inner = useRef<HTMLDivElement | null>(null);
  return (
    <D.Portal container={container}>
      <Scrim className="pf-dialog-scrim" />
      <D.Content
        ref={(el) => {
          inner.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e);
          if (!e.defaultPrevented) focusTitle(inner.current, e);
        }}
        className={cn(
          "pf-sheet pf-dialog fixed z-50 bg-popover text-popover-foreground shadow-overlay outline-none dark:ring-1 dark:ring-inset dark:ring-border",
          "inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-xl px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-6",
          // Centered with inset + auto margins, not translate, so the scale animation owns `transform`.
          "sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[85dvh] sm:w-[calc(100%-48px)] sm:max-w-[480px] sm:rounded-xl sm:p-6",
          className,
        )}
        {...rest}
      >
        {children}
        {showClose ? (
          <D.Close asChild>
            <IconButton icon="close" aria-label="Close" className="absolute right-2 top-2" />
          </D.Close>
        ) : null}
      </D.Content>
    </D.Portal>
  );
});

/**
 * Bottom sheet on every width (phone menus, the instructor nav below 1024 px).
 * Rises 280 ms, scrim fades.
 */
export const SheetContent = forwardRef<HTMLDivElement, ContentProps>(function SheetContent(
  { className, children, container, showClose = true, onOpenAutoFocus, ...rest },
  ref,
) {
  const inner = useRef<HTMLDivElement | null>(null);
  return (
    <D.Portal container={container}>
      <Scrim />
      <D.Content
        ref={(el) => {
          inner.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e);
          if (!e.defaultPrevented) focusTitle(inner.current, e);
        }}
        className={cn(
          "pf-sheet fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto overscroll-contain",
          "rounded-t-xl bg-popover px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-5 text-popover-foreground shadow-overlay outline-none dark:ring-1 dark:ring-inset dark:ring-border",
          className,
        )}
        {...rest}
      >
        {children}
        {showClose ? (
          <D.Close asChild>
            <IconButton icon="close" aria-label="Close" className="absolute right-2 top-2" />
          </D.Close>
        ) : null}
      </D.Content>
    </D.Portal>
  );
});

/**
 * Side sheet for a row's details (instructor tables). Phone: a bottom sheet like any other.
 * From 640 px: full height on the right, 440 px wide, slides in 280 ms.
 */
export const SideSheetContent = forwardRef<HTMLDivElement, ContentProps>(function SideSheetContent(
  { className, children, container, showClose = true, onOpenAutoFocus, ...rest },
  ref,
) {
  const inner = useRef<HTMLDivElement | null>(null);
  return (
    <D.Portal container={container}>
      <Scrim />
      <D.Content
        ref={(el) => {
          inner.current = el;
          if (typeof ref === "function") ref(el);
          else if (ref) ref.current = el;
        }}
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e);
          if (!e.defaultPrevented) focusTitle(inner.current, e);
        }}
        className={cn(
          "pf-sheet pf-side fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] w-full overflow-y-auto overscroll-contain",
          "rounded-t-xl bg-popover px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-5 text-popover-foreground shadow-overlay outline-none",
          "sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:rounded-l-xl sm:px-6 sm:pb-6 sm:pt-6",
          className,
        )}
        {...rest}
      >
        {children}
        {showClose ? (
          <D.Close asChild>
            <IconButton icon="close" aria-label="Close" className="absolute right-2 top-2" />
          </D.Close>
        ) : null}
      </D.Content>
    </D.Portal>
  );
});

export const Sheet = D.Root;
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;

/** Receives focus on open (tabIndex -1), so screen readers start with the action. */
export function DialogTitle({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <D.Title data-dialog-title="" tabIndex={-1} className={cn("pr-8 text-h2 outline-none", className)}>
      {children}
    </D.Title>
  );
}

export function DialogDescription({ className, children }: { className?: string; children: ReactNode }) {
  return <D.Description className={cn("mt-2 text-small text-ink-2", className)}>{children}</D.Description>;
}

/** Cancel then the action. Stacked full width on phones, right-aligned on desktop. */
export function DialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}>{children}</div>
  );
}

export const SheetTitle = DialogTitle;
export const SheetDescription = DialogDescription;

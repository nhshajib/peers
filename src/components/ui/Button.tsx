import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Button styles from DESIGN-SYSTEM.md "Buttons". Exported so router links that
 * look like buttons (TLink) share the exact same classes.
 * Motion: color changes 120 ms, press scales to 0.98 (transform only).
 */
const buttonCva = cva(
  [
    "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded border border-transparent",
    "font-semibold leading-none no-underline select-none",
    "transition-[background-color,border-color,color,transform] duration-1 ease-out",
    "active:scale-[0.98] motion-reduce:active:scale-100",
    "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground disabled:active:scale-100",
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary-fill text-primary-fill-foreground hover:bg-primary-fill/90",
        secondary: "border-input bg-card text-foreground hover:bg-accent",
        ghost: "bg-transparent text-foreground hover:bg-accent disabled:bg-transparent",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        link: "h-11 border-0 bg-transparent px-0.5 font-medium underline decoration-1 underline-offset-[3px] active:scale-100 disabled:bg-transparent",
      },
      size: {
        lg: "h-12 px-5 text-body",
        md: "h-11 px-4 text-body",
        /** Desktop only: toolbars and table rows. Never on a phone screen. */
        sm: "h-9 px-3 text-small",
      },
      block: { true: "w-full", false: "" },
    },
    compoundVariants: [{ variant: "link", className: "h-11 px-0.5" }],
    defaultVariants: { variant: "secondary", size: "md", block: false },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonCva>;

/** Merged with tailwind-merge so variant classes win over the base (`border-input` over `border-transparent`). */
export const buttonVariants = (props?: Parameters<typeof buttonCva>[0]) => cn(buttonCva(props));

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  ButtonVariantProps & {
    /** While a request runs: keeps its width, shows the loading label and blocks clicks. */
    loading?: boolean;
    /** Defaults to the label plus "…" when the label is plain text ("Submit rating…"). */
    loadingLabel?: ReactNode;
  };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, block, loading = false, loadingLabel, children, type = "button", onClick, ...rest },
  ref,
) {
  const busyText = loadingLabel ?? (typeof children === "string" ? `${children}…` : children);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    // aria-disabled (not disabled) while loading, so keyboard focus is not dropped.
    if (loading) {
      e.preventDefault();
      return;
    }
    onClick?.(e);
  };

  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, block }), loading && "cursor-progress active:scale-100", className)}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      {/* Both labels share one grid cell, so the button is as wide as the wider one and never jumps. */}
      <span className="grid items-center justify-items-center">
        <span
          className={cn("col-start-1 row-start-1 inline-flex items-center gap-2", loading && "invisible")}
          aria-hidden={loading || undefined}
        >
          {children}
        </span>
        <span
          className={cn("col-start-1 row-start-1 inline-flex items-center gap-2", !loading && "invisible")}
          aria-hidden={!loading || undefined}
        >
          {busyText}
        </span>
      </span>
    </button>
  );
});

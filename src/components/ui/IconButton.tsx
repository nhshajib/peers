import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Icon, type IconName } from "./Icon";

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  icon: IconName;
  /** Required. Name the action and its target: "More actions for Ethan Cole". */
  "aria-label": string;
  /** `sm` 36 px (desktop rows and toolbars), `md` 44 px (phone). */
  size?: "sm" | "md";
};

/** Ghost icon-only button. The icon is hidden from screen readers; the label names it. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, size = "md", className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-grid flex-none place-items-center rounded text-foreground",
        "transition-[background-color,color,transform] duration-1 ease-out hover:bg-accent active:scale-[0.98] motion-reduce:active:scale-100",
        "disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent",
        size === "sm" ? "h-9 w-9" : "h-11 w-11",
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={20} />
    </button>
  );
});

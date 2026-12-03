import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { describedBy, useField } from "./Field";

export const inputClass = cn(
  "block w-full rounded border border-input bg-card px-3 text-body text-foreground",
  "placeholder:text-muted-foreground",
  "transition-[border-color] duration-1 ease-out",
  "aria-[invalid=true]:border-destructive",
  "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground",
);

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

/** 44 px, 16 px text (no iOS zoom). Inside a Field it picks up id, hint and error. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, id, "aria-describedby": ownDescribedBy, ...rest },
  ref,
) {
  const field = useField();
  const isInvalid = invalid ?? field?.invalid ?? false;
  return (
    <input
      ref={ref}
      id={id ?? field?.id}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy(field, ownDescribedBy)}
      className={cn(inputClass, "h-11", className)}
      {...rest}
    />
  );
});

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { className, invalid, id, "aria-describedby": ownDescribedBy, ...rest },
  ref,
) {
  const field = useField();
  const isInvalid = invalid ?? field?.invalid ?? false;
  return (
    <textarea
      ref={ref}
      id={id ?? field?.id}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy(field, ownDescribedBy)}
      className={cn(inputClass, "min-h-28 resize-y py-2.5 leading-[22px]", className)}
      {...rest}
    />
  );
});

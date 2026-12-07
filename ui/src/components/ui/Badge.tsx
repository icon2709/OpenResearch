import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type BadgeVariant = "default" | "success" | "error" | "warning" | "neu" | "neu-accent";

const VARIANTS: Record<BadgeVariant, string> = {
  default: "border-transparent bg-surface text-subtext",
  success: "border-accent-green bg-accent-green-subtle text-accent-green",
  error: "border-accent-red bg-accent-red-subtle text-accent-red",
  warning: "border-accent-amber bg-accent-amber-subtle text-accent-amber",
  neu: "border-transparent bg-neu text-subtext shadow-neu-chip",
  "neu-accent": "border-transparent bg-neu text-primary shadow-neu-chip",
};

export function Badge({ variant = "default", size = "default", className, ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant; size?: "default" | "small" }) {
  return (
    <span
      className={cn("badge inline-flex items-center rounded-full border py-px font-sans", size === "small" ? "px-1.5 text-xs font-normal" : "px-2 text-sm font-medium", VARIANTS[variant], className)}
      {...props}
    />
  );
}

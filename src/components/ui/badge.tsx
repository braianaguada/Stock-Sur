import * as React from "react";
import { cn } from "@/lib/utils";

export type PillTone = "default" | "success" | "warning" | "danger" | "info" | "muted" | "category";
export type PillKind = "status" | "category" | "count" | "info";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "secondary" | "destructive" | "outline";
  tone?: PillTone;
  kind?: PillKind;
}

const variantTone: Record<NonNullable<BadgeProps["variant"]>, PillTone> = {
  default: "info",
  secondary: "muted",
  destructive: "danger",
  outline: "default",
};

/** Read-only label. Interactive filters and actions use buttons, never Badge. */
function Badge({ className, variant = "outline", tone, kind = "status", children, ...props }: BadgeProps) {
  const resolvedTone = tone ?? variantTone[variant];
  const textLength = React.Children.toArray(children).reduce<number>((n, child) => n + (typeof child === "string" || typeof child === "number" ? String(child).length : 0), 0);
  return <span data-ui-pill={kind} data-pill-tone={resolvedTone} data-pill-wrap={kind !== "status" || textLength > 24} className={cn("ui-pill", className)} {...props}>{children}</span>;
}

export { Badge };

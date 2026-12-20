import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/15 text-primary",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "text-foreground",
        success: "border-transparent bg-success/15 text-success",
        danger: "border-transparent bg-danger/15 text-danger",
        warning: "border-transparent bg-warning/15 text-warning",
        demo: "border-transparent bg-warning/15 text-warning",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/**
 * PnL badge: colour is NEVER the only signal — an arrow icon always
 * accompanies the value (accessibility requirement).
 */
export function PnlBadge({
  value,
  format,
  className,
}: {
  value: number | null | undefined;
  format?: (v: number) => string;
  className?: string;
}) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return <span className={cn("text-muted-foreground text-sm tabular", className)}>—</span>;
  }
  const tone = value > 0.0001 ? "text-up" : value < -0.0001 ? "text-down" : "text-muted-foreground";
  const Icon = value > 0.0001 ? ArrowUpRight : value < -0.0001 ? ArrowDownRight : Minus;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-sm font-semibold tabular", tone, className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {format ? format(value) : `${value.toFixed(2)}%`}
    </span>
  );
}

export { badgeVariants };

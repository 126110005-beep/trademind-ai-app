import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { ArrowUpRight, ArrowDownRight, Minus } from "lucide-react";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide transition-colors [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-primary/20 bg-primary/10 text-primary",
        secondary: "border-border/70 bg-secondary/80 text-secondary-foreground",
        outline: "border-border text-foreground",
        success: "border-success/20 bg-success/10 text-success",
        danger: "border-danger/20 bg-danger/10 text-danger",
        warning: "border-warning/25 bg-warning/10 text-warning",
        demo: "border-warning/25 bg-warning/10 text-warning",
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

import * as React from "react";
import { cn } from "@/lib/utils";

type SvgProps = React.SVGProps<SVGSVGElement>;

/** TradeMind AI mark: rising candlesticks + intelligence spark. */
export function LogoMark({ className, ...props }: SvgProps) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={cn("h-8 w-8", className)} aria-hidden {...props}>
      <defs>
        <linearGradient id="tm-logo-bg" x1="4" y1="2" x2="37" y2="39" gradientUnits="userSpaceOnUse">
          <stop stopColor="#6366F1" />
          <stop offset="0.55" stopColor="#4F46E5" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id="tm-logo-line" x1="8" y1="30" x2="33" y2="9" gradientUnits="userSpaceOnUse">
          <stop stopColor="#A5F3FC" />
          <stop offset="1" stopColor="#FFFFFF" />
        </linearGradient>
        <linearGradient id="tm-logo-shine" x1="6" y1="4" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="38" height="38" rx="11" fill="url(#tm-logo-bg)" />
      <rect x="1" y="1" width="38" height="38" rx="11" fill="url(#tm-logo-shine)" />
      <rect x="1.5" y="1.5" width="37" height="37" rx="10.5" stroke="white" strokeOpacity="0.18" />
      <path d="M11.5 18.5V27.5M11.5 21.5H15.5V26H11.5" stroke="white" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" />
      <rect x="18.5" y="15" width="4" height="10.5" rx="1.2" fill="white" fillOpacity="0.9" />
      <path d="M20.5 12.5V28.5" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8.5 29.5L15.5 23L20.5 25.5L31 12.5" stroke="url(#tm-logo-line)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M31 12.5L30.5 15.6M31 12.5L27.9 12.2" stroke="white" strokeWidth="2" strokeLinecap="round" />
      <circle cx="31" cy="12.5" r="2.2" fill="#A5F3FC" />
    </svg>
  );
}

export function Brand({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <span className="flex items-baseline gap-1 text-[17px] font-semibold tracking-[-0.02em]">
        TradeMind
        <span className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-indigo-400">
          AI
        </span>
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Custom line icons (24px grid, currentColor, 1.7 stroke)             */
/* ------------------------------------------------------------------ */

function IconBase({ className, children, ...props }: SvgProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-5 w-5", className)}
      aria-hidden
      {...props}
    >
      {children}
    </svg>
  );
}

export function StrategyIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M4 19V5M4 19H20" opacity="0.45" />
      <path d="M7 15.5L11 11L14 13.5L19 7" />
      <circle cx="11" cy="11" r="1.6" />
      <circle cx="14" cy="13.5" r="1.6" />
      <path d="M19 7V10M19 7H16" />
    </IconBase>
  );
}

export function BacktestIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <rect x="3.5" y="4" width="17" height="16" rx="3.5" opacity="0.4" />
      <path d="M8 15.5V12M12 15.5V8.5M16 15.5V10.5" />
      <path d="M7 7.5H10" opacity="0.5" />
    </IconBase>
  );
}

export function ShieldIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3L19 6V11.5C19 15.7 16.1 19.2 12 21C7.9 19.2 5 15.7 5 11.5V6L12 3Z" />
      <path d="M9 12L11.2 14.2L15.2 10" />
    </IconBase>
  );
}

export function LayersIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3.5L20 8L12 12.5L4 8L12 3.5Z" />
      <path d="M4 12L12 16.5L20 12" opacity="0.7" />
      <path d="M4 16L12 20.5L20 16" opacity="0.4" />
    </IconBase>
  );
}

export function BoltIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M13 2.5L5.5 13H11L10 21.5L18.5 10.5H13L13 2.5Z" />
    </IconBase>
  );
}

export function LockIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <rect x="4.5" y="10.5" width="15" height="10" rx="3" />
      <path d="M8 10.5V7.8C8 5.4 9.8 3.5 12 3.5C14.2 3.5 16 5.4 16 7.8V10.5" />
      <circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function CompassIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5L13.7 13.7L8.5 15.5L10.3 10.3L15.5 8.5Z" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function PulseIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M2.5 12H6.5L9 6.5L13 17.5L15.5 12H21.5" />
    </IconBase>
  );
}

export function SparkIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M12 3L13.8 8.8L19.5 10.5L13.8 12.2L12 18L10.2 12.2L4.5 10.5L10.2 8.8L12 3Z" />
      <path d="M18.5 16.5L19.2 18.3L21 19L19.2 19.7L18.5 21.5L17.8 19.7L16 19L17.8 18.3L18.5 16.5Z" opacity="0.7" />
    </IconBase>
  );
}

export function CheckCircleIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.2 12.2L10.8 14.7L15.9 9.5" />
    </IconBase>
  );
}

export function ArrowRightIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 12H19.5M14 6.5L19.5 12L14 17.5" />
    </IconBase>
  );
}

export function ArrowUpRightIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M7 17L17 7M8.5 7H17V15.5" />
    </IconBase>
  );
}

export function PlayIcon(props: SvgProps) {
  return (
    <IconBase {...props}>
      <path d="M8 5.5L18.5 12L8 18.5V5.5Z" />
    </IconBase>
  );
}

/* ------------------------------------------------------------------ */
/* Strategy glyphs — small abstract charts for each strategy           */
/* ------------------------------------------------------------------ */

export function StrategyGlyph({ id, className }: { id: string; className?: string }) {
  const gid = `tm-glyph-${id.replace(/[^a-z0-9]/gi, "")}`;
  const common = {
    viewBox: "0 0 180 72",
    fill: "none",
    className: cn("h-[72px] w-full", className),
    "aria-hidden": true as const,
    preserveAspectRatio: "none" as const,
  };
  const grad = (
    <defs>
      <linearGradient id={gid} x1="0" y1="0" x2="180" y2="0" gradientUnits="userSpaceOnUse">
        <stop stopColor="#818CF8" />
        <stop offset="0.55" stopColor="#38BDF8" />
        <stop offset="1" stopColor="#2DD4BF" />
      </linearGradient>
      <linearGradient id={`${gid}-fill`} x1="0" y1="0" x2="0" y2="72" gradientUnits="userSpaceOnUse">
        <stop stopColor="#6366F1" stopOpacity="0.35" />
        <stop offset="1" stopColor="#6366F1" stopOpacity="0" />
      </linearGradient>
    </defs>
  );

  if (id === "sma_crossover") {
    return (
      <svg {...common}>
        {grad}
        <path d="M4 54C22 52 28 36 44 40C60 44 66 22 84 28C100 33 108 18 124 20C142 22 152 10 176 8V72H4V54Z" fill={`url(#${gid}-fill)`} />
        <path d="M4 50C24 46 34 30 52 32C72 34 80 14 100 18C120 22 130 8 150 10C160 11 168 6 176 4" stroke="#2DD4BF" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M4 34C26 36 40 50 58 46C78 42 90 30 110 34C130 38 146 24 176 26" stroke="#818CF8" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="58" cy="46" r="3.2" fill="#0B1020" stroke="#A5B4FC" strokeWidth="2" />
        <circle cx="110" cy="34" r="3.2" fill="#0B1020" stroke="#5EEAD4" strokeWidth="2" />
      </svg>
    );
  }
  if (id === "rsi_mean_reversion") {
    return (
      <svg {...common}>
        {grad}
        <path d="M4 16H176M4 56H176" stroke="#94A3B8" strokeOpacity="0.3" strokeDasharray="3 5" />
        <path d="M4 36C12 36 14 12 24 12C34 12 36 60 46 60C56 60 58 20 68 20C78 20 80 54 90 54C100 54 102 16 112 16C122 16 124 58 134 58C144 58 146 26 156 26C164 26 168 36 176 36" stroke={`url(#${gid})`} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="24" cy="12" r="4" fill="#F472B6" />
        <circle cx="46" cy="60" r="4" fill="#34D399" />
        <circle cx="112" cy="16" r="4" fill="#F472B6" />
      </svg>
    );
  }
  if (id === "donchian_breakout") {
    return (
      <svg {...common}>
        {grad}
        <path d="M4 22H70V18H118V14H176M4 54H66V50H124V46H176" stroke="#94A3B8" strokeOpacity="0.35" strokeWidth="1.6" strokeDasharray="4 4" />
        <path d="M8 52V40M18 56V44M28 50V38M38 52V42M48 48V34M58 50V36M68 46V32M78 42V28M88 36V24M98 32V18M108 28V14M118 30V16M128 26V12M138 22V8M148 20V8M158 16V6M168 18V6" stroke="#94A3B8" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
        <path d="M8 48V44H18V50H28V42H38V46H48V38H58V42H68V34H78V30H88V24H98V20H108V16H118V20H128V14H138V12H148V10H158V10H168V8" stroke={`url(#${gid})`} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="108" cy="16" r="3.6" fill="#0B1020" stroke="#5EEAD4" strokeWidth="2" />
        <path d="M108 16L116 8M116 8H110M116 8V14" stroke="#5EEAD4" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (id === "momentum_rotation") {
    return (
      <svg {...common}>
        {grad}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const h = 10 + i * 7 + (i % 2 === 0 ? 5 : 0);
          return (
            <rect
              key={i}
              x={10 + i * 24}
              y={64 - h}
              width="12"
              height={h}
              rx="3"
              fill={`url(#${gid})`}
              opacity={0.28 + i * 0.1}
            />
          );
        })}
        <path d="M8 56C32 52 44 48 64 40C86 31 98 34 118 22C138 10 154 14 174 6" stroke={`url(#${gid})`} strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="174" cy="6" r="3.2" fill="#5EEAD4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      {grad}
      <path d="M4 18C34 10 46 2 68 6C92 10 112 6 134 2C150 0 164 4 176 2M4 54C34 62 46 70 68 66C92 62 112 66 134 70C150 72 164 68 176 70" stroke="#A5B4FC" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
      <path d="M4 36C18 34 22 22 36 18C50 14 58 28 74 30C90 32 96 18 112 16C128 14 138 30 150 32C160 34 168 30 176 26C168 34 164 44 154 48C142 53 132 62 118 62C102 62 94 50 78 48C62 46 54 60 40 60C28 60 20 48 4 46V36Z" fill={`url(#${gid}-fill)`} />
      <path d="M4 40C20 44 28 32 42 32C60 32 64 44 82 42C98 40 106 26 122 26C140 26 146 38 162 30C168 27 172 24 176 24" stroke={`url(#${gid})`} strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="42" cy="52" r="3.4" fill="#0B1020" stroke="#5EEAD4" strokeWidth="2" />
      <circle cx="122" cy="20" r="3.4" fill="#0B1020" stroke="#F472B6" strokeWidth="2" />
    </svg>
  );
}

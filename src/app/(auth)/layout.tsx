import Link from "next/link";
import { Brain } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-6 flex items-center justify-center gap-2 font-bold">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Brain className="h-4 w-4" aria-hidden />
          </span>
          TradeMind&nbsp;AI
        </Link>
        {children}
        <p className="mt-6 text-center text-xs text-muted-foreground">
          Demo-first research platform. Live trading is disabled by default.
        </p>
      </div>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/states";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto max-w-xl py-12">
      <ErrorState
        title="This page couldn’t load"
        description="Try again. If the problem continues, refresh the page or return later."
        action={<Button variant="outline" onClick={reset}>Try again</Button>}
      />
    </div>
  );
}

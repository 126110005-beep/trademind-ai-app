import { Skeleton } from "@/components/ui/states";

export default function AppLoading() {
  return (
    <div aria-busy="true" aria-label="Loading page" className="space-y-6">
      <Skeleton className="h-8 w-44" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}

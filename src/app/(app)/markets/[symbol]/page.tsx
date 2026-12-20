import { InstrumentView } from "@/components/shell/instrument-view";

export default async function InstrumentPage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  return <InstrumentView symbol={decodeURIComponent(symbol).toUpperCase()} />;
}

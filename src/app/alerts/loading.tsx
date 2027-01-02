export default function Loading() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <h1 className="font-heading text-2xl font-bold sm:text-3xl">到價通知</h1>
      <p role="status" className="sr-only">
        載入到價通知…
      </p>
      <div className="mt-6 h-64 rounded-xl border border-border/60 bg-muted/50 motion-safe:animate-pulse" />
    </div>
  );
}

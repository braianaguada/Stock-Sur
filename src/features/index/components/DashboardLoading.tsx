function Block({ className }: { className: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-md bg-muted/70 motion-reduce:animate-none ${className}`} />;
}

export function DashboardLoading() {
  return (
    <div role="status" className="space-y-4" aria-busy="true" aria-label="Cargando indicadores del negocio">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="space-y-2 rounded-md border p-3"><Block className="h-3 w-3/4" /><Block className="h-6 w-2/3" /><Block className="h-3 w-full" /></div>)}
      </div>
      <div className="flex flex-wrap gap-2"><Block className="h-9 w-28" /><Block className="h-9 w-28" /><Block className="h-9 w-28" /></div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {[0,1].map((index) => <div key={index} className="space-y-3 rounded-md border p-4"><Block className="h-4 w-40" /><Block className="h-10 w-full" /><Block className="h-10 w-full" /><Block className="h-10 w-full" /></div>)}
      </div>
      <span className="sr-only">Cargando datos reales, por favor esperá.</span>
    </div>
  );
}

import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { StockSurMark } from "@/components/StockSurMark";

const NotFound = () => (
  <main className="flex min-h-screen items-center justify-center bg-background p-4">
    <section className="w-full max-w-sm space-y-4 rounded-xl border bg-card p-6 text-center">
      <StockSurMark className="mx-auto h-10 w-10" />
      <p className="text-sm font-medium text-muted-foreground">Error 404</p>
      <h1 className="text-2xl font-bold">No encontramos esta página</h1>
      <p className="text-sm text-muted-foreground">Puede haber cambiado o ya no estar disponible.</p>
      <Button asChild className="min-h-11"><Link to="/">Volver a Inicio</Link></Button>
    </section>
  </main>
);

export default NotFound;

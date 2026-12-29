import { createRoot } from "react-dom/client";
import "./index.css";
import MissingEnvScreen from "@/components/MissingEnvScreen";
import { createRetryableLoader } from "@/lib/retryable-loader";

const REQUIRED_ENV_VARS = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY"] as const;
const missingVars = REQUIRED_ENV_VARS.filter((envVar) => !import.meta.env[envVar]);
const root = createRoot(document.getElementById("root")!);
const loadApp = createRetryableLoader(() => import("./App.tsx"));

const startApp = () => {
  root.render(<div role="status" className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Cargando Stock Sur…</div>);
  loadApp().then(({ default: App }) => {
    root.render(<App />);
  }).catch(() => {
    // An outdated chunk or interrupted connection may require a full reload.
    root.render(
      <main className="flex min-h-screen items-center justify-center bg-background p-6">
        <section role="alert" className="w-full max-w-md rounded-xl border bg-card p-6">
          <h1 className="text-xl font-semibold">No pudimos iniciar Stock Sur</h1>
          <p className="mt-2 text-sm text-muted-foreground">Verificá la conexión y volvé a intentar. Si hay una versión nueva, recargá la página.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground" onClick={startApp}>Intentar de nuevo</button>
            <button type="button" className="rounded-md border px-4 py-2 text-sm" onClick={() => window.location.reload()}>Recargar página</button>
          </div>
        </section>
      </main>,
    );
  });
};

if (missingVars.length > 0) {
  root.render(<MissingEnvScreen missingVars={missingVars} />);
} else {
  startApp();
}

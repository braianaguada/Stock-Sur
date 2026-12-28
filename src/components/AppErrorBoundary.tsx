import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return {
      hasError: true,
    };
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6">
        <div className="w-full max-w-lg rounded-3xl border bg-card p-8 shadow-sm">
          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Sistema comercial</p>
          <h1 className="mt-3 text-2xl font-semibold text-foreground">La pantalla encontró un error</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Volvé a intentar. Si el problema continúa, recargá la página. Antes de repetir una operación, verificá si ya se registró.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={this.handleReset}>Intentar de nuevo</Button>
            <Button variant="outline" onClick={this.handleReload}>Recargar</Button>
          </div>
        </div>
      </div>
    );
  }
}

import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { Toaster } from "@/components/ui/toaster";
import { useToast } from "@/hooks/use-toast";

function Example() {
  const { toast } = useToast();
  return <><button onClick={() => toast({ title: "Guardado", variant: "success", description: "Datos actualizados" })}>Guardar</button><button onClick={() => toast({ title: "No se pudo guardar", description: "Reintentá", variant: "destructive" })}>Probar error</button><Toaster /></>;
}

describe("Notificaciones operativas", () => {
  it("conserva avisos distintos de operaciones consecutivas y permite cerrarlos", async () => {
    render(<Example />);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    fireEvent.click(screen.getByRole("button", { name: "Probar error" }));
    expect(await screen.findByText("Guardado")).toBeInTheDocument();
    expect(screen.getByText("No se pudo guardar")).toBeInTheDocument();
    const close = screen.getAllByRole("button", { name: "Cerrar notificación" });
    expect(close).toHaveLength(2);
    const errorToast = screen.getByText("No se pudo guardar").closest("li")!;
    fireEvent.click(within(errorToast).getByRole("button", { name: "Cerrar notificación" }));
    await waitFor(() => expect(within(errorToast).queryByText("No se pudo guardar")).not.toBeVisible());
    expect(screen.getByText("Guardado")).toBeInTheDocument();
  });
});

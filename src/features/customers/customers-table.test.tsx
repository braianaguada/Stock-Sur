import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CustomersDataTable } from "./components/CustomersDataTable";
import type { Customer } from "./types";

describe("customers table", () => {
  it("shows a retryable request failure rather than falsely empty customer data", () => {
    const retry = vi.fn();
    render(<CustomersDataTable customers={[]} isLoading={false} error={new Error("503")} onRetry={retry}
      onViewAccount={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("No se pudieron cargar los clientes")).toBeVisible();
    expect(screen.queryByText("No hay clientes para mostrar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it("does not allow editing legacy occasional customers from Clientes", () => {
    const customers: Customer[] = [{
      id: "legacy-occasional",
      company_id: "company-1",
      name: "Cliente ocasional / Consumidor Final",
      cuit: null,
      email: null,
      phone: null,
      is_occasional: true,
      fiscal_profile: null,
    }];

    render(
      <CustomersDataTable
        customers={customers}
        isLoading={false}
        onViewAccount={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByText("Sistema legacy")).toBeInTheDocument();
    expect(screen.getByText("Cliente ocasional / Consumidor Final")).toHaveClass("font-semibold", "break-words");
    expect(screen.getByLabelText("Cliente ocasional no se edita desde Clientes")).toBeDisabled();
    expect(screen.getByLabelText("El cliente ocasional no tiene cuenta corriente")).toBeDisabled();
    expect(screen.getByLabelText("Cliente ocasional no se oculta desde Clientes")).toBeDisabled();
  });

  it("hides mutating actions from read-only clients",()=>{
    render(<CustomersDataTable customers={[{id:"x",company_id:"co",name:"Cliente",cuit:null,email:null,phone:null,is_occasional:false,account_due_days:15}]} isLoading={false} canEdit={false} onViewAccount={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()}/>);
    expect(screen.getByRole("button",{name:"Ver ficha"})).toBeEnabled();
    expect(screen.queryByRole("button",{name:"Editar"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Ocultar del listado"})).not.toBeInTheDocument();
  });
  it("exposes accessible names for every icon-only row action", () => {
    const customers: Customer[] = [{
      id: "customer-1",
      company_id: "company-1",
      name: "Cliente registrado",
      cuit: "20-12345678-9",
      email: "cliente@example.com",
      phone: null,
      is_occasional: false,
      fiscal_profile: null,
    }];

    render(
      <CustomersDataTable
        customers={customers}
        isLoading={false}
        onViewAccount={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Ver ficha" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Editar" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Ocultar del listado" })).toBeEnabled();
  });
});

import { render, screen } from "@testing-library/react";
import { CashOverviewPanel } from "./CashSummaryCards";
import { currency } from "@/lib/formatters";
import type { CashSummary } from "../types";

const summary: CashSummary = {
  efectivoRemito: 1000000,
  efectivoFacturable: 200000,
  serviciosRemito: 30000,
  point: 40000,
  transferencia: 50000,
  cuentaCorriente: 60000,
  total: 1380000,
  pendientes: 0,
  gastosTotal: 15000,
  gastosEfectivo: 10000,
  gastosNoEfectivo: 5000,
  efectivoAntesGastos: 1200000,
  efectivoNetoEsperado: 1190000,
};

describe("CashOverviewPanel", () => {
  it("renders the day total and large values without truncation", () => {
    render(<CashOverviewPanel summary={summary} movementCount={4} />);

    expect(screen.getByText("Ventas − devoluciones")).toBeInTheDocument();
    expect(screen.getByTitle(/1\.380\.000,00/)).toBeInTheDocument();
    expect(screen.getByTitle(/1\.190\.000,00/)).toBeInTheDocument();
    expect(screen.queryByText("Caja abierta")).not.toBeInTheDocument();
    expect(screen.queryByText(/Balance esperado, actividad/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Desglose verificable/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Saldo esperado después de gastos/)).not.toBeInTheDocument();
  });

  it("keeps cash and non-cash expenses separated", () => {
    render(<CashOverviewPanel summary={summary} />);

    expect(screen.getByText("Gastos en efectivo")).toBeInTheDocument();
    expect(screen.getByTitle(/10\.000,00/)).toBeInTheDocument();
    expect(screen.getByText(/Fuera de caja:/)).toBeInTheDocument();
  });

  it("does not promote pending receipts as a primary action", () => {
    const pendingSummary = { ...summary, pendientes: 2 };
    render(<CashOverviewPanel summary={pendingSummary} pendingCount={2} />);

    expect(screen.queryByRole("button", { name: /revisar pendientes/i })).not.toBeInTheDocument();
    expect(screen.getByText("Sin comprobante")).toBeInTheDocument();
  });
});

it("clearly labels stored closure figures separately from the day",()=>{
  render(<CashOverviewPanel summary={summary} closureCut="15/05/2026 17:00" />);
  expect(screen.getByText("Importes al corte del cierre")).toBeInTheDocument();
  expect(screen.getByText(/no incluye movimientos posteriores/)).toBeInTheDocument();
});

it("shows service sales and commercial returns as distinct amounts",()=>{
  render(<CashOverviewPanel summary={{ ...summary, serviciosRemito: 750 }} returnTotal={-250}/>);
  const services = screen.getAllByText("Servicios / remito (ventas)");
  const returns = screen.getAllByText("Ajustes comerciales por devolución");
  expect(services.every(el=>el.parentElement?.querySelector("[title]")?.getAttribute("title")===currency.format(1000))).toBe(true);
  expect(returns.every(el=>el.parentElement?.querySelector("[title]")?.getAttribute("title")===currency.format(-250))).toBe(true);
});

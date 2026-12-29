import { fireEvent, render, screen } from "@testing-library/react";
import { ImportsPreviewTable } from "./ImportsPreviewTable";
it("has full preview pagination rather than silently truncating valid rows", () => {
  const rows = Array.from({length: 51}, (_, index) => ({supplier_code: null, raw_description: `Producto ${index + 1}`, price: 100}));
  render(<ImportsPreviewTable rows={rows} />);
  expect(screen.getByText("1–50 de 51 filas")).toBeInTheDocument();
  expect(screen.queryByText("Producto 51")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:"Página siguiente"}));
  expect(screen.getByText("51–51 de 51 filas")).toBeInTheDocument();
  expect(screen.getByText("Producto 51")).toBeInTheDocument();
});

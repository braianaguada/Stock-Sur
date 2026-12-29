import { render,screen } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import { SupplierOfferPrice } from "./SupplierOfferPrice";
describe("SupplierOfferPrice",()=>{
  it("shows original precision and never rounds a positive small offer to zero",()=>{
    render(<><SupplierOfferPrice value={0.003} currency="USD"/><SupplierOfferPrice value={0.0000001} currency="USD"/><SupplierOfferPrice value={1.23456} currency="USD" precision={6}/></>);
    expect(screen.getByText("USD 0,003")).toBeInTheDocument();expect(screen.getByText("< USD 0,000001")).toBeInTheDocument();expect(screen.getByText("USD 1,23456")).toBeInTheDocument();
  });
});

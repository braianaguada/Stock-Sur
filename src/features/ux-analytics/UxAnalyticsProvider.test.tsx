import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UxAnalyticsNotice, UxAnalyticsProvider } from "./UxAnalyticsProvider";

const mock = vi.hoisted(() => ({
  enabled: true,
  auth: { currentCompany: {id:"company-a",status:"ACTIVE"}, user:{id:"user-a"}, session:{}, loading:false, switchingCompany:false, isImpersonating:false },
  state: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => mock.auth }));
vi.mock("./gate", () => ({ get uxAnalyticsBuildEnabled() { return mock.enabled; } }));
vi.mock("./api", () => ({ readUxState: mock.state, sendUxBatch: mock.send }));
function Root() {
  return <UxAnalyticsProvider><UxAnalyticsNotice/><button data-ux-control="items.save">Guardar</button><input aria-label="Dato sensible" /></UxAnalyticsProvider>;
}
const mount = () => render(
  <QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
    <MemoryRouter initialEntries={["/items"]}><Root/></MemoryRouter>
  </QueryClientProvider>,
);
beforeEach(() => {
  mock.enabled = true;
  mock.auth = {currentCompany:{id:"company-a",status:"ACTIVE"},user:{id:"user-a"},session:{},loading:false,switchingCompany:false,isImpersonating:false};
  mock.state.mockReset().mockResolvedValue({available:true,enabled:true,generation:3});
  mock.send.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { cleanup();vi.useRealTimers(); });
describe("UX pilot provider",()=>{
  it("does not query or collect when the build gate is off, even if server flag might be true",()=>{
    mock.enabled=false;mount();expect(mock.state).not.toHaveBeenCalled();
    expect(screen.queryByRole("button",{name:"Participar"})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"Guardar"}));expect(mock.send).not.toHaveBeenCalled();
  });
  it("does not query in impersonated mode",()=>{
    mock.auth.isImpersonating=true;mount();expect(mock.state).not.toHaveBeenCalled();
    expect(screen.queryByRole("button",{name:"Participar"})).not.toBeInTheDocument();
  });
  it("requires voluntary participation and sends only closed fields; withdrawal discards queued activity",async()=>{
    mount();
    const optIn = await screen.findByRole("button",{name:"Participar"});
    const save=screen.getByRole("button",{name:"Guardar"});
    vi.spyOn(save,"getBoundingClientRect").mockReturnValue({left:50,top:50,width:100,height:100} as DOMRect);
    fireEvent.click(save);
    expect(mock.send).not.toHaveBeenCalled();
    vi.useFakeTimers();
    fireEvent.click(optIn);
    fireEvent.change(screen.getByLabelText("Dato sensible"),{target:{value:"secret"}});
    fireEvent.click(save);
    await act(async()=>{await vi.advanceTimersByTimeAsync(10000)});
    expect(mock.send).toHaveBeenCalledTimes(1);
    const [company,generation,events]=mock.send.mock.calls[0];
    expect(company).toBe("company-a");expect(generation).toBe(3);
    expect(events.map((e: {kind:string})=>e.kind)).toEqual(["view","click"]);
    expect(JSON.stringify(events)).not.toContain("secret");
    expect(events.every((event: object)=>Object.keys(event).sort().join(",")==="cell,control,kind,route,viewport")).toBe(true);
    fireEvent.click(save);
    fireEvent.click(screen.getByRole("button",{name:"Dejar de participar"}));
    await act(async()=>{await vi.advanceTimersByTimeAsync(10000)});
    expect(mock.send).toHaveBeenCalledTimes(1);
  });
});

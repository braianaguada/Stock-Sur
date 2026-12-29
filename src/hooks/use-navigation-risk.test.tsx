import { render, act } from "@testing-library/react";
import { getNavigationRisk, useNavigationRisk } from "./use-navigation-risk";
function Editor({dirty,busy}: {dirty:boolean;busy:boolean}) {
  useNavigationRisk({ dirty, busy });
  return null;
}
describe("navigation risk", () => {
  it("combines edits, prioritizes writes and clears unmounted editors", () => {
    const first = render(<Editor dirty busy={false} />);
    expect(getNavigationRisk()).toBe("dirty");
    const second = render(<Editor dirty={false} busy />);
    expect(getNavigationRisk()).toBe("busy");
    act(() => second.unmount());
    expect(getNavigationRisk()).toBe("dirty");
    first.rerender(<Editor dirty={false} busy={false}/>);
    expect(getNavigationRisk()).toBeNull();
    first.unmount();
  });
});

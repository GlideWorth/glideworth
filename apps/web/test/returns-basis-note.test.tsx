import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReturnsBasisNote } from "../src/features/chance/returns-basis-note";

const adjusted = {
  returnsAdjustment: {
    label:
      "Uses the ups and downs of US market history 1928-2025, adjusted so average returns match this plan's assumptions.",
    short: "US history adjusted to this plan's returns",
  },
};

afterEach(cleanup);

describe("ReturnsBasisNote", () => {
  it("shows the full label next to an adjusted chance of success", () => {
    render(<ReturnsBasisNote result={adjusted} />);
    expect(screen.getByText(adjusted.returnsAdjustment.label)).toBeTruthy();
  });

  it("shows the short label in a tile, with the full sentence as its tooltip", () => {
    render(<ReturnsBasisNote result={adjusted} compact />);
    const el = screen.getByText(adjusted.returnsAdjustment.short);
    expect(el.getAttribute("title")).toBe(adjusted.returnsAdjustment.label);
  });

  it("shows nothing for history as recorded", () => {
    const { container } = render(<ReturnsBasisNote result={{}} />);
    expect(container.textContent).toBe("");
  });
});

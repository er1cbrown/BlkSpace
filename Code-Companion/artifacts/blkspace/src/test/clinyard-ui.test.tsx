import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ClinyardPage from "@/pages/clinyard";

vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe("Clinic drills", () => {
  it("walks one drill at a time without the format filters", () => {
    render(<ClinyardPage />);
    const clinic = within(screen.getByRole("region", { name: "Clinic drills" }));
    expect(clinic.getByText("1 of 4 · Question")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "All" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Instructions" })).toBeNull();
    expect(
      (clinic.getByRole("button", { name: "Check" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    fireEvent.click(
      clinic.getByRole("button", { name: "Heart muscle not getting enough blood" }),
    );
    fireEvent.click(clinic.getByRole("button", { name: "Check" }));
    expect(clinic.getByText(/That matches the drill/)).toBeTruthy();

    fireEvent.click(clinic.getByRole("button", { name: "Next drill" }));
    expect(clinic.getByText("2 of 4 · Picture")).toBeTruthy();
    expect(clinic.getByRole("img", { name: /Teaching chest drawing/ })).toBeTruthy();
  });
});

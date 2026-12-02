import { render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { ClassDesk } from "@/components/clinyard/ClassDesk";

describe("ClassDesk", () => {
  it("shows the real emp.txt sample on ClinYard", () => {
    render(
      <Router>
        <ClassDesk />
      </Router>,
    );
    expect(screen.getByText(/patients.csv/)).toBeTruthy();
    expect(screen.getByText("Jessica Martinez")).toBeTruthy();
    expect(screen.getByText("167475.00")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe(
      "/ide?program=msbd515",
    );
  });
});

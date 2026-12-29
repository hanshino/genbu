import { it, expect } from "vitest";
import { render } from "@testing-library/react";
import { ForestMatrixSolver } from "../forest-matrix-solver";
import { GRID_LAYOUT } from "@/lib/solvers/forest-matrix";

it("九宮格照 GRID_LAYOUT 的方位排列，不是解題器內部順序（曾經畫反）", () => {
  const { container } = render(<ForestMatrixSolver />);
  const rooms = [...container.querySelectorAll(".grid-cols-3 span")]
    .map((s) => s.textContent)
    .filter((t) => (GRID_LAYOUT as readonly (string | null)[]).includes(t));
  expect(rooms).toEqual([...GRID_LAYOUT]);
});

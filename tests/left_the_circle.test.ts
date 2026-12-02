import { describe, it, expect } from "vitest";
import { leftTheCircle } from "../convex/locations";

const row = (providerId: string) => ({ providerId });

describe("leftTheCircle", () => {
  it("picks out the rows of people who are no longer members", () => {
    const rows = [row("a"), row("b"), row("c")];
    expect(leftTheCircle(rows, ["a", "c", "d"])).toEqual([row("b")]);
  });

  it("keeps the rows of people who are still members", () => {
    expect(leftTheCircle([row("a"), row("b")], ["a", "b"])).toEqual([]);
  });

  it("removes nobody when the member list comes back empty", () => {
    expect(leftTheCircle([row("a"), row("b")], [])).toEqual([]);
  });
});

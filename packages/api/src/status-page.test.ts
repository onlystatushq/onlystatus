import { expect, test } from "bun:test";

import { statusPageAppRouter } from "./status-page";

test("the status page app only exposes the status page router", () => {
  const procedures = Object.keys(statusPageAppRouter._def.procedures);

  expect(procedures.length).toBeGreaterThan(0);
  for (const path of procedures) {
    expect(path.startsWith("statusPage.")).toBe(true);
  }
});

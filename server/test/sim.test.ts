import { expect, it } from "vitest";
import { runSimulation } from "../sim/run.js";
import { STORIES } from "../sim/stories.js";

it("simulation: every story holds and every unit of money is accounted for", async () => {
  const result = await runSimulation({ seed: 11, stories: 60, port: 8593 });
  expect(result.failures).toEqual([]);
  expect(result.byStory.every((s) => s.runs > 0)).toBe(true);
  expect(result.byStory).toHaveLength(STORIES.length);
  expect(result.money.fundedUnits).toBe(result.money.paidUnits + result.money.refundedUnits);
  expect(result.money.leftInEscrow).toBe("0");
  expect(result.money.serverWalletDelta).toBe("0");
}, 120_000);

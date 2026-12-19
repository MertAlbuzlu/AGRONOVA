// Demo steps and the cancellable scroll scheduler.
import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createScrollScheduler, DEMO_STEPS, DEMO_TARGET, type DemoTarget } from "./demoSteps";

afterEach(() => vi.useRealTimers());

describe("demo steps", () => {
  it("eight steps in the jury order, each with a unique id", () => {
    expect(DEMO_STEPS.map((s) => s.id)).toEqual(["problem", "y2050", "van", "karsilastirma", "ilce", "senaryo", "etki", "ai"]);
    expect(new Set(DEMO_STEPS.map((s) => s.id)).size).toBe(DEMO_STEPS.length);
  });
  it("every scroll target is used as a card id", () => {
    const src = ["src/components/DecisionModules.tsx", "src/components/HistoryCard.tsx"].map((f) => fs.readFileSync(f, "utf8")).join("\n");
    for (const key of Object.keys(DEMO_TARGET)) expect(src).toContain(`id={DEMO_TARGET.${key}}`);
  });
});

describe("scroll scheduler", () => {
  it("scrolls to the target after the delay", () => {
    vi.useFakeTimers();
    const seen: DemoTarget[] = [];
    const s = createScrollScheduler((t) => seen.push(t));
    s.later(DEMO_TARGET.history, 600);
    vi.advanceTimersByTime(599);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual(["gecmis"]);
  });
  it("cancel drops every pending scroll (next step, demo closed, unmount)", () => {
    vi.useFakeTimers();
    const seen: DemoTarget[] = [];
    const s = createScrollScheduler((t) => seen.push(t));
    s.later(DEMO_TARGET.history, 600);
    s.later(DEMO_TARGET.scenario, 300);
    vi.advanceTimersByTime(100);
    s.cancel();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([]);
  });
  it("a new step after cancel still scrolls (only the old step's scroll is dropped)", () => {
    vi.useFakeTimers();
    const seen: DemoTarget[] = [];
    const s = createScrollScheduler((t) => seen.push(t));
    s.later(DEMO_TARGET.history, 600); // step "ilce"
    vi.advanceTimersByTime(200);
    s.cancel(); s.later(DEMO_TARGET.scenario, 300); // user clicked "İleri" to "senaryo"
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual(["senaryo"]);
  });
});

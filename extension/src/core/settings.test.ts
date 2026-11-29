import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { loadSettings, notSlopWith, updateSettings } from "./settings.ts";

describe("updateSettings", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("preserves both patches when called concurrently", async () => {
    const data: Record<string, unknown> = {};
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
    vi.stubGlobal("chrome", {
      storage: {
        sync: {
          get: async (key: string) => {
            await tick();
            return { [key]: structuredClone(data[key]) };
          },
          set: async (items: Record<string, unknown>) => {
            await tick();
            Object.assign(data, structuredClone(items));
          },
        },
      },
    });

    await Promise.all([
      updateSettings((s) => ({ categories: { ...s.categories, ragebait: false } })),
      updateSettings((s) => ({ categories: { ...s.categories, ai_slop: false } })),
    ]);

    const saved = await loadSettings();
    expect(saved.categories.ragebait).toBe(false);
    expect(saved.categories.ai_slop).toBe(false);
  });
});

describe("notSlopWith", () => {
  it("keeps the newest thousand let-throughs, and takes one back", () => {
    let notSlop = {};
    for (let i = 0; i <= 1000; i++) notSlop = notSlopWith(notSlop, `x:${i}`, true);
    expect(Object.keys(notSlop)).toHaveLength(1000);
    expect(notSlop).not.toHaveProperty("x:0");
    expect(notSlop).toHaveProperty("x:1000");
    expect(notSlopWith(notSlop, "x:1000", false)).not.toHaveProperty("x:1000");
  });
});

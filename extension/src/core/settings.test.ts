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
    // The oldest is in the middle, so only its time says it goes.
    const full = Object.fromEntries(
      Array.from({ length: 1000 }, (_, i) => [`x:${i}`, i === 500 ? 0 : i + 1]),
    );
    const added = notSlopWith(full, "x:new", true);
    expect(Object.keys(added)).toHaveLength(1000);
    expect(added).not.toHaveProperty("x:500");
    expect(added).toHaveProperty("x:0");
    expect(notSlopWith(added, "x:new", false)).not.toHaveProperty("x:new");
  });
});

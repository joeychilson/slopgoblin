import { store, type NotSlop } from "./storage.ts";
import { CATEGORIES, type CategoryId, type Strictness } from "./taxonomy.ts";

export interface Settings {
  enabled: boolean;
  strictness: Strictness;
  categories: Record<CategoryId, boolean>;
  /** Lowercase handles that are never hidden. */
  trusted: string[];
  /** Accounts the reader follows are never hidden either, apart from their ads. */
  trustFollowing: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  strictness: "balanced",
  categories: Object.fromEntries(CATEGORIES.map((c) => [c.id, true])) as Record<
    CategoryId,
    boolean
  >,
  trusted: [],
  trustFollowing: true,
};

/** The change that always shows an author's posts, or stops doing so. */
export const trusting =
  (handle: string, on: boolean) =>
  ({ trusted }: Settings): Partial<Settings> => {
    // `judge` compares handles in lowercase.
    const h = handle.toLowerCase();
    return { trusted: on ? [...new Set([...trusted, h])] : trusted.filter((t) => t !== h) };
  };

/** How many let-throughs are kept. An older one can be hidden again, if it ever turns up. */
const KEEP_NOT_SLOP = 1000;

/** The let-throughs once a post is let through, or hidden again. */
export function notSlopWith(saved: NotSlop | undefined, id: string, on: boolean): NotSlop {
  const kept = Object.entries(saved ?? {}).filter(([other]) => other !== id);
  if (on) kept.push([id, Date.now()]);
  return Object.fromEntries(kept.sort(([, a], [, b]) => a - b).slice(-KEEP_NOT_SLOP));
}

export const setNotSlop = (id: string, on: boolean) =>
  store.notSlop.update((saved) => notSlopWith(saved, id, on));

export const loadNotSlop = async (): Promise<NotSlop> => (await store.notSlop.get()) ?? {};

export const loadSettings = async () => withDefaults(await store.settings.get());

export const updateSettings = (patch: (s: Settings) => Partial<Settings>) =>
  store.settings.update((s) => {
    const current = withDefaults(s);
    return { ...current, ...patch(current) };
  });

export const watchSettings = (onChange: (s: Settings) => void) =>
  store.settings.watch((s) => onChange(withDefaults(s)));

function withDefaults(saved: Partial<Settings> | undefined): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    categories: { ...DEFAULT_SETTINGS.categories, ...saved?.categories },
  };
}

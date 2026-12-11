// An in-memory `chrome` for the storage and worker tests. Every storage call yields to the event
// loop first, so code that assumes a read and a write happen together is caught. It records each
// write and message to a tab, and `clear()` throws.

type Area = "sync" | "local" | "session";
type Listener = (...args: any[]) => unknown;
export type Write = { area: Area; op: "set" | "remove"; value: unknown };

const event = () => {
  const listeners = new Set<Listener>();
  return {
    listeners,
    addListener: (f: Listener) => void listeners.add(f),
    removeListener: (f: Listener) => void listeners.delete(f),
    emit: (...args: unknown[]) => [...listeners].map((f) => f(...args)),
  };
};

const gap = () => new Promise((r) => setTimeout(r, Math.random() * 2));
const copy = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

export function fakeChrome(initial: Partial<Record<Area, Record<string, unknown>>> = {}) {
  const data = { sync: { ...initial.sync }, local: { ...initial.local }, session: { ...initial.session } } as Record<Area, Record<string, unknown>>;
  const writes: Write[] = [];
  const sentToTabs: { tab: number; msg: unknown }[] = [];
  const accessLevels: Partial<Record<Area, string>> = {};
  const anyChanged = event();
  /** Throws once, before the matching write lands: a worker stopped mid-way. */
  let stopBefore: ((w: Write) => boolean) | undefined;

  const area = (name: Area) => {
    const changed = event();
    const store = data[name];
    const change = (items: Record<string, unknown>, op: Write["op"]) => {
      const w: Write = { area: name, op, value: copy(items) };
      if (stopBefore?.(w)) {
        stopBefore = undefined;
        throw new Error("stopped");
      }
      writes.push(w);
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: copy(store[k]), newValue: copy(v) };
        if (v === undefined) delete store[k];
        else store[k] = copy(v);
      }
      setTimeout(() => {
        changed.emit(changes);
        anyChanged.emit(changes, name);
      });
    };
    return {
      async get(keys?: string | string[] | null) {
        await gap();
        const want = keys == null ? Object.keys(store) : [keys].flat();
        return Object.fromEntries(want.filter((k) => k in store).map((k) => [k, copy(store[k])]));
      },
      async set(items: Record<string, unknown>) {
        await gap();
        change(items, "set");
      },
      async remove(keys: string | string[]) {
        await gap();
        change(Object.fromEntries([keys].flat().map((k) => [k, undefined])), "remove");
      },
      async clear() {
        throw new Error(`storage.${name}.clear() must never be called`);
      },
      setAccessLevel: async ({ accessLevel }: { accessLevel: string }) => void (accessLevels[name] = accessLevel),
      onChanged: changed,
    };
  };

  const onMessage = event();
  const chrome = {
    storage: { sync: area("sync"), local: area("local"), session: area("session"), onChanged: anyChanged },
    runtime: { id: "fake", onMessage, onInstalled: event(), sendMessage: async () => undefined },
    tabs: {
      query: async () => [{ id: 1, url: "https://x.com/home" }, { id: 2, url: "https://x.com/search?q=tea" }],
      sendMessage: async (tab: number, msg: unknown) => void sentToTabs.push({ tab, msg: copy(msg) }),
      onRemoved: event(),
    },
    action: {
      setBadgeText: async () => {},
      setBadgeBackgroundColor: async () => {},
      setBadgeTextColor: async () => {},
      setTitle: async () => {},
    },
  };

  return {
    chrome,
    data,
    writes,
    sentToTabs,
    accessLevels,
    stopBefore: (f: (w: Write) => boolean) => void (stopBefore = f),
    /** A message from a content script in `tab`, answered the way Chrome answers it. */
    toWorker: (msg: unknown, tab = 1) =>
      new Promise<any>((resolve) => {
        let kept = false;
        for (const f of onMessage.listeners) if (f(msg, { tab: { id: tab } }, resolve) === true) kept = true;
        if (!kept) resolve(undefined);
      }),
  };
}

export type FakeChrome = ReturnType<typeof fakeChrome>;

export function install(fake: FakeChrome) {
  (globalThis as any).chrome = fake.chrome;
}

import { Den } from "@slopgoblin/extension/sidepanel/den.tsx";
import { Home, HomeTop } from "@slopgoblin/extension/sidepanel/home.tsx";
import { HostContext } from "@slopgoblin/extension/sidepanel/host.ts";
import { Lurker } from "@slopgoblin/extension/sidepanel/lurker.tsx";

import type { Demo } from "@/hooks/use-demo";

/**
 * The extension's own side panel, run on the demo feed. It scrolls inside its box, as it does in
 * Chrome.
 */
export function LivePanel({ demo }: { demo: Demo }) {
  const { settings, checked, notSlop, hidden, pending } = demo;
  return (
    <div className="live-panel">
      <div className="live-panel-page">
        <HostContext value={demo.host}>
          <Den
            header={<HomeTop enabled={settings.enabled} embedded />}
            goblin={<Lurker awake={settings.enabled} fed={hidden.length} />}
          >
            <div className="sheet-body">
              <Home
                settings={settings}
                checked={checked}
                notSlop={notSlop}
                hidden={hidden}
                pending={pending}
              />
            </div>
          </Den>
        </HostContext>
      </div>
    </div>
  );
}

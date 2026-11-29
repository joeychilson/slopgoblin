import type { ReactNode } from "react";
import type { CheckedPost, HiddenPost } from "../core/checked.ts";
import type { Settings } from "../core/settings.ts";
import type { NotSlop } from "../core/storage.ts";
import { ICONS, Icon, Switch } from "./controls.tsx";
import { HiddenList } from "./hidden-list.tsx";
import { useHost } from "./host.ts";
import { Summary } from "./summary.tsx";

/** The header over home: the name, Settings when there's a settings view to open, and the switch. */
export function HomeTop(props: { enabled: boolean; onSettings?: () => void; embedded?: boolean }) {
  const host = useHost();
  const Wordmark = props.embedded ? "p" : "h1";
  return (
    <div className="top-row">
      <Wordmark className="wordmark">Slop Goblin</Wordmark>
      {props.onSettings && (
        <button
          type="button"
          className="icon-button"
          aria-label="Settings"
          onClick={props.onSettings}
        >
          <Icon d={ICONS.settings} />
        </button>
      )}
      <Switch
        label="Filtering"
        checked={props.enabled}
        onChange={(enabled) => host.updateSettings(() => ({ enabled }))}
      />
    </div>
  );
}

/** What it hid lately, and how strict it is. */
export function Home(props: {
  settings: Settings;
  checked: CheckedPost[];
  notSlop: NotSlop;
  hidden: HiddenPost[];
  /** The active tab's posts still on the way. */
  pending: number;
  /** Said in place of the counts while the active tab needs something first. */
  message?: ReactNode;
}) {
  const { settings, checked, notSlop, hidden, pending, message } = props;
  return (
    <>
      <Summary
        settings={settings}
        checked={checked}
        notSlop={notSlop}
        pending={pending}
        message={message}
      />
      {settings.enabled && <HiddenList hidden={hidden} />}
    </>
  );
}

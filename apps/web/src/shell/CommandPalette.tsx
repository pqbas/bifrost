import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { Command } from "cmdk";
import { Search } from "lucide-react";
import { openerOfDialog } from "../projects/dialog-stack";

export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  icon?: ReactNode;
  hint?: string;
  shortcut?: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
}

interface Props {
  commands: PaletteCommand[];
  onClose: () => void;
}

export function CommandPalette({ commands, onClose }: Props): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const previous = openerOfDialog();
    input.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  const groups = [...new Set(commands.map((c) => c.group))];
  return (
    <div className="cmdk-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <Command
        className="cmdk"
        label="Command palette"
        loop
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
        data-testid="command-palette"
      >
        <div className="cmdk-input-row">
          <Search size={15} />
          <Command.Input ref={input} className="cmdk-input" placeholder="Search…" />
          <kbd>esc</kbd>
        </div>
        <Command.List className="cmdk-list">
          <Command.Empty className="cmdk-empty">No results.</Command.Empty>
          {groups.map((group) => (
            <Command.Group key={group} heading={group} className="cmdk-group">
              {commands
                .filter((c) => c.group === group)
                .map((c) => (
                  <Command.Item
                    key={c.id}
                    value={`${c.group} ${c.label} ${c.id}`}
                    keywords={c.keywords ?? []}
                    disabled={c.disabled ?? false}
                    className="cmdk-item"
                    onSelect={() => {
                      onClose();
                      c.run();
                    }}
                  >
                    <span className="cmdk-icon">{c.icon}</span>
                    <span className="cmdk-label">{c.label}</span>
                    {c.hint && <span className="cmdk-hint">{c.hint}</span>}
                    {c.shortcut && <kbd>{c.shortcut}</kbd>}
                  </Command.Item>
                ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command>
    </div>
  );
}

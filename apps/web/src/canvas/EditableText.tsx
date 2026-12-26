import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";

interface Props {
  value: string;
  placeholder?: string;
  className?: string;
  onCommit: (value: string) => void;
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  revertOnEmpty?: boolean;
  startOnDoubleClick?: boolean;
  validate?: (value: string) => string | null;
  maxLength?: number;
}

/** Text that turns into an input on double click. Enter/blur saves, Esc cancels. */
export function EditableText({
  value,
  placeholder = "",
  className = "",
  onCommit,
  editing: controlledEditing,
  onEditingChange,
  revertOnEmpty = false,
  startOnDoubleClick = true,
  validate,
  maxLength,
}: Props): ReactElement {
  const [localEditing, setLocalEditing] = useState(false);
  const editing = controlledEditing ?? localEditing;
  const setEditing = (next: boolean): void => {
    setLocalEditing(next);
    onEditingChange?.(next);
  };
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    setDraft(value);
    ref.current?.focus();
    ref.current?.select();
  }, [editing]);

  if (!editing) {
    return (
      <span
        className={`${className} editable${value ? "" : " empty"}`}
        {...(startOnDoubleClick
          ? {
              onDoubleClick: (e: MouseEvent) => {
                e.stopPropagation();
                setEditing(true);
              },
            }
          : {})}
      >
        {value || placeholder}
      </span>
    );
  }

  const error = validate?.(draft) ?? null;

  const finish = (save: boolean): void => {
    setEditing(false);
    const next = draft.trim();
    if (!save || error || next === value || (revertOnEmpty && !next)) return;
    onCommit(next);
  };

  return (
    <input
      ref={ref}
      className={`${className} nodrag nopan nowheel edit-input`}
      value={draft}
      size={Math.max(draft.length, 4)}
      maxLength={maxLength}
      aria-label="Nombre"
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      aria-invalid={error ? true : undefined}
      title={error ?? undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
    />
  );
}

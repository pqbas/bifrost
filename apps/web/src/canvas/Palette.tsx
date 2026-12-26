import { useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { BLOCK_CATEGORIES, BLOCKS, kindsInCategory, type BlockCategory, type BlockKind } from "@bifrost/shared";
import type { PaletteItem } from "../diagram/flow-types";
import { PanelHeader } from "../shell/Shell";
import { BlockIcon } from "./icons";

interface Props {
  onDrop: (item: PaletteItem, x: number, y: number) => void;
}

type StartDrag = (item: PaletteItem) => (e: ReactPointerEvent) => void;

interface Drag {
  item: PaletteItem;
  x: number;
  y: number;
}

function useBlockDrag(onDrop: Props["onDrop"]): { drag: Drag | null; start: StartDrag } {
  const [drag, setDrag] = useState<Drag | null>(null);
  const start: StartDrag = (item) => (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    let active = false;
    const stop = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      document.body.classList.remove("dragging-block");
      setDrag(null);
    };
    const move = (ev: PointerEvent): void => {
      if (!active && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      if (!active) document.body.classList.add("dragging-block");
      active = true;
      setDrag({ item, x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent): void => {
      stop();
      if (active) onDrop(item, ev.clientX, ev.clientY);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
  };
  return { drag, start };
}

function ZoneIcon({ size }: { size: number }): ReactElement {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true">
      <rect x={2} y={4} width={18} height={14} rx={3} fill="none" stroke="var(--fg-subtle)" strokeWidth={1.3} strokeDasharray="3 2.5" />
    </svg>
  );
}

const matches = (kind: BlockKind, query: string): boolean => {
  if (!query) return true;
  const spec = BLOCKS[kind];
  return [spec.label, spec.tech, kind, spec.description].some((text) => text.toLowerCase().includes(query));
};

function PaletteBlock({ kind, start }: { kind: BlockKind; start: StartDrag }): ReactElement {
  const spec = BLOCKS[kind];
  return (
    <button className="palette-item" data-kind={kind} onPointerDown={start(kind)}>
      <BlockIcon kind={kind} size={22} />
      <strong>{spec.label}</strong>
      <small>{spec.tech}</small>
    </button>
  );
}

export function Palette({ onDrop }: Props): ReactElement {
  const { drag, start } = useBlockDrag(onDrop);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const categories = (Object.keys(BLOCK_CATEGORIES) as BlockCategory[])
    .map((category) => ({ category, kinds: kindsInCategory(category).filter((k) => matches(k, q)) }))
    .filter((group) => group.kinds.length > 0);
  const showZone = !q || "zona cuenta vpc etapa".includes(q);
  return (
    <div className="palette" aria-label="Bloques">
      <PanelHeader title="Bloques" />
      <label className="palette-search">
        <Search size={13} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar servicios" aria-label="Filtrar bloques" spellCheck={false} autoCapitalize="off" autoCorrect="off" />
      </label>
      <div className="palette-scroll">
        {categories.map(({ category, kinds }) => (
          <details key={category} className="palette-group" open data-category={category}>
            <summary className="palette-group-title">{BLOCK_CATEGORIES[category]}</summary>
            {kinds.map((kind) => (
              <PaletteBlock key={kind} kind={kind} start={start} />
            ))}
          </details>
        ))}
        {showZone && (
          <details className="palette-group" open>
            <summary className="palette-group-title">Agrupar</summary>
            <button className="palette-item" data-kind="zone" onPointerDown={start("zone")}>
              <ZoneIcon size={22} />
              <strong>Zona</strong>
            </button>
          </details>
        )}
        {!categories.length && !showZone && <p className="palette-empty">Ningún servicio coincide con «{query}».</p>}
      </div>
      {drag &&
        createPortal(
          <div className="palette-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
            {drag.item === "zone" ? <ZoneIcon size={44} /> : <BlockIcon kind={drag.item} size={44} />}
          </div>,
          document.body,
        )}
    </div>
  );
}

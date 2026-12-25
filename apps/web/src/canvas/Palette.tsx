import { useState, type DragEvent, type ReactElement } from "react";
import { Search } from "lucide-react";
import { BLOCK_CATEGORIES, BLOCKS, kindsInCategory, type BlockCategory, type BlockKind } from "@bifrost/shared";
import { DND_MIME, type PaletteItem } from "../diagram/flow-types";
import { PanelHeader } from "../shell/Shell";
import { BlockIcon } from "./icons";

interface Props {
  onAdd: (item: PaletteItem) => void;
}

function onDragStart(e: DragEvent, item: PaletteItem): void {
  e.dataTransfer.setData(DND_MIME, item);
  e.dataTransfer.effectAllowed = "move";
}

const matches = (kind: BlockKind, query: string): boolean => {
  if (!query) return true;
  const spec = BLOCKS[kind];
  return [spec.label, spec.tech, kind, spec.description].some((text) => text.toLowerCase().includes(query));
};

function PaletteBlock({ kind, onAdd }: { kind: BlockKind; onAdd: Props["onAdd"] }): ReactElement {
  const spec = BLOCKS[kind];
  return (
    <button className="palette-item" draggable data-kind={kind} title={spec.description} onDragStart={(e) => onDragStart(e, kind)} onClick={() => onAdd(kind)}>
      <BlockIcon kind={kind} size={22} />
      <strong>{spec.label}</strong>
      <small>{spec.tech}</small>
    </button>
  );
}

export function Palette({ onAdd }: Props): ReactElement {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const categories = (Object.keys(BLOCK_CATEGORIES) as BlockCategory[])
    .map((category) => ({ category, kinds: kindsInCategory(category).filter((k) => matches(k, q)) }))
    .filter((group) => group.kinds.length > 0);
  const showZone = !q || "zona cuenta vpc etapa".includes(q);
  return (
    <div className="palette" aria-label="Bloques">
      <PanelHeader title="Bloques" meta="arrastra o haz clic" />
      <label className="palette-search">
        <Search size={13} />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar servicios" aria-label="Filtrar bloques" spellCheck={false} />
      </label>
      <div className="palette-scroll">
        {categories.map(({ category, kinds }) => (
          <details key={category} className="palette-group" open data-category={category}>
            <summary className="palette-group-title">{BLOCK_CATEGORIES[category]}</summary>
            {kinds.map((kind) => (
              <PaletteBlock key={kind} kind={kind} onAdd={onAdd} />
            ))}
          </details>
        ))}
        {showZone && (
          <details className="palette-group" open>
            <summary className="palette-group-title">Agrupar</summary>
            <button className="palette-item" draggable data-kind="zone" title="Zona punteada para agrupar bloques" onDragStart={(e) => onDragStart(e, "zone")} onClick={() => onAdd("zone")}>
              <svg width={22} height={22} viewBox="0 0 22 22" aria-hidden="true">
                <rect x={2} y={4} width={18} height={14} rx={3} fill="none" stroke="var(--fg-subtle)" strokeWidth={1.3} strokeDasharray="3 2.5" />
              </svg>
              <strong>Zona</strong>
              <small>cuenta, VPC, etapa</small>
            </button>
          </details>
        )}
        {!categories.length && !showZone && <p className="palette-empty">Ningún servicio coincide con «{query}».</p>}
      </div>
    </div>
  );
}

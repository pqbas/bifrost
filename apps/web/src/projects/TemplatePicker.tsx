import { use, type ReactElement } from "react";
import type { TemplateResponse } from "@bifrost/shared";
import { BlockIcon } from "../canvas/icons";

export const EMPTY_TEMPLATE = "";

interface Props {
  templates: Promise<TemplateResponse[]>;
  selected: string;
  disabled: boolean;
  onSelect: (template: TemplateResponse | null) => void;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

interface OptionProps {
  id: string;
  title: string;
  description: string;
  meta?: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
  icons: ReactElement;
}

function Option({ id, title, description, meta, checked, disabled, onChange, icons }: OptionProps): ReactElement {
  return (
    <label className={checked ? "template-option selected" : "template-option"} data-testid={`template-${id || "empty"}`}>
      <input type="radio" name="template" value={id} checked={checked} disabled={disabled} onChange={onChange} />
      <span className="template-icons" aria-hidden="true">
        {icons}
      </span>
      <span className="template-title">{title}</span>
      <span className="template-description">{description}</span>
      {meta && <span className="template-meta">{meta}</span>}
    </label>
  );
}

export function TemplatePicker({ templates, selected, disabled, onSelect }: Props): ReactElement {
  const list = use(templates);
  return (
    <div className="template-list" role="radiogroup" aria-label="Punto de partida">
      <Option
        id={EMPTY_TEMPLATE}
        title="Proyecto vacío"
        description="Un lienzo en blanco para dibujar tu propia arquitectura."
        checked={selected === EMPTY_TEMPLATE}
        disabled={disabled}
        onChange={() => onSelect(null)}
        icons={<span className="template-blank" />}
      />
      {list.map((t) => (
        <Option
          key={t.id}
          id={t.id}
          title={t.name}
          description={t.description}
          meta={`${plural(t.blocks, "bloque", "bloques")} · ${plural(t.connections, "conexión", "conexiones")}`}
          checked={selected === t.id}
          disabled={disabled}
          onChange={() => onSelect(t)}
          icons={
            <>
              {t.kinds.map((k) => (
                <BlockIcon key={k} kind={k} size={26} />
              ))}
            </>
          }
        />
      ))}
    </div>
  );
}

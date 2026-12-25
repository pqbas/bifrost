import { derivedPhysicalName, type BlockProperties } from "@bifrost/shared";

export interface BlockContext {
  identifier: string;
  projectSlug: string;
  consumerTimeouts: readonly number[];
}

export interface FormProps<P extends BlockProperties> {
  properties: P | undefined;
  context: BlockContext;
  onCommit: (properties: P | undefined) => void;
}

export type KindFormProps = FormProps<BlockProperties>;

export const derivedName = (p: BlockProperties, c: BlockContext): string => derivedPhysicalName(p, c.identifier, c.projectSlug);

export function humanDuration(seconds: number): string {
  const units: Array<[number, string, string]> = [
    [86400, "día", "días"],
    [3600, "hora", "horas"],
    [60, "minuto", "minutos"],
  ];
  for (const [size, one, many] of units) {
    if (seconds >= size && seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${n === 1 ? one : many}`;
    }
  }
  return `${seconds} s`;
}

import type { ComponentPropsWithoutRef, ReactElement } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from "lucide-react";

export type CalloutTone = "warning" | "error" | "success" | "info";

interface Props extends ComponentPropsWithoutRef<"div"> {
  tone: CalloutTone;
  /** Lays the children out as separate rows instead of one running text. */
  stack?: boolean;
}

const ICONS: Readonly<Record<CalloutTone, LucideIcon>> = {
  warning: TriangleAlert,
  error: CircleAlert,
  success: CircleCheck,
  info: Info,
};

/** A notice whose severity shows only in its icon and its `.callout-title`. */
export function Callout({ tone, stack = false, className, children, ...rest }: Props): ReactElement {
  const Icon = ICONS[tone];
  return (
    <div {...rest} className={`callout ${tone}${className ? ` ${className}` : ""}`}>
      <Icon className="callout-icon" size={14} aria-hidden="true" />
      <div className={`callout-body${stack ? " stack" : ""}`}>{children}</div>
    </div>
  );
}

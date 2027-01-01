import type { ReactElement } from "react";
import type { BlockKind } from "@bifrost/shared";
import { AWS_ICONS } from "./icons/aws";
import { GCP_ICONS } from "./icons/google";

const CLOUD_ICONS: Readonly<Record<Exclude<BlockKind, "externalService">, string>> = { ...AWS_ICONS, ...GCP_ICONS };

function ExternalServiceIcon({ size }: { size: number }): ReactElement {
  return (
    <svg className="service-icon external-icon" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width={64} height={64} fill="var(--external-icon-bg)" />
      <g fill="none" stroke="var(--external-icon-fg)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <circle cx={29} cy={30} r={15} />
        <path d="M14 30h30M29 15c-4.5 4.2-6.5 9.2-6.5 15s2 10.8 6.5 15M29 15c4.5 4.2 6.5 9.2 6.5 15s-2 10.8-6.5 15" />
        <path d="M40 42l10 10M50 44v8h-8" />
      </g>
    </svg>
  );
}

export function BlockIcon({ kind, size = 64 }: { kind: BlockKind; size?: number }): ReactElement {
  if (kind === "externalService") return <ExternalServiceIcon size={size} />;
  return (
    <img
      className="service-icon"
      src={CLOUD_ICONS[kind]}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}

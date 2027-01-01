import type { ConnectionKind } from "@bifrost/shared";

export type OwnConnections<Own extends ConnectionKind, Behavior> = Readonly<Partial<Record<Own, Behavior>> & Partial<Record<Exclude<ConnectionKind, Own>, never>>>;

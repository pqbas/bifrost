import type { BlockDefinition, BlockSpec, BlockWiring } from "../kind.js";

export type GoogleConnectionKind = "gatewayBackend" | "balancerBackend" | "pubsubPush" | "eventarcSource" | "eventarcTarget" | "schedulerTarget";

export interface GoogleBlockSpec extends BlockSpec {
  readonly terraformType: `google_${string}`;
}

export interface GoogleWiring<P> extends BlockWiring<P, "access" | GoogleConnectionKind> {
  readonly compute?: never;
  readonly receiveReason?: never;
  readonly sendReason?: never;
}

export interface GoogleBlockDefinition<P extends { kind: string }, S> extends BlockDefinition<P, S> {
  readonly provider: "gcp";
  readonly spec: GoogleBlockSpec;
  readonly wiring: GoogleWiring<P>;
}

export const defineGoogleBlock =
  <P extends { kind: string }, S>() =>
  <const D extends GoogleBlockDefinition<P, S>>(definition: D): D =>
    definition;

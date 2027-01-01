import { CLOUD_PROVIDERS, type CloudProvider } from "@bifrost/shared";

/** Remembers which secrets got a key and how many times, never the key. */
export class SimulatedSecrets {
  readonly stored = new Map<string, number>();

  constructor(private readonly failsIn: CloudProvider | null = null) {}

  async put(_target: unknown, secret: string, value: string, keyLabel: string): Promise<void> {
    if (!value) throw new Error("empty secret value");
    if (this.failsIn) throw new Error(`Simulated failure storing the ${keyLabel} in ${CLOUD_PROVIDERS[this.failsIn].label}.`);
    this.stored.set(secret, (this.stored.get(secret) ?? 0) + 1);
  }
}

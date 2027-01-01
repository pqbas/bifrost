import { AGENT_HEARTBEAT_MS } from "@bifrost/shared";
import type { BifrostClient } from "./bifrost-client.js";

export function keepPresence(client: BifrostClient, intervalMs: number = AGENT_HEARTBEAT_MS): () => Promise<void> {
  void client.heartbeat();
  const timer = setInterval(() => void client.heartbeat(), intervalMs);
  timer.unref();
  let left = false;
  return async () => {
    clearInterval(timer);
    if (left) return;
    left = true;
    await client.leave();
  };
}

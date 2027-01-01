import type { CloudProvider } from "@bifrost/shared";
import { fetchGcpIdentity, fetchIdentity } from "./api";
import type { IdentityOf } from "./store";

export const FETCH_IDENTITY: { readonly [C in CloudProvider]: (projectId: string) => Promise<IdentityOf<C>> } = { aws: fetchIdentity, gcp: fetchGcpIdentity };

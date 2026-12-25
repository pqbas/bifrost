export const CLOUD_PROVIDERS = {
  aws: { label: "AWS" },
} as const;

export type CloudProvider = keyof typeof CLOUD_PROVIDERS;

export const DEFAULT_PROVIDER: CloudProvider = "aws";

export function isCloudProvider(value: unknown): value is CloudProvider {
  return typeof value === "string" && Object.hasOwn(CLOUD_PROVIDERS, value);
}

export const providerOf = (diagram: { provider?: CloudProvider | undefined }): CloudProvider => diagram.provider ?? DEFAULT_PROVIDER;

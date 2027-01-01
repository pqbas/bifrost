export const CLOUD_PROVIDERS = {
  aws: { label: "AWS", resourcePrefix: "aws_" },
  gcp: { label: "Google Cloud", resourcePrefix: "google_" },
} as const;

export type CloudProvider = keyof typeof CLOUD_PROVIDERS;

/** Every cloud, in the order they are always listed. */
export const CLOUD_IDS = Object.keys(CLOUD_PROVIDERS) as CloudProvider[];

export const DEFAULT_PROVIDER: CloudProvider = "aws";

export function isCloudProvider(value: unknown): value is CloudProvider {
  return typeof value === "string" && Object.hasOwn(CLOUD_PROVIDERS, value);
}

export const providerOf = (diagram: { provider?: CloudProvider | undefined }): CloudProvider => diagram.provider ?? DEFAULT_PROVIDER;

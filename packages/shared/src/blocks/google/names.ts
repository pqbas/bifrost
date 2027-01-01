import type { PropertyField } from "../kind.js";
import type { DerivedNameLimits } from "../kind.js";

/** Regions look like us-central1. */
export const GCP_REGION_PATTERN = /^[a-z]+-[a-z]+\d{1,2}$/;

/** The part after `{project id}-`. A project id has up to 30 characters and a bucket name up to 63. */
export const DERIVED_BUCKET_MAX = 32;

/** Google refuses bucket names that contain its own name. */
export const bucketNameLimits: DerivedNameLimits = { max: DERIVED_BUCKET_MAX, adapt: (name) => name.replace(/google/g, "ggl") };

/** Google refuses topic names that start with goog. */
export const topicNameLimits: DerivedNameLimits = { min: 3, max: 255, adapt: (name) => (name.startsWith("goog") ? `t-${name}` : name) };

const RESERVED = new Set(["PORT", "K_SERVICE", "K_REVISION", "K_CONFIGURATION", "FUNCTION_TARGET", "FUNCTION_SIGNATURE_TYPE"]);

export const googleReservedEnv = (key: string): string | null => (RESERVED.has(key) || key.startsWith("X_GOOGLE_") ? "Google Cloud reserves this name." : null);

export const derivedGoogleName = (what: string): PropertyField => ({ type: "string", hint: `Name of ${what} in Google Cloud. If empty, it's derived from the project and block names.` });

import { randomInt } from "node:crypto";
import { Unavailable, type DomainError } from "../../../../shared/errors.js";
import type { SqlPasswordTarget } from "./ports.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const PASSWORD_LENGTH = 32;
const CLOUD_SQL_PASSWORD_ENDING = "__password";

export const newPassword = (): string => Array.from({ length: PASSWORD_LENGTH }, () => ALPHABET.charAt(randomInt(ALPHABET.length))).join("");

export const SECRET_TIMEOUT = "no answer from Google after 30 seconds";
export const USER_TIMEOUT = "Google did not confirm the change after 2 minutes";

const withOnePeriod = (text: string): string => `${text.replace(/[.\s]+$/, "")}.`;

export const cloudSqlErrors = {
  read: (label: string, reason: string): DomainError => new Unavailable(withOnePeriod(`Could not read the ${label} from Google Secret Manager: ${reason}`)),
  store: (label: string, reason: string): DomainError => new Unavailable(withOnePeriod(`Could not store the ${label} in Google Secret Manager: ${reason}`)),
  setUser: (label: string, userName: string, reason: string): DomainError => new Unavailable(withOnePeriod(`Could not set the ${label} for user ${userName}: ${reason}`)),
  missingOutput: (label: string): DomainError => new Unavailable(`Could not find the secret or the instance for the ${label} in the Terraform outputs.`),
};

export const cleanupError = (paths: readonly string[]): string => `Could not delete an old copy of the Cloud SQL password: ${paths.join(", ")}.`;

export const migrationNotice = ({ block }: Pick<SqlPasswordTarget, "block">): string =>
  `${block}: this deploy changes its password and keeps the database and its data. The app can't open new connections until the deploy ends, and code that keeps the password in memory must be restarted.`;

export const legacyPasswordVersionAddress = (tfName: string): string => `google_secret_manager_secret_version.${tfName}${CLOUD_SQL_PASSWORD_ENDING}`;

export const cloudSqlOwnerOf = (resourceName: string): string | null =>
  resourceName.endsWith(CLOUD_SQL_PASSWORD_ENDING) ? resourceName.slice(0, -CLOUD_SQL_PASSWORD_ENDING.length) : null;

export const lastPart = (fullName: string, separator: "/" | ":"): string => fullName.slice(fullName.lastIndexOf(separator) + 1);

export interface TrackedEntry {
  type: string;
  name: string;
  hasPassword: boolean;
}

const VALUE_HOLDERS: ReadonlySet<string> = new Set(["random_password", "google_secret_manager_secret_version"]);

export const holdsCloudSqlPassword = (entries: readonly TrackedEntry[]): boolean =>
  entries.some(({ type, name, hasPassword }) => (type === "google_sql_user" ? hasPassword : VALUE_HOLDERS.has(type) && cloudSqlOwnerOf(name) !== null));

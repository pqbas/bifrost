import { describe, expect, test } from "bun:test";
import { cleanupError, cloudSqlErrors, holdsCloudSqlPassword, lastPart, migrationNotice, newPassword } from "../../../../src/features/deploy/google/domain/cloud-sql-password.js";

const LABEL = 'Cloud SQL "Orders" password';
const entry = (type: string, name: string, hasPassword = false) => ({ type, name, hasPassword });

describe("Cloud SQL password rules", () => {
  test("every password has 32 letters or digits and is different", () => {
    const made = Array.from({ length: 200 }, newPassword);
    for (const password of made) expect(password).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(new Set(made).size).toBe(200);
  });

  test("messages name the block and end in one period", () => {
    expect(cloudSqlErrors.read(LABEL, "denied.").message).toBe('Could not read the Cloud SQL "Orders" password from Google Secret Manager: denied.');
    expect(cloudSqlErrors.store(LABEL, "denied").message).toBe('Could not store the Cloud SQL "Orders" password in Google Secret Manager: denied.');
    expect(cloudSqlErrors.setUser(LABEL, "app_user", "denied").message).toBe('Could not set the Cloud SQL "Orders" password for user app_user: denied.');
    expect(cloudSqlErrors.missingOutput(LABEL).message).toBe('Could not find the secret or the instance for the Cloud SQL "Orders" password in the Terraform outputs.');
    expect(cleanupError(["deploy/a", "deploy/b"])).toBe("Could not delete an old copy of the Cloud SQL password: deploy/a, deploy/b.");
    expect(migrationNotice({ block: 'Cloud SQL "Orders"' })).toStartWith('Cloud SQL "Orders": this deploy changes its password and keeps the database and its data.');
  });

  test("only resources of a Cloud SQL block count as holding its password", () => {
    expect(holdsCloudSqlPassword([entry("random_password", "db__password")])).toBe(true);
    expect(holdsCloudSqlPassword([entry("google_secret_manager_secret_version", "db__password")])).toBe(true);
    expect(holdsCloudSqlPassword([entry("google_sql_user", "db", true)])).toBe(true);
    expect(holdsCloudSqlPassword([entry("google_sql_user", "db"), entry("google_secret_manager_secret", "db__password"), entry("google_secret_manager_secret_version", "cache__auth")])).toBe(false);
  });

  test("takes the short id of a full name", () => {
    expect(lastPart("projects/1/secrets/shop-db--password", "/")).toBe("shop-db--password");
    expect(lastPart("shop-dev:us-central1:shop-db", ":")).toBe("shop-db");
    expect(lastPart("sim-db", ":")).toBe("sim-db");
  });
});

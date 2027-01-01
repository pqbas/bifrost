import { checkName, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface CloudSchedulerProperties {
  kind: "cloudScheduler";
  jobName?: string;
  schedule?: string;
  timeZone?: string;
}

export type CloudSchedulerSettings = Settings<CloudSchedulerProperties, "jobName">;

const NAME_MAX = 63;
const TIME_ZONE_MAX = 64;
const defaults = { schedule: "0 * * * *", timeZone: "Etc/UTC" } as const satisfies Omit<CloudSchedulerSettings, "jobName">;

export const cloudSchedulerSettings = (p?: CloudSchedulerProperties): CloudSchedulerSettings => ({ ...defaults, ...overridesOf(p) });

interface CronField {
  range: readonly [number, number];
  names?: readonly string[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const CRON_FIELDS: readonly CronField[] = [{ range: [0, 59] }, { range: [0, 23] }, { range: [1, 31] }, { range: [1, 12], names: MONTHS }, { range: [0, 7], names: DAYS }];

function cronValue(text: string, { range: [min, max], names }: CronField): number | null {
  const named = names?.indexOf(text.toLowerCase()) ?? -1;
  if (named >= 0) return named + min;
  const value = /^\d{1,2}$/.test(text) ? Number(text) : Number.NaN;
  return value >= min && value <= max ? value : null;
}

function isCronPart(part: string, field: CronField): boolean {
  const [base = "", step, ...rest] = part.split("/");
  if (rest.length) return false;
  if (step !== undefined && !(/^\d{1,2}$/.test(step) && Number(step) >= 1 && Number(step) <= field.range[1])) return false;
  if (base === "*") return true;
  const [from = "", to, ...more] = base.split("-");
  const first = cronValue(from, field);
  if (first === null || more.length) return false;
  if (to === undefined) return step === undefined;
  const last = cronValue(to, field);
  return last !== null && first <= last;
}

export function isCronExpression(text: string): boolean {
  const fields = text.split(/ +/);
  return fields.length === CRON_FIELDS.length && CRON_FIELDS.every((field, i) => (fields[i] ?? "").split(",").every((part) => isCronPart(part, field)));
}

const IANA_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

export function isTimeZone(name: string): boolean {
  if (name.length > TIME_ZONE_MAX || !IANA_NAME.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export const cloudSchedulerBlock = defineGoogleBlock<CloudSchedulerProperties, CloudSchedulerSettings>()({
  kind: "cloudScheduler",
  provider: "gcp",
  spec: {
    label: "Cloud Scheduler",
    tech: "cron job",
    terraformType: "google_cloud_scheduler_job",
    description: "Calls the connected services on a schedule.",
    category: "messaging",
  },
  defaults,
  settings: cloudSchedulerSettings,
  nameField: "jobName",
  derivedName: { max: NAME_MAX },
  fields: {
    jobName: derivedGoogleName("the job"),
    schedule: { type: "string", hint: "Cron expression with 5 fields, for example 0 9 * * 1-5.", default: defaults.schedule },
    timeZone: { type: "string", hint: "IANA time zone, for example America/Lima.", default: defaults.timeZone },
  },
  parse: (i) => compact<CloudSchedulerProperties>({ kind: "cloudScheduler", jobName: text(i, "jobName"), schedule: text(i, "schedule"), timeZone: text(i, "timeZone") }),
  validate: (p, errors) => {
    checkName(errors, "jobName", p.jobName, lowerHyphenName(NAME_MAX));
    checkName(errors, "schedule", p.schedule, (v) => (isCronExpression(v) ? null : "Use a cron expression with 5 fields, for example 0 * * * *."));
    checkName(errors, "timeZone", p.timeZone, (v) => (isTimeZone(v) ? null : "Use an IANA time zone, for example America/Lima."));
  },
  handoff: "config",
  wiring: { targets: { cloudRun: "schedulerTarget", cloudFunctions: "schedulerTarget", pubsub: "schedulerTarget", workflows: "schedulerTarget" } },
});

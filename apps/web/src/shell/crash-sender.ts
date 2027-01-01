import { WEB_CRASH_API } from "@bifrost/shared";
import { sendWithToken } from "../http";
import { crashReportOf } from "./crash-report";

async function send(error: unknown): Promise<void> {
  await sendWithToken(WEB_CRASH_API, { method: "POST", body: JSON.stringify(crashReportOf(error)) });
}

export function reportCrash(error: unknown): void {
  const ignoreFailure = (): void => undefined;
  send(error).catch(ignoreFailure);
}

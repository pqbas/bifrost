import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const PAGE = join(import.meta.dir, "action-errors.page.tsx");
const TIMEOUT = 40_000;

type Result = Record<string, unknown> & { storage?: Record<string, string>; server?: unknown };

function loadFreshPage(scenario: string, previous: Result = {}): Result {
  const input = JSON.stringify({ storage: previous.storage, server: previous.server });
  const child = Bun.spawnSync([process.execPath, PAGE, scenario, input], {
    env: { ...process.env, NODE_ENV: "test" },
    timeout: 30_000,
  });
  const out = child.stdout.toString();
  const result = /^RESULT (.*)$/m.exec(out);
  if (!result) {
    const failure = /^FAILURE (.*)$/m.exec(out)?.[1];
    throw new Error(failure ?? `The page did not report: ${child.stderr.toString().slice(-600)}`);
  }
  return JSON.parse(result[1]!) as Result;
}

describe("a failed action is told to the person", () => {
  test(
    "when the deploy status, AWS profiles, saved keys and tools check all answer 500, each of their 4 messages is shown exactly once, without the server's raw error",
    () => {
      expect(loadFreshPage("loads")).toEqual({ status: 1, profiles: 1, keys: 1, tools: 1, rawServerErrorShown: false });
    },
    TIMEOUT,
  );

  test(
    "with the server unreachable for the run history, 'Retry' repeats the request and keeps 1 copy, and once it works the message goes (0) and the run is on screen",
    () => {
      expect(loadFreshPage("retry")).toEqual({
        appeared: 1,
        failedAgain: { requestRepeated: true, copies: 1 },
        worked: { requestRepeated: true, copies: 0, runOnScreen: true },
      });
    },
    TIMEOUT,
  );

  test(
    "when the deploy status refresh fails twice after diagram edits, its message is shown once and the region and run already on screen remain",
    () => {
      expect(loadFreshPage("refresh")).toEqual({
        statusFailedAtLeastTwice: true,
        statusMessages: 1,
        historyMessagesMatchFailure: true,
        regionStillOnScreen: true,
        runStillOnScreen: true,
      });
    },
    TIMEOUT,
  );

  test(
    "a handoff download that fails twice shows 1 announced message with keyboard-reachable 'Retry' and dismiss; dismiss removes it and a working 'Retry' downloads and removes it",
    () => {
      expect(loadFreshPage("handoff")).toEqual({
        copies: 1,
        announced: true,
        retryReachable: true,
        dismissReachable: true,
        afterDismiss: 0,
        retryDownloadsAgain: true,
        afterRetryWorks: 0,
      });
    },
    TIMEOUT,
  );

  test(
    "when the first save on leaving fails and the next works, the app saves again on its own (2 attempts), shows no message and the change is there on reopening",
    () => {
      expect(loadFreshPage("retryOnce")).toEqual({ saveAttempts: 2, saved: ["renamed-order"], messages: 0, onCanvas: true });
    },
    TIMEOUT,
  );

  test(
    "when both saves on leaving fail, a reloaded page shows the change and 'Your last change wasn't saved.' only in that project; 'Retry' saves it and the next load shows no message",
    () => {
      const left = loadFreshPage("lost");
      expect({ saveAttempts: left.attempts }).toEqual({ saveAttempts: 2 });
      const recovered = loadFreshPage("recover", left);
      const { storage, server, ...seen } = recovered;
      expect(seen).toEqual({
        reopened: { changeOnCanvas: true, messages: 1 },
        otherProject: { ownBlock: true, keptChange: false },
        retried: { messages: 0, saved: ["renamed-order"] },
      });
      expect(loadFreshPage("saved", recovered)).toEqual({ messages: 0, changeOnCanvas: true });
    },
    TIMEOUT * 2,
  );

  test(
    "leaving when the save is refused because the project has a newer version keeps both changes: the renamed block and the block added elsewhere",
    () => {
      expect(loadFreshPage("merged", loadFreshPage("conflict"))).toEqual({
        onCanvas: { kept: true, newer: true },
        saved: ["made-elsewhere", "renamed-order"],
      });
    },
    TIMEOUT * 2,
  );

  test(
    "when the live updates connection drops, no message appears, the console gets an entry without the ticket and the connection is opened again",
    () => {
      expect(loadFreshPage("live")).toEqual({ reconnected: true, consoleEntry: true, ticketInConsole: false, messages: [] });
    },
    TIMEOUT,
  );
});

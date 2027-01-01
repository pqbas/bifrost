import { afterEach, describe, expect, test } from "bun:test";
import { claimNotice, clearNotice, clearProjectNotices, noticeId, noticesSnapshot, showNotice, toasterNotices, type NoticeAction } from "../src/notices/store";

const show = (action: NoticeAction, projectId: string | null, retry = (): void => undefined): void =>
  showNotice({ id: noticeId(action, projectId), projectId, message: "Couldn't load the run history.", retry });
const shown = (projectId: string | null): string[] => toasterNotices(noticesSnapshot(), projectId).map((n) => n.id);

afterEach(() => {
  for (const { id } of noticesSnapshot().notices) clearNotice(id);
});

describe("notices", () => {
  test("the same failure appears once, in its place and with the latest retry", () => {
    const retry = (): void => undefined;
    show("handoff", "p");
    show("tools", "p");
    show("handoff", "p", retry);
    expect(shown("p")).toEqual(["handoff:p", "tools:p"]);
    expect(noticesSnapshot().notices[0]?.retry).toBe(retry);
  });

  test("a claimed notice leaves the toaster until every claim is released", () => {
    show("tools", null);
    const releases = [claimNotice("tools:home"), claimNotice("tools:home")];
    releases[0]?.();
    releases[0]?.();
    expect(shown(null)).toEqual([]);
    releases[1]?.();
    expect(shown(null)).toEqual(["tools:home"]);
  });

  test("clearing a project keeps the others, and clearing nothing changes nothing", () => {
    show("handoff", "p");
    show("handoff", "q");
    clearProjectNotices("p");
    expect([shown("p"), shown("q")]).toEqual([[], ["handoff:q"]]);
    const before = noticesSnapshot();
    clearNotice("tools:p");
    expect(noticesSnapshot()).toBe(before);
  });
});

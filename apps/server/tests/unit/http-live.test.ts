import { expect, spyOn, test } from "bun:test";
import { Hono } from "hono";
import { streamLive, type LiveSource } from "#server/http-live.js";

function connect(heartbeatMs: number, open: (wake: () => void) => LiveSource, signal = new AbortController().signal) {
  const app = new Hono();
  app.get("/", (c) => streamLive(c, { heartbeatMs, ping: ": ping\n\n", open }));
  return app.request("/", { signal });
}

async function readUntil(res: Response, needle: string): Promise<string> {
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (!text.includes(needle)) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  await reader.cancel();
  return text;
}

test("a wake-up that lands during next is not lost", async () => {
  let calls = 0;
  const res = await connect(60_000, (wake) => ({
    next: async () => {
      calls++;
      if (calls === 1) wake();
      return calls === 2 ? [{ event: "news", data: "late" }] : [];
    },
    close: () => undefined,
  }));
  expect(await readUntil(res, "late")).toBe("event: news\ndata: late\n\n");
});

test("an idle stream sends heartbeats, and leaving closes it once", async () => {
  let closes = 0;
  const res = await connect(5, () => ({ next: async () => [], close: () => closes++ }));
  expect(await readUntil(res, "ping\n\n: ping")).toContain(": ping\n\n: ping");
  await Bun.sleep(20);
  expect(closes).toBe(1);
});

const readerOf = (res: Response) => (res.body as ReadableStream<Uint8Array>).getReader();

test("the source is opened before the first read, and asked once per read", async () => {
  let opens = 0;
  let calls = 0;
  const res = await connect(1, () => (opens++, { next: async () => (calls++, [{ event: "news", data: "x" }]), close: () => undefined }));
  await Bun.sleep(10);
  expect([opens, calls]).toEqual([1, 0]);
  const reader = readerOf(res);
  await reader.read();
  await Bun.sleep(10);
  expect(calls).toBe(1);
  await reader.read();
  expect(calls).toBe(2);
  await reader.cancel();
});

test("aborting with no read waiting closes the source at once without asking it", async () => {
  const controller = new AbortController();
  let closes = 0;
  let calls = 0;
  await connect(1, () => ({ next: async () => (calls++, []), close: () => closes++ }), controller.signal);
  controller.abort();
  expect(closes).toBe(1);
  await Bun.sleep(10);
  expect([closes, calls]).toEqual([1, 0]);
});

test("aborting ends a read that is waiting", async () => {
  const controller = new AbortController();
  let closes = 0;
  const res = await connect(60_000, () => ({ next: async () => [], close: () => closes++ }), controller.signal);
  const read = readerOf(res).read();
  await Bun.sleep(5);
  controller.abort();
  expect((await read).done).toBe(true);
  expect(closes).toBe(1);
});

test("a failing source is logged and closed, and the stream ends", async () => {
  const logged = spyOn(console, "error").mockImplementation(() => undefined);
  try {
    let closes = 0;
    const failure = new Error("boom");
    const res = await connect(60_000, () => ({ next: () => Promise.reject(failure), close: () => closes++ }));
    expect((await readerOf(res).read()).done).toBe(true);
    expect(closes).toBe(1);
    expect(logged).toHaveBeenCalledWith(failure);
  } finally {
    logged.mockRestore();
  }
});

test("a request that was already aborted releases its source without asking it", async () => {
  let [opens, calls, closes] = [0, 0, 0];
  const res = await connect(5, () => (opens++, { next: async () => (calls++, []), close: () => closes++ }), AbortSignal.abort());
  expect((await readerOf(res).read()).done).toBe(true);
  expect([opens, calls, closes]).toEqual([1, 0, 1]);
});

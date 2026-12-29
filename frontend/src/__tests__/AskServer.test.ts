import { afterEach, describe, expect, it, vi } from "vitest";
import { askServer, UNREACHABLE } from "../utils/askServer";

const answer = (fetched: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(fetched));
  return askServer("/api/omr/pdf2midi", { method: "POST" });
};

describe("askServer", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says so when no server is running", async () => {
    await expect(answer(async () => new Response("", { status: 502 }))).rejects.toThrow(
      UNREACHABLE
    );
    await expect(answer(() => Promise.reject(new TypeError("Load failed")))).rejects.toThrow(
      UNREACHABLE
    );
  });

  it("passes on the server's own explanation", async () => {
    const res = Response.json({ detail: "Audiveris is not installed." }, { status: 503 });
    await expect(answer(async () => res)).rejects.toThrow("Audiveris is not installed.");
  });

  it("gives the answer when all is well", async () => {
    expect(await (await answer(async () => new Response("ok"))).text()).toBe("ok");
  });
});

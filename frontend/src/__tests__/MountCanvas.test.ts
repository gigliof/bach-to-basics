import { afterEach, describe, expect, it, vi } from "vitest";
import { mountCanvas } from "../utils/mountCanvas";

afterEach(() => vi.unstubAllGlobals());

describe("mountCanvas", () => {
  it("never hands out a canvas that was used before", () => {
    vi.stubGlobal("document", { createElement: () => ({ style: {} }) });
    const children: unknown[] = [];
    const host = { appendChild: (c: unknown) => children.push(c) } as unknown as HTMLElement;
    const first = mountCanvas(host);
    const second = mountCanvas(host);
    expect(second).not.toBe(first);
    expect(children).toEqual([first, second]);
    expect(first.style.display).toBe("block");
  });
});

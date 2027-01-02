import { afterEach, describe, expect, it, vi } from "vitest";
import { endLoopsOnLostContexts } from "../utils/lostContext";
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

describe("a WebGL context the browser took away", () => {
  const context = (lost: boolean) => {
    const prototype = { getShaderParameter: () => (lost ? null : false) as unknown };
    endLoopsOnLostContexts([prototype, undefined]);
    endLoopsOnLostContexts([prototype]); // (once is enough)
    const gl = Object.assign(Object.create(prototype), { isContextLost: () => lost });
    return gl as WebGLRenderingContext;
  };
  /** As PixiJS does, but not for ever */
  const tryShaders = (gl: WebGLRenderingContext) => {
    for (let i = 0; i < 5000; i++) if (gl.getShaderParameter({}, 0x8b81)) return;
  };

  it("ends the loop of PixiJS, which would hang the page", () => {
    expect(() => tryShaders(context(true))).toThrow("context lost");
  });

  it("leaves shaders that don't compile on a working one alone", () => {
    expect(() => tryShaders(context(false))).not.toThrow();
  });
});

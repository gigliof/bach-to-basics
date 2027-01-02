/** Nothing asks this often in a row whether its shaders compile, but for a loop */
const ENOUGH = 1000;

/** What a WebGL context's prototype has, as far as it matters here */
interface Shaders {
  getShaderParameter: (shader: WebGLShader, name: number) => unknown;
}
const guarded = new WeakSet<Shaders>();

/**
 * PixiJS tries a shader when it starts until one compiles. On a context the
 * browser has taken away (too many tabs, a sleeping iPad) none ever does, and
 * the page would hang for good: it fails instead, and the app says so.
 */
export function endLoopsOnLostContexts(
  prototypes: (Shaders | undefined)[] = [
    globalThis.WebGLRenderingContext?.prototype,
    globalThis.WebGL2RenderingContext?.prototype,
  ]
) {
  for (const prototype of prototypes) {
    if (!prototype || guarded.has(prototype)) continue;
    guarded.add(prototype);
    const ask = prototype.getShaderParameter;
    let inVain = 0;
    prototype.getShaderParameter = function (this: WebGLRenderingContext, shader, name) {
      const answer = ask.call(this, shader, name);
      if (answer || !this.isContextLost()) inVain = 0;
      else if (++inVain >= ENOUGH) {
        inVain = 0;
        throw new Error("The browser took the graphics away (WebGL context lost)");
      }
      return answer;
    };
  }
}

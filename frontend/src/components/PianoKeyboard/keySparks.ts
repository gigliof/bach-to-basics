/** The glow and the short rays around a key that has just been struck. */
import { CanvasTexture, Group, Sprite, SpriteMaterial, SRGBColorSpace } from "three";
import { isBlackKey } from "@bach-to-basics/shared";
import { BLACK_HEIGHT, KEY, KEY_LENGTH, keyX } from "../../hands/geometry";
import { SPARKS, type KeyLook } from "./keyLights";

/** Where along a key: near the fingertip, in metres from its front edge */
const ON_WHITE = 0.03;
const ON_BLACK = 0.066;

export class KeySparks {
  readonly group = new Group();
  private readonly maps = { halo: picture(128, drawHalo), rays: picture(256, drawRays) };
  private readonly sprites = { halo: [] as Sprite[], rays: [] as Sprite[] };
  private readonly used = { halo: 0, rays: 0 };
  private readonly calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  clear() {
    this.used.halo = this.used.rays = 0;
    for (const s of this.group.children) s.visible = false;
  }

  /** `stretch`: how much longer than real the keys are drawn */
  show(midi: number, { glow, lit, age }: KeyLook, stretch: number) {
    if (this.calm.matches) return;
    const black = isBlackKey(midi);
    const put = (kind: "halo" | "rays", size: number, opacity: number) => {
      if (opacity < 0.01) return;
      const s = (this.sprites[kind][this.used[kind]++] ??= this.add(kind));
      s.visible = true;
      s.material.color.set(glow.color);
      s.material.opacity = opacity;
      s.scale.setScalar(size);
      const front = black ? ON_BLACK : ON_WHITE;
      s.position.set(
        keyX(midi),
        black ? BLACK_HEIGHT + 0.002 : 0.002,
        (KEY_LENGTH - front) * stretch - KEY_LENGTH
      );
    };
    put("halo", KEY * 3.2, lit * (0.06 + 0.45 * Math.exp(-age / 180)));
    const left = 1 - age / SPARKS;
    if (left > 0) put("rays", KEY * (1.1 + 1.5 * (1 - left ** 3)), 0.95 * left ** 1.5);
  }

  private add(kind: "halo" | "rays"): Sprite {
    const sprite = new Sprite(
      new SpriteMaterial({ map: this.maps[kind], depthTest: false, depthWrite: false })
    );
    sprite.renderOrder = 0.5; // over the keys, under the hands
    this.group.add(sprite);
    return sprite;
  }

  dispose() {
    for (const s of [...this.sprites.halo, ...this.sprites.rays]) s.material.dispose();
    this.maps.halo.dispose();
    this.maps.rays.dispose();
  }
}

/** A white picture, coloured when it's shown */
function picture(size: number, draw: (g: CanvasRenderingContext2D, half: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size / 2);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

function drawHalo(g: CanvasRenderingContext2D, half: number) {
  const light = g.createRadialGradient(half, half, 0, half, half, half);
  light.addColorStop(0, "rgba(255,255,255,1)");
  light.addColorStop(0.4, "rgba(255,255,255,0.45)");
  light.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = light;
  g.fillRect(0, 0, half * 2, half * 2);
}

function drawRays(g: CanvasRenderingContext2D, half: number) {
  g.translate(half, half);
  g.strokeStyle = "#ffffff";
  g.lineCap = "round";
  g.lineWidth = half * 0.07;
  for (let i = 0; i < 10; i++) {
    g.rotate(Math.PI / 5);
    g.beginPath();
    g.moveTo(0, half * 0.56);
    g.lineTo(0, half * (i % 2 ? 0.78 : 0.9));
    g.stroke();
  }
}

import { KEY_LOOKS, type PianoTheme as Theme } from "./keyLooks";
/**
 * The 88 keys of the 3D keyboard, drawn like the flat one (PianoKeyboard): the
 * same colours, gradients, rounded corners and glow, on real keys that go down.
 */
import { UI_FONT, UI_FONT_SCALE } from "../../utils/uiFont";
import {
  CanvasTexture,
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  BoxGeometry,
  Shape,
  SRGBColorSpace,
} from "three";
import { isBlackKey } from "@bach-to-basics/shared";
import {
  BLACK_HEIGHT,
  BLACK_LENGTH,
  DIP,
  KEY,
  KEY_LENGTH,
  MIDI_MAX,
  MIDI_MIN,
  WHITE_KEYS,
  keyX,
} from "../../hands/geometry";
import { hexToNum, lighten } from "../../utils/colorUtils";
import { textColorOn } from "../../utils/sheetNoteLabels";

const WHITE_WIDTH = KEY - 0.0007;
const BLACK_WIDTH = KEY * 0.58;
/** Room around a badge's circle for its white ring */
const BADGE_MARGIN = 1.2;

/** Text near the front edge of a key: its note name, and a finger badge above it */
export interface KeyFace {
  label: string;
  badge: { text: string; color: string } | null;
}

/** How a key is lit: pressed ("on"), or only pointed at ("hint") */
export interface KeyGlow {
  color: string;
  kind: "on" | "hint";
  /** The player holds it down, whatever the hands do */
  byPlayer?: boolean;
}

interface KeyText {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  drawn: string;
}

interface Key {
  /** Turns around the back edge */
  hinge: Group;
  top: MeshLambertMaterial;
  /** Its lit picture, how much of it shows, and the flash of being struck */
  light: { litMap: { value: CanvasTexture }; lit: { value: number }; flash: { value: number } };
  black: boolean;
  label: KeyText | null;
  badge: KeyText | null;
  /** What the badge shows */
  cue: KeyFace["badge"];
}

const css = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** The top of a key, from its back edge (top of the picture) to the front */
function drawKey(black: boolean, theme: Theme, glow: KeyGlow | null): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 64);
  const h = (canvas.height = Math.round(
    (w * (black ? BLACK_LENGTH : KEY_LENGTH)) / (black ? BLACK_WIDTH : WHITE_WIDTH)
  ));
  const g = canvas.getContext("2d")!;
  /** One pixel of the flat keyboard, where a white key is about 23 wide */
  const px = w / (black ? 13 : 22.5);
  const fill = (stops: [number, string][], sideways = false) => {
    const gradient = g.createLinearGradient(0, 0, sideways ? w : 0, sideways ? 0 : h);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
  };
  const block = (color: string, x: number, y: number, width: number, height: number) => {
    g.fillStyle = color;
    g.fillRect(x, y, width, height);
  };
  const on = glow?.kind === "on" ? glow.color : null;

  if (on) {
    const base = hexToNum(on);
    if (black) {
      fill([
        [0, css(lighten(base, 0.6))],
        [0.5, on],
        [1, css(lighten(base, 1.5))],
      ]);
      block("rgba(255,255,255,0.28)", px, px, w - 2 * px, h * 0.05);
    } else {
      fill([
        [0, "#050508"],
        [0.12, css(lighten(base, 0.58))],
        [0.22, on],
        [0.83, on],
        [1, css(lighten(base, 1.45))],
      ]);
      block("rgba(0,0,0,0.1)", 0, h * 0.08, 2 * px, h * 0.92);
      block("rgba(0,0,0,0.1)", w - 2 * px, h * 0.08, 2 * px, h * 0.92);
    }
  } else if (black) {
    fill([
      [0, KEY_LOOKS[theme].sharp[0]],
      [0.18, KEY_LOOKS[theme].sharp[1]],
      [0.82, KEY_LOOKS[theme].sharp[2]],
      [1, KEY_LOOKS[theme].sharp[3]],
    ]);
    block("rgba(0,0,0,0.35)", 0, 0, px, h);
    block("rgba(0,0,0,0.35)", w - px, 0, px, h);
  } else {
    const [top, middle, front] = KEY_LOOKS[theme].natural;
    fill([
      [0, top],
      [0.07, middle],
      [0.88, middle],
      [1, front],
    ]);
    fill(
      [
        [0, "rgba(0,0,0,0.10)"],
        [0.16, "rgba(0,0,0,0)"],
        [0.84, "rgba(0,0,0,0)"],
        [1, "rgba(0,0,0,0.10)"],
      ],
      true
    );
  }
  if (glow?.kind === "hint") {
    g.globalAlpha = black ? 0.6 : 0.45;
    block(glow.color, 0, 0, w, h);
    g.globalAlpha = 0.95;
    g.strokeStyle = glow.color;
    g.lineWidth = 4 * px;
    g.strokeRect(0, 0, w, h);
    g.globalAlpha = 1;
  }
  if (!black && !on) {
    g.strokeStyle = KEY_LOOKS[theme].border;
    g.lineWidth = 1.4 * px;
    g.beginPath();
    g.roundRect(0, 0, w, h, [0, 0, 4 * px, 4 * px]);
    g.stroke();
  }
  return canvas;
}

/** A key with its top at y = 0, its back edge at z = 0 and rounded front corners */
function keyGeometry(width: number, length: number, height: number, radius: number) {
  const half = width / 2;
  const shape = new Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(half, 0);
  shape.lineTo(half, -length + radius);
  shape.quadraticCurveTo(half, -length, half - radius, -length);
  shape.lineTo(-half + radius, -length);
  shape.quadraticCurveTo(-half, -length, -half, -length + radius);
  shape.closePath();
  const geometry = new ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 4,
  });
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, position.getX(i) / width + 0.5, 1 + position.getY(i) / length);
  // From drawn flat (y back, z up) to lying down
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -height, 0);
  return geometry;
}

export class KeyboardMesh {
  readonly group = new Group();
  private readonly keys = new Map<number, Key>();
  private readonly disposables: { dispose(): void }[] = [];
  /** Drawn tops, by key kind and glow */
  private readonly tops = new Map<string, CanvasTexture>();
  private theme: Theme = "white";
  private shortened = 1;
  private keyPixels = 23;
  private readonly sides = {
    white: new MeshLambertMaterial({ color: KEY_LOOKS.white.natural[2] }),
    black: new MeshLambertMaterial({ color: KEY_LOOKS.white.sharpSide }),
  };

  constructor() {
    const shapes = {
      white: keyGeometry(WHITE_WIDTH, KEY_LENGTH, 0.02, 0.0028),
      black: keyGeometry(BLACK_WIDTH, BLACK_LENGTH, 0.022, 0.0016),
    };
    this.disposables.push(shapes.white, shapes.black, this.sides.white, this.sides.black);
    for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
      const black = isBlackKey(midi);
      const kind = black ? "black" : "white";
      const top = new MeshLambertMaterial({ map: this.topFor(black, null) });
      const light = {
        litMap: { value: this.topFor(black, null) },
        lit: { value: 0 },
        flash: { value: 0 },
      };
      top.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, light);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            "#include <common>",
            "#include <common>\nuniform sampler2D litMap;\nuniform float lit;\nuniform float flash;"
          )
          .replace(
            "#include <map_fragment>",
            "diffuseColor *= mix(texture2D(map, vMapUv), texture2D(litMap, vMapUv), lit);"
          )
          .replace(
            "#include <emissivemap_fragment>",
            "totalEmissiveRadiance += (texture2D(litMap, vMapUv).rgb * 0.55 + 0.12) * flash;"
          );
      };
      const mesh = new Mesh(shapes[kind], [top, this.sides[kind]]);
      mesh.position.y = black ? BLACK_HEIGHT : 0;
      mesh.receiveShadow = true;
      mesh.castShadow = black;
      const hinge = new Group();
      hinge.position.set(keyX(midi), 0, -KEY_LENGTH);
      hinge.add(mesh);
      this.group.add(hinge);
      this.keys.set(midi, { hinge, top, light, black, label: null, badge: null, cue: null });
      this.disposables.push(top);
    }
    // The dark keybed that shows between the keys
    const bed = new Mesh(
      new BoxGeometry(WHITE_KEYS * KEY, 0.004, KEY_LENGTH),
      new MeshBasicMaterial({ color: "#0d0d10" })
    );
    bed.position.set((WHITE_KEYS * KEY) / 2, -0.0165, -KEY_LENGTH / 2 - 0.001);
    this.group.add(bed);
    this.disposables.push(bed.geometry, bed.material);
  }

  private topFor(black: boolean, glow: KeyGlow | null): CanvasTexture {
    const id = `${black ? "black" : ""}${this.theme}|${glow ? glow.kind + glow.color : ""}`;
    let texture = this.tops.get(id);
    if (!texture) {
      texture = new CanvasTexture(drawKey(black, this.theme, glow));
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      this.tops.set(id, texture);
    }
    return texture;
  }

  setTheme(theme: Theme) {
    this.theme = theme;
    this.sides.white.color = new Color(KEY_LOOKS[theme].natural[2]);
    this.sides.black.color = new Color(KEY_LOOKS[theme].sharpSide);
    for (const key of this.keys.values()) if (key.label) key.label.drawn = "";
  }

  /**
   * `travel`: 0 up, 1 all the way down. `lit`: how much of the glow shows, and
   * `flash` how much brighter it is for having just been struck (0 to 1).
   */
  set(midi: number, travel: number, glow: KeyGlow | null, lit = 1, flash = 0) {
    const key = this.keys.get(midi);
    if (!key) return;
    key.hinge.rotation.x = Math.asin((DIP * travel) / KEY_LENGTH);
    key.top.map = this.topFor(key.black, null);
    if (glow) key.light.litMap.value = this.topFor(key.black, glow);
    key.light.lit.value = glow ? lit : 0;
    key.light.flash.value = glow ? flash : 0;
  }

  setFace(midi: number, face: KeyFace) {
    const key = this.keys.get(midi);
    if (!key) return;
    const { label, badge } = face;
    if (label || key.label)
      this.write((key.label ??= this.addText(key, 0.6)), label, (g, w, h) => {
        g.fillStyle = key.black ? KEY_LOOKS[this.theme].sharpLabel : KEY_LOOKS[this.theme].label;
        g.font = `600 ${w * (key.black ? 0.55 : 0.42) * UI_FONT_SCALE}px ${UI_FONT}`;
        g.fillText(label, w / 2, h / 2);
      });
    key.cue = badge;
    if (badge && !key.badge) key.badge = this.addText(key, 1);
    this.drawBadge(key);
    this.placeTexts(key);
  }

  /** Across, in pixels on the screen: the same as on the flat keyboard */
  private badgePixels(black: boolean) {
    return black ? Math.min(this.keyPixels * 0.58 * 0.95, 20) : Math.min(this.keyPixels * 0.8, 24);
  }

  private drawBadge({ black, badge, cue }: Key) {
    if (!badge) return;
    // The ring and the smallest digits have a fixed size on the screen
    const size = Math.round(this.badgePixels(black));
    this.write(badge, cue ? `${cue.text}${cue.color}${size}` : "", (g, w) => {
      const px = w / BADGE_MARGIN / size;
      g.fillStyle = cue!.color;
      g.strokeStyle = "rgba(255,255,255,0.9)";
      g.lineWidth = 1.5 * px;
      g.beginPath();
      g.arc(w / 2, w / 2, (size / 2) * px, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = textColorOn(cue!.color);
      g.font = `700 ${Math.max(8, size * 0.62) * px * UI_FONT_SCALE}px ${UI_FONT}`;
      g.fillText(cue!.text, w / 2, w * 0.52);
    });
  }

  /** Draw a text again if it changed; an empty one is hidden */
  private write(
    text: KeyText,
    content: string,
    draw: (g: CanvasRenderingContext2D, w: number, h: number) => void
  ) {
    text.mesh.visible = !!content;
    if (!content || text.drawn === content) return;
    text.drawn = content;
    const texture = text.mesh.material.map as CanvasTexture;
    const canvas = texture.image as HTMLCanvasElement;
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.textAlign = "center";
    g.textBaseline = "middle";
    draw(g, canvas.width, canvas.height);
    texture.needsUpdate = true;
  }

  /** A see-through square, one unit wide, lying on a key; sized by placeTexts */
  private addText(key: Key, aspect: number): KeyText {
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96 * aspect;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    const mesh = new Mesh(
      new PlaneGeometry(1, aspect),
      new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = (key.black ? BLACK_HEIGHT : 0) + 0.0004;
    key.hinge.add(mesh);
    this.disposables.push(texture, mesh.geometry, mesh.material);
    return { mesh, drawn: "" };
  }

  /**
   * How the keyboard is shown: how much its length is shortened to fit, and
   * how many pixels a white key is wide. Texts keep their shape, and the same
   * sizes and places as on the flat keyboard.
   */
  setView(shortened: number, keyPixels: number) {
    if (this.shortened === shortened && this.keyPixels === keyPixels) return;
    this.shortened = shortened;
    this.keyPixels = keyPixels;
    this.group.scale.z = shortened;
    this.group.position.z = KEY_LENGTH * (shortened - 1);
    for (const key of this.keys.values()) {
      this.drawBadge(key);
      this.placeTexts(key);
    }
  }

  private placeTexts({ black, label, badge }: Key) {
    /** One pixel on the screen */
    const px = KEY / this.keyPixels;
    const width = black ? BLACK_WIDTH : KEY;
    const length = black ? BLACK_LENGTH : KEY_LENGTH;
    if (label) {
      label.mesh.scale.set(width, width / this.shortened, 1);
      const font = width * (black ? 0.55 : 0.42);
      const up = (black ? 3 : 5) * px + font * 0.55;
      label.mesh.position.z = length - up / this.shortened;
    }
    if (badge) {
      const size = this.badgePixels(black) * px;
      const drawn = size * BADGE_MARGIN;
      badge.mesh.scale.set(drawn, drawn / this.shortened, 1);
      badge.mesh.position.z = length * (black ? 0.7 : 0.65);
    }
  }

  dispose() {
    for (const d of [...this.disposables, ...this.tops.values()]) d.dispose();
  }
}

/**
 * A drawn hand: the skinned model with flat, two-tone shading, a thin ink
 * outline, and nails and knuckle creases painted by the shader.
 */
import { appFile } from "../../utils/site";
import {
  BackSide,
  Bone,
  Color,
  DetachedBindMode,
  Group,
  Matrix4,
  ShaderMaterial,
  Skeleton,
  SkinnedMesh,
  Vector2,
  Vector3,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FINGERS, JOINT_NAMES, createHand, type Side } from "../../hands/kinematics";
import { wristMatrix } from "../../hands/motion";
import type { HandFrame } from "../../hands/plan";

const VERTEX = `
#include <common>
#include <skinning_pars_vertex>
uniform float grow;
varying vec3 vNormalW;
varying vec3 vRest;
void main() {
  vRest = position;
  vec3 transformed = position;
  vec3 objectNormal = normal;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vNormalW = normalize(objectNormal);
  gl_Position = projectionMatrix * viewMatrix * vec4(transformed + vNormalW * grow, 1.0);
}`;

const FRAGMENT = `
uniform mat4 tipInverse[5];
uniform mat4 creaseInverse[5];
uniform vec3 ink;
uniform vec3 base;
uniform vec3 shade;
uniform vec3 light;
uniform float outline;
uniform vec2 fade;
varying vec3 vNormalW;
varying vec3 vRest;
void main() {
  float alpha = 1.0 - smoothstep(fade.x, fade.y, vRest.y);
  if (alpha < 0.01) discard;
  vec3 color = ink;
  if (outline < 0.5) {
    float lit = smoothstep(0.30, 0.36, dot(normalize(vNormalW), normalize(light)));
    color = mix(shade, base, lit);
    for (int i = 0; i < 5; i++) {
      float size = i == 0 ? 1.25 : (i == 4 ? 0.82 : 1.0);
      vec3 p = (tipInverse[i] * vec4(vRest, 1.0)).xyz / size;
      float nail = length(vec2(p.x / 0.0050, (p.z + 0.0005) / 0.0068));
      if (p.y > 0.0015 && nail < 1.0) {
        vec3 pink = mix(vec3(0.93, 0.70, 0.62), vec3(1.0, 0.90, 0.84), lit);
        color = mix(pink, mix(ink, color, 0.45), smoothstep(0.84, 0.92, nail));
      }
      vec3 q = (creaseInverse[i] * vec4(vRest, 1.0)).xyz / size;
      if (q.y > 0.002) {
        for (int k = 0; k < 2; k++) {
          float side = k == 0 ? -1.0 : 1.0;
          float z = q.z - (k == 0 ? -0.0012 : 0.0016) - q.x * q.x * 45.0 * side;
          float line = (1.0 - smoothstep(0.00022, 0.00055, abs(z)))
            * (1.0 - smoothstep(0.0025, 0.0045, abs(q.x)));
          color = mix(color, mix(ink, color, 0.5), line);
        }
      }
    }
  }
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

export class HandMesh {
  readonly group = new Group();
  private readonly hand;
  private readonly bones: Bone[];
  private readonly materials: ShaderMaterial[];
  private readonly source: SkinnedMesh;

  static async load(side: Side): Promise<HandMesh> {
    const gltf = await new GLTFLoader().loadAsync(appFile(`hands/${side}.glb`));
    let mesh: SkinnedMesh | null = null;
    gltf.scene.traverse((o: Object3D) => {
      if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
    });
    if (!mesh) throw new Error(`No hand in ${side}.glb`);
    return new HandMesh(side, mesh);
  }

  private constructor(side: Side, source: SkinnedMesh) {
    this.source = source;
    this.hand = createHand(side);
    this.bones = source.skeleton.bones.map((b) => {
      const bone = new Bone();
      bone.name = b.name;
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;
      return bone;
    });
    const inverses = source.skeleton.boneInverses;
    const skeleton = new Skeleton(
      this.bones,
      inverses.map((m) => m.clone())
    );
    const inverseOf = (name: string) =>
      inverses[source.skeleton.bones.findIndex((b) => b.name === name)].clone();

    const shared = {
      tipInverse: { value: FINGERS.map((f) => inverseOf(`${JOINT_NAMES[f]}-tip`)) },
      creaseInverse: {
        value: FINGERS.map((f) =>
          inverseOf(`${JOINT_NAMES[f]}-phalanx-${f === 1 ? "distal" : "intermediate"}`)
        ),
      },
      ink: { value: new Color("#5a3a33") },
      base: { value: new Color("#f6dcc3") },
      shade: { value: new Color("#dcae96") },
      light: { value: new Vector3(-0.45, 1, 0.25) },
      // The forearm fades out below the wrist
      fade: { value: new Vector2(0.045, 0.068) },
    };
    const material = (outline: boolean) =>
      new ShaderMaterial({
        uniforms: {
          ...shared,
          outline: { value: outline ? 1 : 0 },
          grow: { value: outline ? 0.0009 : 0 },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        ...(outline ? { side: BackSide } : {}),
      });
    this.materials = [material(true), material(false)];
    this.materials.forEach((m, i) => {
      const mesh = new SkinnedMesh(source.geometry, m);
      mesh.bindMode = DetachedBindMode;
      mesh.bind(skeleton, new Matrix4());
      mesh.frustumCulled = false;
      mesh.renderOrder = i + 1;
      mesh.castShadow = i === 1;
      this.group.add(mesh);
    });
  }

  pose(frame: HandFrame) {
    const joints = this.hand.pose(wristMatrix(frame.wrist), frame.tips);
    for (const b of this.bones) {
      const m = joints.get(b.name);
      if (m) b.matrixWorld.copy(m);
    }
  }

  dispose() {
    for (const m of this.materials) m.dispose();
    this.source.geometry.dispose();
    (this.group.children[0] as SkinnedMesh).skeleton.dispose();
  }
}

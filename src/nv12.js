import * as THREE from 'three';

const vertexShader = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** RGB -> NV12 BT.709 rentang terbatas di GPU. Empat byte dikemas per piksel RGBA. */
const fragmentShader = /* glsl */ `
precision highp float;
uniform sampler2D src;
uniform ivec2 size;
uniform vec3 matte;
out vec4 result;

vec3 px(int x, int y) { // y dihitung dari atas
  vec4 c = texelFetch(src, ivec2(x, size.y - 1 - y), 0);
  return c.rgb + matte * (1.0 - c.a); // kanvas memakai alpha premultiplied
}
float luma(vec3 c) { return dot(c, vec3(0.1826, 0.6142, 0.0620)) + 16.0 / 255.0; }
vec2 chroma(int cx, int cy) {
  ivec2 p = ivec2(cx, cy) * 2;
  vec3 c = (px(p.x, p.y) + px(p.x + 1, p.y) + px(p.x, p.y + 1) + px(p.x + 1, p.y + 1)) * 0.25;
  return vec2(dot(c, vec3(-0.1006, -0.3386, 0.4392)), dot(c, vec3(0.4392, -0.3989, -0.0403))) + 128.0 / 255.0;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (p.y < size.y) {
    int x = p.x * 4;
    result = vec4(luma(px(x, p.y)), luma(px(x + 1, p.y)), luma(px(x + 2, p.y)), luma(px(x + 3, p.y)));
  } else {
    int y = p.y - size.y;
    result = vec4(chroma(p.x * 2, y), chroma(p.x * 2 + 1, y));
  }
}`;

export class Nv12Reader {
  constructor(renderer, width, height) {
    this.renderer = renderer;
    this.width = width;
    this.height = height;
    this.frame = new THREE.FramebufferTexture(width, height);
    this.frame.colorSpace = THREE.NoColorSpace;
    this.target = new THREE.WebGLRenderTarget(width / 4, (height * 3) / 2, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: `in vec3 position;\n${vertexShader}`,
      fragmentShader,
      uniforms: {
        src: { value: this.frame },
        size: { value: [width, height] },
        matte: { value: new THREE.Vector3(0, 1, 0) },
      },
      blending: THREE.NoBlending, depthTest: false, depthWrite: false,
    });
    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.camera = new THREE.Camera();
    this.buffer = new Uint8Array((width * height * 3) / 2);
    this.busy = false;
    this.disposed = false;
  }

  /** Panggil tepat setelah kanvas digambar. Mengembalikan null bila pembacaan sebelumnya belum selesai. */
  async capture() {
    if (this.busy || this.disposed) return null;
    this.busy = true;
    try {
      const r = this.renderer;
      r.copyFramebufferToTexture(this.frame);
      r.setRenderTarget(this.target);
      r.render(this.scene, this.camera);
      const pending = r.readRenderTargetPixelsAsync(this.target, 0, 0, this.target.width, this.target.height, this.buffer);
      r.setRenderTarget(null);
      await pending;
      return this.disposed ? null : this.buffer;
    } finally {
      this.busy = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.frame.dispose();
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

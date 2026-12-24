import { clamp } from '../core/physics.ts';
import { lastArrival, PLUNGE_GLSL } from './plunge.ts';

/** The real tide: the time of a free fall grows with the distance to the power 1.5. */
const TIDE = 1.5;
/**
 * It hardly draws out what is small. The far side of anything takes at least this
 * many times longer to fall than the near side, whatever its size.
 */
const DRAWN_OUT = 2.3;
const STRONGEST = 8;
const COLUMNS = 128;
const ROWS = 24;

const vertex = /* glsl */ `#version 300 es
in vec2 aPlace;
uniform vec2 uSize, uHole, uPivot, uShift;
uniform vec4 uBox;
uniform mat2 uShape;
uniform float uDistance, uTime, uTide, uShadow;
out vec2 vPlace;
out float vNear, vFall;
${PLUNGE_GLSL}
void main() {
  // Everything is in pixels, from the centre of the hole.
  vec2 p = uBox.xy + aPlace * uBox.zw;
  p = uPivot + uShape * (p - uPivot) + uShift;
  vec2 fall = plunge(max(length(p), 1.0) / uDistance, uTime, uTide, 0.42);
  float c = cos(fall.y), s = sin(fall.y);
  // The disc turns anticlockwise. What falls joins it, and its plane.
  p = mat2(c, -s, s, c) * p * fall.x;
  p.y *= mix(0.3, 1.0, smoothstep(0.12, 0.8, fall.x));
  vPlace = aPlace;
  vNear = length(p) / uShadow;
  vFall = 1.0 - smoothstep(0.7, 0.97, fall.x);
  vec2 clip = (uHole + p) / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const fragment = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uInk;
in vec2 vPlace;
in float vNear, vFall;
out vec4 color;
void main() {
  vec4 ink = texture(uInk, vPlace);
  // The tide tears matter apart and heats it, until it glows like the disc.
  float heat = vFall * (1.0 - smoothstep(1.1, 2.6, vNear));
  vec3 fire = mix(vec3(1.0, 0.78, 0.5), vec3(1.0, 0.36, 0.07), smoothstep(1.0, 2.0, vNear));
  ink.rgb = mix(ink.rgb, fire * ink.a, heat);
  // Light, unlike ink, adds up.
  ink.a *= 1.0 - 0.7 * heat;
  // Its light is stretched too, and never comes back from the horizon.
  color = ink * (1.0 - vFall * (1.0 - smoothstep(0.35, 1.05, vNear)));
}`;

export interface Strand {
  texture: WebGLTexture;
  /** Where the picture is at rest, in pixels from the hole. */
  box: readonly [x: number, y: number, width: number, height: number];
  /** From the hole to the centre of the picture. */
  distance: number;
  /** How much faster the near side falls, as an exponent of the distance. */
  tide: number;
  /** Time until all of it is gone, when its centre takes 1. */
  last: number;
}

/** How something holds on: a 2D matrix, as in CSS, around a pivot. */
export type Shape = readonly [a: number, b: number, c: number, d: number, e: number, f: number];

/** Pictures of the page that a black hole draws out into threads. */
export class Spaghetti {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #places = new Map<string, WebGLUniformLocation | null>();
  readonly #sharp: number;
  #width = 1;
  #height = 1;

  /** Returns null when there is no WebGL. */
  static create(): Spaghetti | null {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: true, depth: false });
    if (!gl) return null;
    try {
      return new Spaghetti(canvas, gl);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
    this.canvas = canvas;
    this.#gl = gl;
    this.#program = link(gl);
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL, not React
    gl.useProgram(this.#program);

    const places = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
    const order: number[] = [];
    for (let y = 0, i = 0; y <= ROWS; y++) {
      for (let x = 0; x <= COLUMNS; x++) {
        const corner = i / 2;
        places[i++] = x / COLUMNS;
        places[i++] = y / ROWS;
        if (x === COLUMNS || y === ROWS) continue;
        const below = corner + COLUMNS + 1;
        order.push(corner, below, corner + 1, corner + 1, below, below + 1);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, places, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    const place = gl.getAttribLocation(this.#program, 'aPlace');
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 2, gl.FLOAT, false, 0, 0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    this.#sharp = sharper
      ? Math.min(8, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
      : 0;
  }

  /** Takes a picture whose place is given in pixels from the hole. */
  add(picture: HTMLCanvasElement, box: Strand['box']): Strand {
    const gl = this.#gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Drawn out threads are sampled along one direction much more than the other.
    if (this.#sharp) gl.texParameterf(gl.TEXTURE_2D, 0x84fe, this.#sharp);

    const [x, y, width, height] = box;
    const distance = Math.max(1, Math.hypot(x + width / 2, y + height / 2));
    const farthest = Math.hypot(
      Math.max(Math.abs(x), Math.abs(x + width)),
      Math.max(Math.abs(y), Math.abs(y + height)),
    );
    const nearest = Math.max(
      1,
      Math.hypot(Math.max(x, -x - width, 0), Math.max(y, -y - height, 0)),
    );
    const tide = clamp(Math.log(DRAWN_OUT) / Math.log(farthest / nearest), TIDE, STRONGEST);
    return { texture, box, distance, tide, last: lastArrival((farthest * 1.02) / distance, tide) };
  }

  remove({ texture }: Strand) {
    this.#gl.deleteTexture(texture);
  }

  /** Starts a frame. The hole, and the radius of its shadow, are in pixels. */
  begin(width: number, height: number, hole: { x: number; y: number }, shadow: number) {
    const gl = this.#gl;
    const ratio = Math.min(1.5, window.devicePixelRatio);
    if (this.#width !== width || this.#height !== height) {
      this.#width = width;
      this.#height = height;
      this.canvas.width = Math.round(width * ratio);
      this.canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.#at('uSize'), width, height);
    gl.uniform2f(this.#at('uHole'), hole.x, hole.y);
    gl.uniform1f(this.#at('uShadow'), shadow);
  }

  /** `fall` goes from 0, where the picture is exactly the element, to 1. */
  draw(strand: Strand, fall: number, shape: Shape, pivot: { x: number; y: number }) {
    const gl = this.#gl;
    const [a, b, c, d, e, f] = shape;
    gl.bindTexture(gl.TEXTURE_2D, strand.texture);
    gl.uniform4f(this.#at('uBox'), ...strand.box);
    gl.uniform2f(this.#at('uPivot'), pivot.x, pivot.y);
    gl.uniformMatrix2fv(this.#at('uShape'), false, [a, b, c, d]);
    gl.uniform2f(this.#at('uShift'), e, f);
    gl.uniform1f(this.#at('uDistance'), strand.distance);
    gl.uniform1f(this.#at('uTide'), strand.tide);
    gl.uniform1f(this.#at('uTime'), fall * strand.last);
    gl.drawElements(gl.TRIANGLES, COLUMNS * ROWS * 6, gl.UNSIGNED_SHORT, 0);
  }

  dispose() {
    this.canvas.remove();
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  #at(name: string) {
    let place = this.#places.get(name);
    if (place === undefined) {
      place = this.#gl.getUniformLocation(this.#program, name);
      this.#places.set(name, place);
    }
    return place;
  }
}

function link(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('The graphics card is gone');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'The threads could not be drawn');
  }
  return program;
}

import { lastArrival, PLUNGE_GLSL, tideOf } from './plunge.ts';

/** The far side of anything takes at least this many times longer to fall than the near side. */
const DRAWN_OUT = 2.3;
const STRONGEST_TIDE = 10;
/** The grid that bends each picture. Threads curl both ways, so it is fine both ways. */
const COLUMNS = 96;
const ROWS = 48;

/** Canvas pixels for each CSS pixel: as sharp as the text that the pictures replace. */
export const pixelRatio = () => Math.min(2, window.devicePixelRatio);

const vertex = /* glsl */ `#version 300 es
in vec2 aPlace;
uniform vec2 uSize, uHole, uPivot, uShift;
uniform vec4 uBox;
uniform mat2 uShape;
uniform float uDistance, uTime, uTide, uShadow, uTilt;
out vec2 vPlace;
out float vNear, vHeat, vThin, vGone;
${PLUNGE_GLSL}
void main() {
  // Everything is in pixels, from the centre of the hole.
  vec2 p = uBox.xy + aPlace * uBox.zw;
  p = uPivot + uShape * (p - uPivot) + uShift;
  vec3 fall = plunge(max(length(p), 1.0) / uDistance, uTime, uTide, 0.42);
  // What falls joins the disc: it turns the same way, anticlockwise for an eye
  // above it, and ends in its plane, which that eye sees flattened.
  float angle = uTilt < 0.0 ? -fall.y : fall.y;
  float c = cos(angle), s = sin(angle);
  p = mat2(c, -s, s, c) * p * fall.x;
  p.y *= mix(max(abs(uTilt), 0.3), 1.0, smoothstep(0.12, 0.8, fall.x));

  vPlace = aPlace;
  vNear = length(p) / uShadow;
  // The tide heats what it draws out. Far from the hole, its own colours still show.
  vHeat = smoothstep(1.3, 5.0, fall.z) * mix(1.0, 0.55, smoothstep(1.2, 4.5, vNear));
  // The same ink over a larger area is paler.
  vThin = pow(max(fall.x * fall.z, 1.0), -0.35);
  // Nothing comes back from the horizon, not even light.
  vGone = (1.0 - smoothstep(0.7, 0.97, fall.x)) * (1.0 - smoothstep(0.35, 1.05, vNear));
  vec2 clip = (uHole + p) / uSize * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const fragment = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uInk;
in vec2 vPlace;
in float vNear, vHeat, vThin, vGone;
out vec4 color;
void main() {
  vec4 ink = texture(uInk, vPlace) * vThin;
  // It glows like the disc: orange at first, almost white near the hole.
  vec3 fire = mix(vec3(1.0, 0.8, 0.54), vec3(1.0, 0.4, 0.09), smoothstep(1.0, 4.0, vNear));
  ink.rgb = mix(ink.rgb, fire * ink.a, vHeat);
  // Light, unlike ink, adds up.
  ink.a *= 1.0 - 0.7 * vHeat;
  // Smooth edges without multisampling, which a full window at this sharpness cannot afford.
  vec2 edge = min(vPlace, 1.0 - vPlace) / max(fwidth(vPlace), 1e-6);
  color = ink * (1.0 - vGone) * clamp(min(edge.x, edge.y), 0.0, 1.0);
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

export interface View {
  /** The size of the page, in CSS pixels. */
  width: number;
  height: number;
  /** The centre of the hole on the page, and the radius of its shadow. */
  hole: { x: number; y: number };
  shadow: number;
  /** The sine of the height of the eye above the disc, negative from below. */
  tilt: number;
}

/** Pictures of the page that a black hole draws out into threads. */
export class Spaghetti {
  readonly canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #places = new Map<string, WebGLUniformLocation | null>();
  readonly #sharp: number;
  readonly #onLost: () => void;
  #width = 0;
  #height = 0;

  /**
   * Returns null when there is no WebGL. `onLost` is called if the graphics card
   * takes everything back, as phones do with pages left in the background.
   */
  static create(onLost: () => void): Spaghetti | null {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false });
    if (!gl) return null;
    try {
      return new Spaghetti(canvas, gl, onLost);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, onLost: () => void) {
    this.canvas = canvas;
    this.#gl = gl;
    this.#onLost = onLost;
    canvas.addEventListener('webglcontextlost', onLost);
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
    const nearest = Math.hypot(Math.max(x, -x - width, 0), Math.max(y, -y - height, 0));
    const tide = tideOf(Math.max(1, nearest), farthest, DRAWN_OUT, STRONGEST_TIDE);
    return { texture, box, distance, tide, last: lastArrival((farthest * 1.02) / distance, tide) };
  }

  remove({ texture }: Strand) {
    this.#gl.deleteTexture(texture);
  }

  /**
   * Draws nothing, once. Graphics cards only get ready for a program when it first
   * draws, and for a canvas when it first has a size: better now than in the middle
   * of a fall.
   */
  warm(view: View) {
    const blank = this.add(document.createElement('canvas'), [0, 0, 1, 1]);
    this.begin(view);
    this.draw(blank, 0, [1, 0, 0, 1, 0, 0], { x: 0, y: 0 });
    this.remove(blank);
    this.#gl.clear(this.#gl.COLOR_BUFFER_BIT);
  }

  /** Starts a frame, and wipes the one before. */
  begin({ width, height, hole, shadow, tilt }: View) {
    const gl = this.#gl;
    if (this.#width !== width || this.#height !== height) {
      this.#width = width;
      this.#height = height;
      this.canvas.width = Math.round(width * pixelRatio());
      this.canvas.height = Math.round(height * pixelRatio());
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.#at('uSize'), width, height);
    gl.uniform2f(this.#at('uHole'), hole.x, hole.y);
    gl.uniform1f(this.#at('uShadow'), shadow);
    gl.uniform1f(this.#at('uTilt'), tilt);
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
    this.canvas.removeEventListener('webglcontextlost', this.#onLost);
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

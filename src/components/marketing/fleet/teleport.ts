/**
 * The answered stone's way out: along a soft, uneven front the picture bends as if seen through hot air, takes
 * a bright edge, and comes apart into a fine dust of its own colours that rises, thins and is gone.
 * One small WebGL 2 context draws it, for as long as it takes. Without one the caller fades the stone instead.
 */

/** Room round the stone for its dust, in shares of its height. */
const AIR = { side: 0.9, top: 1.9, foot: 0.15 };

/** The stone's side in its texture, and the clear margin round it, px: it fills its picture, and a blur of it needs room to end in. */
const [SIDE, CLEAR] = [320, 96];

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D tex;
uniform vec4 box;    /* the stone in the canvas: left, foot, width, height, px */
uniform float front; /* how high the front stands, in stone heights */
uniform float v;     /* 1 is whole, 0 is gone */
uniform float grain; /* a grain of dust, px */
uniform float dpr;
uniform vec3 glow;
uniform vec3 pale;
out vec4 o;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return .54 * noise(p) + .29 * noise(p * 2.07 + 7.3) + .17 * noise(p * 4.21 + 3.1); }
/* The stone at a point, blurrier by the level. Past the clear margin there is nothing left to cut off. */
vec4 soft(vec2 p, float level) {
  vec2 uv = ((p - box.xy) / box.zw * ${SIDE}. + ${CLEAR}.) / ${SIDE + 2 * CLEAR}.;
  return textureLod(tex, vec2(uv.x, 1. - uv.y), level);
}
vec4 at(vec2 p) { return soft(p, max(0., log2(${SIDE}. / (box.w * dpr)) - .6)); }

void main() {
  vec2 p = gl_FragCoord.xy / dpr;
  vec2 q = p - box.xy;
  float H = box.w;
  /* How far a point is above the front: under 0 it is solid. A slow swell with a fine grain on it, never a line. */
  float d = q.y / H + (fbm(q / H * 3.4 + vec2(0., -v * 1.1)) - .5) * .42 - front;

  /* The picture, bent and split a little into its colours where the front passes. */
  float near = exp(-d * d / .011);
  vec2 bend = (vec2(fbm(q / H * 9. + v * 2.), fbm(q / H * 9. + 40. - v * 2.)) - .5) * near * H * .1;
  vec4 g = at(p + bend);
  vec4 r = at(p + bend * 1.18 + vec2(near * .7, 0.));
  vec4 b = at(p + bend * .82 - vec2(near * .7, 0.));
  float solid = 1. - smoothstep(-.045, .035, d);
  vec4 c = vec4(min(r.r, g.a), g.g, min(b.b, g.a), g.a) * solid;

  /* What has let go rises and sways, slowly at first. */
  float far = q.y / H + (noise(q / H * 1.9 + vec2(0., -v)) - .5) * .3 - front;
  float m = smoothstep(-.06, 1.5, far);
  vec2 sway = vec2(noise(q / H * 1.7 + vec2(v * 1.3, 4.)) - .85, 0.) * .9;
  vec2 lift = (vec2(sway.x, .62) + (vec2(noise(q / H * 5. + v), noise(q / H * 5. + 20. - v)) - .5) * .07) * m * H * .95;
  vec2 src = p - lift;
  float loose = 1. - solid;

  /* First as silk: the picture still, going soft and thin. */
  vec4 silk = soft(src, 1. + 4. * m);
  float thin = loose * pow(1. - clamp(max(d, 0.) / .7, 0., 1.), 1.9) * .85;
  float gl = dot(silk.rgb, vec3(.3, .59, .11));
  c += vec4(mix(silk.rgb, mix(glow, pale, gl) * (gl * 1.3 + .05 * silk.a), smoothstep(.06, .4, d)), silk.a * .4) * thin * .55;

  /* Then as dust, in two sizes. Each grain keeps the colour of the spot it left; more and more of them go out. */
  vec4 dust = vec4(0);
  for (int i = 0; i < 2; i++) {
    float size = grain * (i == 0 ? .9 : 1.7), turn = i == 0 ? .47 : 1.13;
    mat2 rot = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    vec2 cell = rot * src / size, id = floor(cell);
    vec2 off = (vec2(hash(id + 3.), hash(id + 17.)) - .5) * .62;
    float h = hash(id + 61. + float(i) * 13.);
    float grainy = 1. - smoothstep(mix(.34, .12, m), mix(.66, .4, m), length(fract(cell) - .5 - off));
    vec4 s = at((transpose(rot) * (id + .5)) * size);
    float left = (i == 0 ? .85 : .5) * (1. - m) + .05;
    float keep = smoothstep(1. - left - .08, 1. - left + .08, h);
    float lum = dot(s.rgb, vec3(.3, .59, .11));
    vec3 ember = mix(glow, pale, clamp(lum * 1.5, 0., 1.)) * (.5 + 1.5 * lum) * s.a;
    dust += vec4(mix(s.rgb * 1.25, ember, .2 + .6 * m), s.a) * grainy * keep;
  }
  c += dust * loose * smoothstep(.0, .07, d) * (1. - smoothstep(.55, 1., m));

  /* A few larger motes, out of focus. */
  vec2 big = (p - lift * 1.25) / (grain * 4.5), bi = floor(big);
  float mote = (1. - smoothstep(.08, .34, length(fract(big) - .5 - (vec2(hash(bi), hash(bi + 5.)) - .5) * .3))) * step(.68, hash(bi + 9.));
  c.rgb += pale * mote * at((bi + .5) * grain * 4.5).a * .6 * smoothstep(.02, .16, d) * (1. - smoothstep(.4, .9, m));

  /* The edge itself: thin and nearly white, stronger here and weaker there. */
  float edge = exp(-d * d / .0006) * smoothstep(.3, .75, fbm(q / H * 13. + v * 3.));
  float halo = exp(-d * d / .0065);
  c.rgb += (pale * edge * .7 + glow * halo * .35) * max(g.a * solid, silk.a * thin);

  c.a = clamp(max(c.a, max(c.r, max(c.g, c.b)) * .75), 0., 1.);
  o = c * smoothstep(0., .1, v);
}`;

/** The stone as the page shows it, its light and its shade on it, so nothing changes when the drawing takes over. */
function portrait(img: HTMLImageElement) {
  const side = SIDE;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side + 2 * CLEAR;
  const to = canvas.getContext("2d");
  if (!to) return null;
  to.translate(CLEAR, CLEAR);
  to.drawImage(img, 0, 0, side, side);
  to.globalCompositeOperation = "source-atop";
  const light = to.createRadialGradient(side * 0.32, side * 0.24, 0, side * 0.32, side * 0.24, side * 0.38);
  light.addColorStop(0, "rgb(255 240 200 / 0.55)");
  light.addColorStop(1, "rgb(255 240 200 / 0)");
  const shade = to.createRadialGradient(side * 0.4, side * 0.34, side * 0.4, side * 0.4, side * 0.34, side * 0.82);
  shade.addColorStop(0, "rgb(96 24 78 / 0)");
  shade.addColorStop(1, "rgb(96 24 78 / 0.6)");
  for (const fill of [shade, light]) {
    to.fillStyle = fill;
    to.fillRect(0, 0, side, side);
  }
  return canvas;
}

/**
 * Takes the stone apart where it lies, drawing into a canvas it puts beside it. Returns how to stop early, or
 * nothing if this browser can't, or the picture isn't there yet.
 */
export function teleport(stone: HTMLElement, { wait, last }: { wait: number; last: number }): (() => void) | undefined {
  const img = stone.querySelector("img");
  if (!img?.complete || !img.naturalWidth) return;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  const picture = portrait(img);
  if (!gl || !picture) return;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERT],
    [gl.FRAGMENT_SHADER, FRAG],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "a");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "a"), 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const way of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, way, gl.CLAMP_TO_EDGE);

  const high = stone.getBoundingClientRect().height;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.ceil(high * (1 + 2 * AIR.side) * dpr);
  canvas.height = Math.ceil(high * (1 + AIR.top + AIR.foot) * dpr);
  canvas.className = "hero-dust";
  canvas.ariaHidden = "true";
  Object.assign(canvas.style, {
    left: `${-AIR.side * 100}%`,
    top: `${-AIR.top * 100}%`,
    width: `${(1 + 2 * AIR.side) * 100}%`,
    height: `${(1 + AIR.top + AIR.foot) * 100}%`,
  });
  gl.viewport(0, 0, canvas.width, canvas.height);
  const at = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform4f(at("box"), AIR.side * high, AIR.foot * high, high, high);
  gl.uniform1f(at("grain"), Math.min(3.2, Math.max(1.5, high / 30)));
  gl.uniform1f(at("dpr"), dpr);
  gl.uniform3f(at("glow"), 1, 0.56, 0.2);
  gl.uniform3f(at("pale"), 1, 0.93, 0.78);
  const [front, whole] = [at("front"), at("v")];

  let frame = 0;
  let from: number | undefined;
  const stop = () => {
    cancelAnimationFrame(frame);
    canvas.remove();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
  const draw = (now: number) => {
    from ??= now + wait;
    const v = 1 - Math.min(1, Math.max(0, (now - from) / last));
    if (v === 0) return stop();
    gl.uniform1f(front, -0.75 + 2.05 * v);
    gl.uniform1f(whole, v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!canvas.isConnected) {
      stone.append(canvas);
      stone.dataset.gone = "";
    }
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return stop;
}

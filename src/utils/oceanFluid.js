/**
 * Interactive Ocean Fluid Simulation (WebGL2 Navier-Stokes stable fluids with Canvas2D fallback).
 * Inspired by SinalizAI's HeroFog solver, tuned for a light-blue & white fluid ocean aesthetic.
 */

const VS_QUAD = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform vec2 uTexel;
out vec2 vUv, vL, vR, vT, vB;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vL = vUv - vec2(uTexel.x, 0.0);
  vR = vUv + vec2(uTexel.x, 0.0);
  vT = vUv + vec2(0.0, uTexel.y);
  vB = vUv - vec2(0.0, uTexel.y);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

const FS_SPLAT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTarget;
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uRadius;
uniform float uAspect;
out vec4 fragColor;
void main() {
  vec2 d = vUv - uPoint;
  d.x *= uAspect;
  float splat = exp(-dot(d, d) / max(uRadius, 1e-5));
  vec3 base = texture(uTarget, vUv).xyz;
  fragColor = vec4(base + splat * uValue, 1.0);
}
`

const FS_CURL = `#version 300 es
precision highp float;
in vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVel;
out vec4 fragColor;
void main() {
  float L = texture(uVel, vL).y;
  float R = texture(uVel, vR).y;
  float T = texture(uVel, vT).x;
  float B = texture(uVel, vB).x;
  float vorticity = 0.5 * (R - L - T + B);
  fragColor = vec4(vorticity, 0.0, 0.0, 1.0);
}
`

const FS_VORTICITY = `#version 300 es
precision highp float;
in vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVel;
uniform sampler2D uCurl;
uniform float uCurlStrength;
uniform float uDt;
out vec4 fragColor;
void main() {
  float L = texture(uCurl, vL).x;
  float R = texture(uCurl, vR).x;
  float T = texture(uCurl, vT).x;
  float B = texture(uCurl, vB).x;
  float C = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 1e-4;
  force *= uCurlStrength * C;
  vec2 vel = texture(uVel, vUv).xy + force * uDt;
  fragColor = vec4(clamp(vel, -80.0, 80.0), 0.0, 1.0);
}
`

const FS_DIVERGENCE = `#version 300 es
precision highp float;
in vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uVel;
out vec4 fragColor;
void main() {
  float L = texture(uVel, vL).x;
  float R = texture(uVel, vR).x;
  float T = texture(uVel, vT).y;
  float B = texture(uVel, vB).y;
  vec2 C = texture(uVel, vUv).xy;
  if (vL.x < 0.0) L = -C.x;
  if (vR.x > 1.0) R = -C.x;
  if (vT.y > 1.0) T = -C.y;
  if (vB.y < 0.0) B = -C.y;
  fragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}
`

const FS_CLEAR = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTarget;
uniform float uValue;
out vec4 fragColor;
void main() {
  fragColor = uValue * texture(uTarget, vUv);
}
`

const FS_PRESSURE = `#version 300 es
precision highp float;
in vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
out vec4 fragColor;
void main() {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  float div = texture(uDivergence, vUv).x;
  fragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
}
`

const FS_GRAD_SUB = `#version 300 es
precision highp float;
in vec2 vUv, vL, vR, vT, vB;
uniform sampler2D uPressure;
uniform sampler2D uVel;
out vec4 fragColor;
void main() {
  float L = texture(uPressure, vL).x;
  float R = texture(uPressure, vR).x;
  float T = texture(uPressure, vT).x;
  float B = texture(uPressure, vB).x;
  vec2 vel = texture(uVel, vUv).xy - 0.5 * vec2(R - L, T - B);
  fragColor = vec4(vel, 0.0, 1.0);
}
`

const FS_ADVECT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uVel;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uDt;
uniform float uDissipation;
out vec4 fragColor;
void main() {
  vec2 coord = clamp(vUv - uDt * texture(uVel, vUv).xy * uTexel, vec2(0.001), vec2(0.999));
  vec4 res = texture(uSource, coord);
  float decay = 1.0 + uDissipation * uDt;
  fragColor = vec4(res.rgb / decay, 1.0);
}
`

const FS_COMPOSITE = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDye;
uniform sampler2D uVel;
uniform float uTime;
uniform float uAspect;
out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = vUv;
  float t = uTime;

  // Drifting sky-blue & white ocean mesh gradient
  vec3 baseTop = vec3(0.965, 0.992, 1.0);
  vec3 baseMid = vec3(0.902, 0.968, 0.996);
  vec3 baseBot = vec3(0.804, 0.937, 0.988);
  vec3 col = mix(baseBot, baseMid, smoothstep(0.0, 0.55, uv.y));
  col = mix(col, baseTop, smoothstep(0.45, 1.0, uv.y));

  vec2 b1 = vec2(0.82 + 0.04 * sin(t * 0.35), 0.78 + 0.04 * cos(t * 0.27));
  vec2 b2 = vec2(0.18 + 0.05 * cos(t * 0.29), 0.22 + 0.04 * sin(t * 0.31));
  vec2 b3 = vec2(0.52 + 0.05 * sin(t * 0.22), 0.50 + 0.05 * cos(t * 0.19));

  vec2 d1 = (uv - b1) * vec2(uAspect, 1.0);
  vec2 d2 = (uv - b2) * vec2(uAspect, 1.0);
  vec2 d3 = (uv - b3) * vec2(uAspect, 1.0);

  float w1 = exp(-dot(d1, d1) * 2.1);
  float w2 = exp(-dot(d2, d2) * 2.4);
  float w3 = exp(-dot(d3, d3) * 1.8);

  col = mix(col, vec3(0.71, 0.91, 0.99), w1 * 0.55);
  col = mix(col, vec3(0.78, 0.94, 1.00), w2 * 0.45);
  col = mix(col, vec3(1.00, 1.00, 1.00), w3 * 0.42);

  // Fluid dye (cyan, cerulean, crisp white foam)
  vec3 dye = clamp(texture(uDye, uv).rgb, 0.0, 1.3);
  float speed = length(texture(uVel, uv).xy);
  float foam = smoothstep(0.35, 1.05, dot(dye, vec3(0.35, 0.45, 0.25)) + speed * 0.025);

  vec3 waterTint = vec3(0.52, 0.85, 0.98);
  vec3 deepCyan = vec3(0.14, 0.72, 0.93);
  col = mix(col, waterTint, clamp(dye.b * 0.48, 0.0, 0.52));
  col = mix(col, deepCyan, clamp(dye.g * 0.34, 0.0, 0.36));
  col = mix(col, vec3(1.0), clamp(foam * 0.58 + dye.r * 0.22, 0.0, 0.65));

  // Subtle caustic shimmer & ultra-fine film grain
  float caustic = sin(uv.x * 11.0 + t * 0.7 + dye.g * 3.0) * cos(uv.y * 9.0 - t * 0.55 + dye.b * 3.0);
  col += vec3(0.014, 0.022, 0.028) * caustic;
  float grain = (hash12(gl_FragCoord.xy + fract(t) * 97.0) - 0.5) * 0.012;
  col += grain;

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`

function compileShader(gl, type, source) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function createProgram(gl, vsSource, fsSource) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource)
  if (!vs || !fs) return null
  const prog = gl.createProgram()
  if (!prog) return null
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog)
    return null
  }
  const uniforms = {}
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS)
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i)
    if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name)
  }
  return { prog, uniforms }
}

function createFbo(gl, w, h, internalFormat, format, type, filter) {
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null)

  const fbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fbo)
    gl.deleteTexture(tex)
    return null
  }
  return {
    tex,
    fbo,
    w,
    h,
    texelX: 1 / w,
    texelY: 1 / h,
    attach(unit) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      return unit
    },
    destroy() {
      gl.deleteFramebuffer(fbo)
      gl.deleteTexture(tex)
    },
  }
}

function createDoubleFbo(gl, w, h, internalFormat, format, type, filter) {
  let fbo1 = createFbo(gl, w, h, internalFormat, format, type, filter)
  let fbo2 = createFbo(gl, w, h, internalFormat, format, type, filter)
  if (!fbo1 || !fbo2) {
    fbo1?.destroy()
    fbo2?.destroy()
    return null
  }
  return {
    w,
    h,
    texelX: 1 / w,
    texelY: 1 / h,
    get read() {
      return fbo1
    },
    get write() {
      return fbo2
    },
    swap() {
      const tmp = fbo1
      fbo1 = fbo2
      fbo2 = tmp
    },
    destroy() {
      fbo1.destroy()
      fbo2.destroy()
    },
  }
}

function initCanvas2DFallback(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}

  const prefersReduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false

  let disposed = false
  let rafId = null
  let width = window.innerWidth
  let height = window.innerHeight
  let dpr = Math.min(window.devicePixelRatio || 1, 1.5)
  const ripples = []
  let lastPointer = null

  const resize = () => {
    width = window.innerWidth || 1
    height = window.innerHeight || 1
    dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  const drawFrame = (now) => {
    if (disposed) return
    const t = prefersReduced ? 0 : now * 0.001

    const bg = ctx.createLinearGradient(0, 0, width * 0.3, height)
    bg.addColorStop(0, '#f7fcff')
    bg.addColorStop(0.5, '#e7f6fd')
    bg.addColorStop(1, '#cdeefb')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)

    const blobs = [
      { x: 0.8 + Math.sin(t * 0.35) * 0.06, y: 0.2 + Math.cos(t * 0.28) * 0.05, r: 0.45, color: 'rgba(125, 211, 252, 0.45)' },
      { x: 0.16 + Math.cos(t * 0.27) * 0.06, y: 0.8 + Math.sin(t * 0.32) * 0.05, r: 0.42, color: 'rgba(56, 189, 248, 0.28)' },
      { x: 0.5 + Math.sin(t * 0.21) * 0.07, y: 0.48 + Math.cos(t * 0.24) * 0.06, r: 0.38, color: 'rgba(255, 255, 255, 0.72)' },
    ]

    const minDim = Math.max(width, height)
    for (const b of blobs) {
      const cx = width * b.x
      const cy = height * b.y
      const rad = minDim * b.r
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad)
      g.addColorStop(0, b.color)
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.fill()
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i]
      rp.life += 0.018
      if (rp.life >= 1) {
        ripples.splice(i, 1)
        continue
      }
      const r = 18 + rp.life * 165
      const alpha = (1 - rp.life) * 0.28
      const g = ctx.createRadialGradient(rp.x, rp.y, r * 0.2, rp.x, rp.y, r)
      g.addColorStop(0, 'rgba(255, 255, 255, 0)')
      g.addColorStop(0.65, `rgba(14, 165, 233, ${alpha.toFixed(3)})`)
      g.addColorStop(0.85, `rgba(255, 255, 255, ${(alpha * 1.1).toFixed(3)})`)
      g.addColorStop(1, 'rgba(255, 255, 255, 0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(rp.x, rp.y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    if (!prefersReduced && !document.hidden) {
      rafId = requestAnimationFrame(drawFrame)
    } else {
      rafId = null
    }
  }

  const onPointerMove = (e) => {
    if (prefersReduced) return
    if (lastPointer) {
      const dist = Math.hypot(e.clientX - lastPointer.x, e.clientY - lastPointer.y)
      if (dist < 18) return
    }
    lastPointer = { x: e.clientX, y: e.clientY }
    if (ripples.length > 26) ripples.shift()
    ripples.push({ x: e.clientX, y: e.clientY, life: 0 })
  }

  const onVisibilityChange = () => {
    if (document.hidden && rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    } else if (!document.hidden && !prefersReduced && rafId === null) {
      rafId = requestAnimationFrame(drawFrame)
    }
  }

  resize()
  window.addEventListener('resize', resize)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  document.addEventListener('visibilitychange', onVisibilityChange)
  rafId = requestAnimationFrame(drawFrame)

  return () => {
    disposed = true
    if (rafId !== null) cancelAnimationFrame(rafId)
    window.removeEventListener('resize', resize)
    window.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}

export function initOceanFluid(canvas) {
  if (!canvas) return () => {}

  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  })

  if (!gl) {
    return initCanvas2DFallback(canvas)
  }

  const extFloat = gl.getExtension('EXT_color_buffer_float')
  const extHalf = gl.getExtension('EXT_color_buffer_half_float')
  const linExt = gl.getExtension('OES_texture_float_linear') || gl.getExtension('OES_texture_half_float_linear')

  if (!extFloat && !extHalf) {
    return initCanvas2DFallback(canvas)
  }

  const texType = extHalf ? gl.HALF_FLOAT : gl.FLOAT
  const rgbaInternal = extHalf ? gl.RGBA16F : gl.RGBA32F
  const rgInternal = extHalf ? gl.RG16F : gl.RG32F
  const rInternal = extHalf ? gl.R16F : gl.R32F
  const linearFilter = linExt || extHalf ? gl.LINEAR : gl.NEAREST

  const programs = {
    splat: createProgram(gl, VS_QUAD, FS_SPLAT),
    curl: createProgram(gl, VS_QUAD, FS_CURL),
    vorticity: createProgram(gl, VS_QUAD, FS_VORTICITY),
    divergence: createProgram(gl, VS_QUAD, FS_DIVERGENCE),
    clear: createProgram(gl, VS_QUAD, FS_CLEAR),
    pressure: createProgram(gl, VS_QUAD, FS_PRESSURE),
    gradSub: createProgram(gl, VS_QUAD, FS_GRAD_SUB),
    advect: createProgram(gl, VS_QUAD, FS_ADVECT),
    composite: createProgram(gl, VS_QUAD, FS_COMPOSITE),
  }

  if (Object.values(programs).some((p) => !p)) {
    return initCanvas2DFallback(canvas)
  }

  const quadVao = gl.createVertexArray()
  const quadBuf = gl.createBuffer()
  gl.bindVertexArray(quadVao)
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)

  const blit = (targetFbo) => {
    if (targetFbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo)
      gl.viewport(0, 0, targetFbo.w, targetFbo.h)
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    }
    gl.bindVertexArray(quadVao)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  const simW = 128
  const simH = 128
  const dyeW = 512
  const dyeH = 512

  const velocity = createDoubleFbo(gl, simW, simH, rgInternal, gl.RG, texType, linearFilter)
  const dye = createDoubleFbo(gl, dyeW, dyeH, rgbaInternal, gl.RGBA, texType, linearFilter)
  const pressure = createDoubleFbo(gl, simW, simH, rInternal, gl.RED, texType, gl.NEAREST)
  const divergence = createFbo(gl, simW, simH, rInternal, gl.RED, texType, gl.NEAREST)
  const curl = createFbo(gl, simW, simH, rInternal, gl.RED, texType, gl.NEAREST)

  if (!velocity || !dye || !pressure || !divergence || !curl) {
    velocity?.destroy()
    dye?.destroy()
    pressure?.destroy()
    divergence?.destroy()
    curl?.destroy()
    gl.deleteVertexArray(quadVao)
    gl.deleteBuffer(quadBuf)
    return initCanvas2DFallback(canvas)
  }

  const prefersReduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false

  let width = window.innerWidth || 1
  let height = window.innerHeight || 1
  let dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.25 : 1.75)

  const resize = () => {
    width = window.innerWidth || 1
    height = window.innerHeight || 1
    dpr = Math.min(window.devicePixelRatio || 1, width < 768 ? 1.25 : 1.75)
    canvas.width = Math.max(1, Math.floor(width * dpr))
    canvas.height = Math.max(1, Math.floor(height * dpr))
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
  }

  const applySplat = (x, y, vx, vy, colorRgb, radius = 0.0022) => {
    const aspect = width / Math.max(1, height)

    const sp = programs.splat
    gl.useProgram(sp.prog)
    gl.uniform2f(sp.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(sp.uniforms.uTarget, velocity.read.attach(0))
    gl.uniform2f(sp.uniforms.uPoint, x, y)
    gl.uniform3f(sp.uniforms.uValue, vx, vy, 0)
    gl.uniform1f(sp.uniforms.uRadius, radius)
    gl.uniform1f(sp.uniforms.uAspect, aspect)
    blit(velocity.write)
    velocity.swap()

    gl.uniform2f(sp.uniforms.uTexel, dye.texelX, dye.texelY)
    gl.uniform1i(sp.uniforms.uTarget, dye.read.attach(0))
    gl.uniform3f(sp.uniforms.uValue, colorRgb[0], colorRgb[1], colorRgb[2])
    gl.uniform1f(sp.uniforms.uRadius, radius * 1.45)
    blit(dye.write)
    dye.swap()
  }

  const splatQueue = []
  let prevPointer = null

  const onPointerMove = (e) => {
    if (prefersReduced) return
    const nx = e.clientX / Math.max(1, width)
    const ny = 1 - e.clientY / Math.max(1, height)
    if (!prevPointer) {
      prevPointer = { x: nx, y: ny }
      return
    }
    const dx = nx - prevPointer.x
    const dy = ny - prevPointer.y
    prevPointer = { x: nx, y: ny }
    const dist = Math.hypot(dx, dy)
    if (dist < 0.0008) return

    const gain = 180
    const vx = Math.max(-18, Math.min(18, dx * gain))
    const vy = Math.max(-18, Math.min(18, dy * gain))
    const speedNorm = Math.min(1, dist * 24)
    const color = [
      0.24 + 0.35 * speedNorm,
      0.52 + 0.25 * speedNorm,
      0.72 + 0.20 * speedNorm,
    ]
    splatQueue.push({ x: nx, y: ny, vx, vy, color, radius: 0.0024 })
    if (splatQueue.length > 12) splatQueue.shift()
  }

  const onPointerLeave = () => {
    prevPointer = null
  }

  let disposed = false
  let rafId = null
  let lastTime = performance.now()
  let ambientAcc = 0

  const stepSimulation = (dt, t) => {
    if (!prefersReduced) {
      ambientAcc += dt
      if (ambientAcc > 0.14) {
        ambientAcc = 0
        const ax1 = 0.24 + 0.18 * Math.sin(t * 0.38)
        const ay1 = 0.72 + 0.14 * Math.cos(t * 0.31)
        applySplat(ax1, ay1, Math.cos(t * 0.6) * 2.2, Math.sin(t * 0.5) * 1.8, [0.16, 0.34, 0.52], 0.0055)

        const ax2 = 0.76 + 0.16 * Math.cos(t * 0.33)
        const ay2 = 0.28 + 0.15 * Math.sin(t * 0.29)
        applySplat(ax2, ay2, -Math.sin(t * 0.55) * 2.2, Math.cos(t * 0.45) * 1.8, [0.22, 0.38, 0.48], 0.0055)
      }

      while (splatQueue.length > 0) {
        const s = splatQueue.shift()
        applySplat(s.x, s.y, s.vx, s.vy, s.color, s.radius)
      }
    }

    // 1. Curl
    const curlProg = programs.curl
    gl.useProgram(curlProg.prog)
    gl.uniform2f(curlProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(curlProg.uniforms.uVel, velocity.read.attach(0))
    blit(curl)

    // 2. Vorticity confinement
    const vortProg = programs.vorticity
    gl.useProgram(vortProg.prog)
    gl.uniform2f(vortProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(vortProg.uniforms.uVel, velocity.read.attach(0))
    gl.uniform1i(vortProg.uniforms.uCurl, curl.attach(1))
    gl.uniform1f(vortProg.uniforms.uCurlStrength, 8.0)
    gl.uniform1f(vortProg.uniforms.uDt, dt)
    blit(velocity.write)
    velocity.swap()

    // 3. Divergence
    const divProg = programs.divergence
    gl.useProgram(divProg.prog)
    gl.uniform2f(divProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(divProg.uniforms.uVel, velocity.read.attach(0))
    blit(divergence)

    // 4. Pressure warm-start clear + Jacobi iterations
    const clrProg = programs.clear
    gl.useProgram(clrProg.prog)
    gl.uniform2f(clrProg.uniforms.uTexel, pressure.texelX, pressure.texelY)
    gl.uniform1i(clrProg.uniforms.uTarget, pressure.read.attach(0))
    gl.uniform1f(clrProg.uniforms.uValue, 0.78)
    blit(pressure.write)
    pressure.swap()

    const presProg = programs.pressure
    gl.useProgram(presProg.prog)
    gl.uniform2f(presProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(presProg.uniforms.uDivergence, divergence.attach(1))
    for (let i = 0; i < 14; i++) {
      gl.uniform1i(presProg.uniforms.uPressure, pressure.read.attach(0))
      blit(pressure.write)
      pressure.swap()
    }

    // 5. Gradient subtract
    const gradProg = programs.gradSub
    gl.useProgram(gradProg.prog)
    gl.uniform2f(gradProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(gradProg.uniforms.uPressure, pressure.read.attach(0))
    gl.uniform1i(gradProg.uniforms.uVel, velocity.read.attach(1))
    blit(velocity.write)
    velocity.swap()

    // 6. Advect velocity
    const advProg = programs.advect
    gl.useProgram(advProg.prog)
    gl.uniform2f(advProg.uniforms.uTexel, velocity.texelX, velocity.texelY)
    gl.uniform1i(advProg.uniforms.uVel, velocity.read.attach(0))
    gl.uniform1i(advProg.uniforms.uSource, velocity.read.attach(0))
    gl.uniform1f(advProg.uniforms.uDt, dt)
    gl.uniform1f(advProg.uniforms.uDissipation, 1.8)
    blit(velocity.write)
    velocity.swap()

    // 7. Advect dye
    gl.uniform2f(advProg.uniforms.uTexel, dye.texelX, dye.texelY)
    gl.uniform1i(advProg.uniforms.uVel, velocity.read.attach(0))
    gl.uniform1i(advProg.uniforms.uSource, dye.read.attach(1))
    gl.uniform1f(advProg.uniforms.uDissipation, 0.92)
    blit(dye.write)
    dye.swap()
  }

  const renderFrame = (now) => {
    if (disposed || document.hidden) {
      rafId = null
      return
    }
    const dt = Math.min(0.033, Math.max(0.004, (now - lastTime) * 0.001))
    lastTime = now
    const t = prefersReduced ? 0 : now * 0.001

    if (!prefersReduced) {
      stepSimulation(dt, t)
    }

    const comp = programs.composite
    gl.useProgram(comp.prog)
    gl.uniform2f(comp.uniforms.uTexel, 1 / Math.max(1, width), 1 / Math.max(1, height))
    gl.uniform1i(comp.uniforms.uDye, dye.read.attach(0))
    gl.uniform1i(comp.uniforms.uVel, velocity.read.attach(1))
    gl.uniform1f(comp.uniforms.uTime, t)
    gl.uniform1f(comp.uniforms.uAspect, width / Math.max(1, height))
    blit(null)

    if (prefersReduced) {
      rafId = null
      return
    }
    rafId = requestAnimationFrame(renderFrame)
  }

  const onVisibilityChange = () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    } else if (!prefersReduced && rafId === null) {
      lastTime = performance.now()
      rafId = requestAnimationFrame(renderFrame)
    }
  }

  resize()
  // Seed initial subtle ocean currents so the first frame already feels alive
  applySplat(0.28, 0.72, 2.4, -1.6, [0.22, 0.45, 0.65], 0.008)
  applySplat(0.75, 0.30, -2.1, 1.5, [0.20, 0.48, 0.68], 0.008)

  window.addEventListener('resize', resize)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  document.addEventListener('mouseleave', onPointerLeave)
  document.addEventListener('visibilitychange', onVisibilityChange)

  rafId = requestAnimationFrame(renderFrame)

  return () => {
    disposed = true
    if (rafId !== null) cancelAnimationFrame(rafId)
    window.removeEventListener('resize', resize)
    window.removeEventListener('pointermove', onPointerMove)
    document.removeEventListener('mouseleave', onPointerLeave)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    velocity.destroy()
    dye.destroy()
    pressure.destroy()
    divergence.destroy()
    curl.destroy()
    Object.values(programs).forEach((p) => {
      if (p) gl.deleteProgram(p.prog)
    })
    gl.deleteVertexArray(quadVao)
    gl.deleteBuffer(quadBuf)
  }
}

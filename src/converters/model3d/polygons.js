/*
 * Triangulação das faces de OBJ e PLY, que podem ter qualquer número de lados.
 * Sempre gera n - 2 triângulos usando todos os vértices: descartar um ponto alinhado
 * abriria uma fresta com a face vizinha.
 */

/** Projeta o polígono no plano em que ele tem maior área, no sentido anti-horário. */
function project(points) {
  let nx = 0, ny = 0, nz = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, y1, z1] = points[i]
    const [x2, y2, z2] = points[(i + 1) % points.length]
    nx += (y1 - y2) * (z1 + z2)
    ny += (z1 - z2) * (x1 + x2)
    nz += (x1 - x2) * (y1 + y2)
  }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz)
  if (ax >= ay && ax >= az) return points.map(([, y, z]) => (nx < 0 ? [z, y] : [y, z]))
  if (ay >= az) return points.map(([x, , z]) => (ny < 0 ? [x, z] : [z, x]))
  return points.map(([x, y]) => (nz < 0 ? [y, x] : [x, y]))
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const same = (a, b) => a[0] === b[0] && a[1] === b[1]

/** Recebe os pontos [x, y, z] do contorno e devolve trios de posições nesse contorno. */
export function triangulate(points) {
  if (points.length === 3) return [[0, 1, 2]]
  const flat = project(points)
  const ring = flat.map((_, i) => i)
  const triangles = []

  const isEar = (i) => {
    const count = ring.length
    const before = ring[(i + count - 1) % count], tip = ring[i], after = ring[(i + 1) % count]
    const [a, b, c] = [flat[before], flat[tip], flat[after]]
    if (cross(a, b, c) <= 0) return false
    return !ring.some((v) => {
      const p = flat[v]
      if (v === before || v === tip || v === after || same(p, a) || same(p, b) || same(p, c)) return false
      return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0
    })
  }

  let i = 0
  while (ring.length > 3) {
    let tries = 0
    while (tries < ring.length && !isEar(i)) {
      i = (i + 1) % ring.length
      tries++
    }
    if (tries === ring.length) {
      // Só restam pontos alinhados ou o contorno se cruza: corta o canto menos reentrante
      const turn = (k) => cross(flat[ring[(k + ring.length - 1) % ring.length]], flat[ring[k]], flat[ring[(k + 1) % ring.length]])
      i = ring.reduce((best, _, k) => (turn(k) > turn(best) ? k : best), 0)
    }
    const count = ring.length
    triangles.push([ring[(i + count - 1) % count], ring[i], ring[(i + 1) % count]])
    ring.splice(i, 1)
    // Avança um canto a cada corte, para não gerar um leque de triângulos finos
    i = (i + 1) % ring.length
  }
  triangles.push([ring[0], ring[1], ring[2]])
  return triangles
}

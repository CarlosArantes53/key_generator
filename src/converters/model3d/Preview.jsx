import { useEffect, useRef, useState } from 'react'
import {
  AmbientLight,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const NEUTRAL = new Color('#8fb4c9').toArray()

function createViewer(container) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  container.appendChild(renderer.domElement)

  const scene = new Scene()
  const camera = new PerspectiveCamera(40, 1, 0.1, 1000)
  camera.up.set(0, 0, 1)
  const light = new DirectionalLight(0xffffff, 1.9)
  light.position.set(0.6, 0.9, 1)
  camera.add(light)
  scene.add(camera, new AmbientLight(0xffffff, 0.9))

  const controls = new OrbitControls(camera, renderer.domElement)
  const render = () => renderer.render(scene, camera)
  controls.addEventListener('change', render)

  const observer = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = container
    if (!clientWidth || !clientHeight) return
    renderer.setSize(clientWidth, clientHeight)
    camera.aspect = clientWidth / clientHeight
    camera.updateProjectionMatrix()
    render()
  })
  observer.observe(container)

  let model = null
  const clear = () => {
    if (!model) return
    scene.remove(model)
    for (const mesh of model.children) {
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    model = null
  }

  return {
    clear() {
      clear()
      render()
    },
    show(parts) {
      clear()
      model = new Group()
      for (const { positions, index, colors, color } of parts) {
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(positions, 3))
        geometry.setIndex(new BufferAttribute(index, 1))
        if (colors) geometry.setAttribute('color', new BufferAttribute(colors, 3))
        const material = new MeshStandardMaterial({
          color: colors ? 0xffffff : new Color(...(color || NEUTRAL)),
          vertexColors: Boolean(colors),
          roughness: 0.75,
          flatShading: true,
          side: DoubleSide,
        })
        model.add(new Mesh(geometry, material))
      }
      scene.add(model)

      const { center, radius } = new Box3().setFromObject(model).getBoundingSphere(new Sphere())
      const reach = radius || 1
      const distance = (reach / Math.sin((camera.fov * Math.PI) / 360)) * 1.25
      camera.near = distance / 100
      camera.far = distance * 100
      camera.position.copy(center).add(new Vector3(0.55, -0.75, 0.5).normalize().multiplyScalar(distance))
      camera.updateProjectionMatrix()
      controls.target.copy(center)
      controls.update()
      render()
    },
    dispose() {
      observer.disconnect()
      controls.dispose()
      clear()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}

export default function Model3dPreview({ engine, item }) {
  const containerRef = useRef(null)
  const viewerRef = useRef(null)
  const [message, setMessage] = useState('Carregando visualização…')

  useEffect(() => {
    try {
      viewerRef.current = createViewer(containerRef.current)
    } catch {
      setMessage('A visualização precisa de WebGL, que não está disponível. A conversão funciona normalmente.')
    }
    return () => {
      viewerRef.current?.dispose()
      viewerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!viewerRef.current) return undefined
    let current = true
    setMessage('Carregando visualização…')
    engine
      .preview(item)
      .then((parts) => {
        if (!current) return
        viewerRef.current.show(parts)
        setMessage('')
      })
      .catch(() => {
        if (!current) return
        viewerRef.current.clear()
        setMessage('Não foi possível mostrar este modelo.')
      })
    return () => {
      current = false
    }
  }, [engine, item.id, item.options])

  return (
    <div className="fc-viewer">
      <div
        ref={containerRef}
        className="fc-viewer-canvas"
        role="img"
        aria-label={`Visualização 3D de ${item.file.name}`}
      />
      {message ? (
        <p className="fc-viewer-message">{message}</p>
      ) : (
        <p className="fc-viewer-hint">Arraste para girar · role para aproximar</p>
      )}
    </div>
  )
}

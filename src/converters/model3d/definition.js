const MESH_WITHOUT_UNIT = { unit: 'mm', up: 'z' }
const CAD = { quality: 'standard' }

export default {
  id: 'model3d',
  label: 'Modelos 3D',
  icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z M4 7.5l8 4.5 8-4.5 M12 12v9',
  inputs: {
    stl: { label: 'STL', options: MESH_WITHOUT_UNIT },
    obj: { label: 'OBJ', options: MESH_WITHOUT_UNIT },
    ply: { label: 'PLY', options: MESH_WITHOUT_UNIT },
    '3mf': { label: '3MF' },
    glb: { label: 'GLB', options: { unit: 'm' } },
    gltf: { label: 'GLTF', options: { unit: 'm' } },
    step: { label: 'STEP', options: CAD },
    stp: { label: 'STEP', options: CAD },
    iges: { label: 'IGES', options: CAD },
    igs: { label: 'IGES', options: CAD },
  },
  outputs: [
    { id: '3mf', label: '3MF', ext: '3mf', hint: 'Impressão 3D: guarda milímetros, peças, nomes e cores.' },
    { id: 'stl', label: 'STL', ext: 'stl', hint: 'O mais compatível: só a geometria, em milímetros.' },
    { id: 'obj', label: 'OBJ', ext: 'obj', hint: 'Em milímetros, com peças, nomes e cor por vértice.' },
    { id: 'ply', label: 'PLY', ext: 'ply', hint: 'Em milímetros, com cor por vértice em uma única malha.' },
    { id: 'glb', label: 'GLB', ext: 'glb', hint: 'Web e jogos: em metros, eixo Y para cima (padrão glTF).' },
  ],
  options: {
    unit: {
      label: 'Unidade de origem',
      choices: [
        ['mm', 'Milímetros'],
        ['cm', 'Centímetros'],
        ['m', 'Metros'],
        ['in', 'Polegadas'],
      ],
    },
    up: {
      label: 'Eixo para cima',
      choices: [
        ['z', 'Z (CAD, STL)'],
        ['y', 'Y (jogos)'],
      ],
    },
    quality: {
      label: 'Detalhe das curvas',
      choices: [
        ['draft', 'Rascunho'],
        ['standard', 'Padrão'],
        ['fine', 'Fino'],
      ],
    },
  },
  unsupported: {
    f3d: 'No Fusion, use Arquivo › Exportar e escolha STEP ou 3MF.',
    f3z: 'No Fusion, use Arquivo › Exportar e escolha STEP ou 3MF.',
  },
  createEngine: () => import('./engine').then((module) => module.createEngine()),
  loadPreview: () => import('./Preview'),
}

import * as THREE from 'three';

export const BLOCK_SIZE = 1;

const BLOCK_PALETTES = {
  grass: ['#4ea832', '#5cb83b', '#44942b', '#66c443'],
  dirt: ['#7c5333', '#6b4528', '#8a5e3b', '#5e3c22'],
  stone: ['#7c8288', '#6b7177', '#8c9298', '#5c6268'],
  wood: ['#6e4927', '#5c3c1e', '#7b532d', '#4f3318'],
  leaves: ['#2f7d32', '#388e3c', '#256628', '#43a047'],
};

/**
 * Genera una textura pixel-art procedural de 16x16 para mantener estética voxel
 * sin depender de archivos externos.
 * @param {string[]} palette
 * @returns {THREE.CanvasTexture}
 */
function createVoxelTexture(palette) {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const hash = Math.abs(Math.sin((px + 1) * 12.9898 + (py + 1) * 78.233) * 43758.5453);
      const colorIndex = Math.floor((hash % 1) * palette.length);
      ctx.fillStyle = palette[colorIndex];
      ctx.fillRect(px, py, 1, 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Calcula una altura determinista suave para el terreno de la isla,
 * dejando el centro plano para el punto de aparición del jugador.
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function computeTopY(x, z) {
  const dist = Math.hypot(x, z);
  if (dist < 4.5) {
    return 0;
  }
  const wave = Math.sin(x * 0.35) * 0.8 + Math.cos(z * 0.35) * 0.8;
  return Math.max(0, Math.round(wave * 0.85));
}

/**
 * Construye una isla flotante de cubos con terreno, parte inferior cónica
 * y árboles voxel, optimizada con THREE.InstancedMesh.
 * @param {THREE.Scene} scene
 */
export function createFloatingIsland(scene) {
  const group = new THREE.Group();
  group.name = 'floating-island';

  /** @type {Record<string, Array<{x: number, y: number, z: number}>>} */
  const buckets = {
    grass: [],
    dirt: [],
    stone: [],
    wood: [],
    leaves: [],
  };

  /** @type {Set<string>} */
  const blockSet = new Set();
  /** @type {Map<string, number>} */
  const surfaceMap = new Map();

  const addBlock = (type, x, y, z) => {
    const key = `${x},${y},${z}`;
    if (blockSet.has(key)) return;
    blockSet.add(key);
    buckets[type].push({ x, y, z });

    const colKey = `${x},${z}`;
    const prevTop = surfaceMap.get(colKey);
    if (prevTop === undefined || y > prevTop) {
      surfaceMap.set(colKey, y);
    }
  };

  const radius = 14;

  // Terreno principal de la isla flotante
  for (let x = -radius; x <= radius; x += 1) {
    for (let z = -radius; z <= radius; z += 1) {
      const edgeNoise = Math.sin(x * 0.45) * 1.3 + Math.cos(z * 0.45) * 1.3;
      const dist = Math.hypot(x, z);
      if (dist > radius - 1.2 + edgeNoise) {
        continue;
      }

      const topY = computeTopY(x, z);
      const depthRatio = Math.max(0, 1 - dist / (radius + 0.5));
      const bottomY = -Math.max(1, Math.round(depthRatio * 5 + Math.abs(Math.sin(x + z))));

      for (let y = bottomY; y <= topY; y += 1) {
        if (y === topY) {
          addBlock('grass', x, y, z);
        } else if (y >= topY - 2) {
          addBlock('dirt', x, y, z);
        } else {
          addBlock('stone', x, y, z);
        }
      }
    }
  }

  // Árboles voxel sencillos alrededor del claro central
  const treePositions = [
    [-7, -6],
    [8, -5],
    [-6, 8],
    [7, 7],
  ];

  for (const [tx, tz] of treePositions) {
    const baseY = surfaceMap.get(`${tx},${tz}`);
    if (baseY === undefined) continue;

    const trunkHeight = 3;
    for (let h = 1; h <= trunkHeight; h += 1) {
      addBlock('wood', tx, baseY + h, tz);
    }

    const crownCenterY = baseY + trunkHeight + 1;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dy = 0; dy <= 1; dy += 1) {
          if (dy === 1 && Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
          addBlock('leaves', tx + dx, crownCenterY + dy, tz + dz);
        }
      }
    }
    addBlock('leaves', tx, crownCenterY + 2, tz);
  }

  // Crear un InstancedMesh por cada tipo de bloque para mantener alto FPS
  const geometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
  const matrix = new THREE.Matrix4();

  for (const [type, positions] of Object.entries(buckets)) {
    if (positions.length === 0) continue;

    const texture = createVoxelTexture(BLOCK_PALETTES[type]);
    const material = new THREE.MeshLambertMaterial({ map: texture });
    const instanced = new THREE.InstancedMesh(geometry, material, positions.length);
    instanced.receiveShadow = true;
    instanced.castShadow = true;

    positions.forEach((pos, index) => {
      matrix.makeTranslation(pos.x * BLOCK_SIZE, pos.y * BLOCK_SIZE, pos.z * BLOCK_SIZE);
      instanced.setMatrixAt(index, matrix);
    });

    instanced.instanceMatrix.needsUpdate = true;
    group.add(instanced);
  }

  scene.add(group);

  const hasBlockAt = (x, y, z) => blockSet.has(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
  const getSurfaceY = (x, z) => surfaceMap.get(`${Math.round(x)},${Math.round(z)}`);

  const centerTop = getSurfaceY(0, 0) ?? 0;
  const spawnPoint = new THREE.Vector3(0, centerTop + BLOCK_SIZE * 0.5 + 1.65, 0);

  return {
    group,
    blockSet,
    blockSize: BLOCK_SIZE,
    spawnPoint,
    hasBlockAt,
    getSurfaceY,
  };
}

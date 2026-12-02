import * as THREE from 'three';

/**
 * Comerciante cúbico diurno ubicado cerca del centro de la isla.
 * Desaparece al caer la noche y permite mejorar armas durante el día.
 * @param {{ scene: THREE.Scene, island: ReturnType<import('../world/island.js').createFloatingIsland> }} config
 */
export function createMerchant({ scene, island }) {
  const group = new THREE.Group();
  const posX = 3;
  const posZ = -2;
  const surfaceY = island.getSurfaceY(posX, posZ) ?? 0;
  group.position.set(posX, surfaceY + 0.5, posZ);
  group.rotation.y = -Math.PI * 0.75;

  const cloakMat = new THREE.MeshLambertMaterial({ color: 0x1d4ed8 });
  const skinMat = new THREE.MeshLambertMaterial({ color: 0xf1c27d });
  const hatMat = new THREE.MeshLambertMaterial({ color: 0xf59e0b });
  const gemMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.05, 0.45), cloakMat);
  body.position.y = 0.525;
  body.castShadow = true;

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
  head.position.y = 1.3;
  head.castShadow = true;

  const hatBrim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.08, 0.72), hatMat);
  hatBrim.position.y = 1.56;

  const hatTop = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.42), hatMat);
  hatTop.position.y = 1.72;

  // Cristal verde flotante para identificar al comerciante a distancia
  const gem = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), gemMat);
  gem.position.y = 2.25;

  group.add(body, head, hatBrim, hatTop, gem);
  scene.add(group);

  let active = true;
  let bobTimer = 0;

  function isPlayerNear(playerPos) {
    if (!active) return false;
    const dist = Math.hypot(playerPos.x - posX, playerPos.z - posZ);
    return dist <= 3.2;
  }

  function update(delta, isNight) {
    active = !isNight;
    group.visible = active;
    if (!active) return;

    bobTimer += delta * 2.6;
    gem.position.y = 2.22 + Math.sin(bobTimer) * 0.1;
    gem.rotation.y += delta * 1.8;
  }

  return {
    update,
    isPlayerNear,
    isActive: () => active,
  };
}

import * as THREE from 'three';

const MAX_ANIMALS = 6;
const ANIMAL_MAX_HP = 50;
const WANDER_SPEED = 1.6;
const FLEE_SPEED = 3.8;

/**
 * Gestiona animales cúbicos diurnos sobre la isla y los objetos recolectables
 * (comida curativa y monedas) que sueltan al ser cazados.
 * @param {{ scene: THREE.Scene, island: ReturnType<import('../world/island.js').createFloatingIsland>, onPickup?: (drop: { food: number, coins: number }) => void }} config
 */
export function createAnimalManager({ scene, island, onPickup }) {
  const animalsGroup = new THREE.Group();
  const dropsGroup = new THREE.Group();
  scene.add(animalsGroup);
  scene.add(dropsGroup);

  /** @type {Array<{ id: number, group: THREE.Group, hitMeshes: THREE.Mesh[], hp: number, dirX: number, dirZ: number, moveTimer: number, fleeTimer: number, flashTimer: number, bodyMat: THREE.MeshLambertMaterial }>} */
  const animals = [];
  /** @type {Array<{ mesh: THREE.Mesh, baseY: number, bobPhase: number, food: number, coins: number }>} */
  const drops = [];

  let nextId = 1;
  let spawnTimer = 0.5;

  function buildAnimalMesh(entityRef) {
    const group = new THREE.Group();
    const isPig = entityRef.id % 2 === 0;
    const bodyColor = isPig ? 0xf4a29e : 0xf1f5f9;
    const accentColor = isPig ? 0xd9726c : 0x334155;

    const bodyMat = new THREE.MeshLambertMaterial({ color: bodyColor });
    const accentMat = new THREE.MeshLambertMaterial({ color: accentColor });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.9), bodyMat);
    body.position.y = 0.48;
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.45), bodyMat);
    head.position.set(0, 0.68, 0.52);
    head.castShadow = true;

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.12), accentMat);
    snout.position.set(0, 0.62, 0.78);

    const legGeo = new THREE.BoxGeometry(0.18, 0.28, 0.18);
    const legOffsets = [
      [-0.2, 0.14, 0.28],
      [0.2, 0.14, 0.28],
      [-0.2, 0.14, -0.28],
      [0.2, 0.14, -0.28],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const leg = new THREE.Mesh(legGeo, accentMat);
      leg.position.set(lx, ly, lz);
      group.add(leg);
    }

    body.userData.entity = entityRef;
    head.userData.entity = entityRef;

    group.add(body, head, snout);
    return { group, hitMeshes: [body, head], bodyMat };
  }

  function findValidSpot() {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 4 + Math.random() * 7.5;
      const gx = Math.round(Math.cos(angle) * dist);
      const gz = Math.round(Math.sin(angle) * dist);
      const surfaceY = island.getSurfaceY(gx, gz);
      if (surfaceY !== undefined && !island.hasBlockAt(gx, surfaceY + 1, gz)) {
        return { x: gx, y: surfaceY + 0.5, z: gz };
      }
    }
    return null;
  }

  function spawnAnimal() {
    const spot = findValidSpot();
    if (!spot) return;

    const entity = {
      kind: 'animal',
      id: nextId++,
      hp: ANIMAL_MAX_HP,
      dirX: 0,
      dirZ: 1,
      moveTimer: 0,
      fleeTimer: 0,
      flashTimer: 0,
      group: null,
      hitMeshes: [],
      bodyMat: null,
      baseColor: 0,
    };

    const built = buildAnimalMesh(entity);
    entity.group = built.group;
    entity.hitMeshes = built.hitMeshes;
    entity.bodyMat = built.bodyMat;
    entity.baseColor = built.bodyMat.color.getHex();
    entity.group.position.set(spot.x, spot.y, spot.z);

    pickNewDirection(entity);
    animalsGroup.add(entity.group);
    animals.push(entity);
  }

  function pickNewDirection(animal) {
    const angle = Math.random() * Math.PI * 2;
    animal.dirX = Math.cos(angle);
    animal.dirZ = Math.sin(angle);
    animal.moveTimer = 1.5 + Math.random() * 2.5;
  }

  function spawnDrop(pos) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.38, 0.38),
      new THREE.MeshLambertMaterial({ color: 0xf97316, emissive: 0x7c2d12, emissiveIntensity: 0.45 })
    );
    mesh.position.set(pos.x, pos.y + 0.45, pos.z);
    dropsGroup.add(mesh);
    drops.push({
      mesh,
      baseY: pos.y + 0.45,
      bobPhase: Math.random() * Math.PI * 2,
      food: 1,
      coins: 4,
    });
  }

  function damageAnimal(entity, amount, attackerPos) {
    const index = animals.indexOf(entity);
    if (index === -1) return;

    entity.hp -= amount;
    entity.flashTimer = 0.14;
    entity.bodyMat.color.setHex(0xff4d4d);

    // Huir en dirección contraria al jugador
    if (attackerPos) {
      const dx = entity.group.position.x - attackerPos.x;
      const dz = entity.group.position.z - attackerPos.z;
      const len = Math.hypot(dx, dz) || 1;
      entity.dirX = dx / len;
      entity.dirZ = dz / len;
      entity.fleeTimer = 2.4;
    }

    if (entity.hp <= 0) {
      spawnDrop(entity.group.position);
      animalsGroup.remove(entity.group);
      animals.splice(index, 1);
    }
  }

  function clearAnimalsOnly() {
    for (const animal of animals) {
      animalsGroup.remove(animal.group);
    }
    animals.length = 0;
  }

  function reset() {
    clearAnimalsOnly();
    for (const drop of drops) {
      dropsGroup.remove(drop.mesh);
      drop.mesh.material.dispose();
    }
    drops.length = 0;
    spawnTimer = 0.4;
  }

  function getTargetMeshes() {
    const targets = [];
    for (const animal of animals) {
      targets.push(...animal.hitMeshes);
    }
    return targets;
  }

  /**
   * Actualiza animales diurnos y recolección de objetos cercanos al jugador.
   * @param {number} delta
   * @param {boolean} isNight
   * @param {THREE.Vector3} playerPos
   */
  function update(delta, isNight, playerPos) {
    // Los animales solo permanecen activos durante el día
    if (isNight) {
      if (animals.length > 0) {
        clearAnimalsOnly();
      }
    } else {
      spawnTimer -= delta;
      if (spawnTimer <= 0 && animals.length < MAX_ANIMALS) {
        spawnAnimal();
        spawnTimer = 2.8;
      }
    }

    for (const animal of animals) {
      if (animal.flashTimer > 0) {
        animal.flashTimer -= delta;
        if (animal.flashTimer <= 0) {
          animal.bodyMat.color.setHex(animal.baseColor);
        }
      }

      if (animal.fleeTimer > 0) {
        animal.fleeTimer -= delta;
      } else {
        animal.moveTimer -= delta;
        if (animal.moveTimer <= 0) {
          pickNewDirection(animal);
        }
      }

      const speed = animal.fleeTimer > 0 ? FLEE_SPEED : WANDER_SPEED;
      const nextX = animal.group.position.x + animal.dirX * speed * delta;
      const nextZ = animal.group.position.z + animal.dirZ * speed * delta;

      const surfaceY = island.getSurfaceY(nextX, nextZ);
      const blocked = surfaceY === undefined || island.hasBlockAt(nextX, surfaceY + 1, nextZ);

      if (blocked) {
        pickNewDirection(animal);
      } else {
        animal.group.position.x = nextX;
        animal.group.position.z = nextZ;
        animal.group.position.y = surfaceY + 0.5;
        animal.group.rotation.y = Math.atan2(animal.dirX, animal.dirZ);
      }
    }

    // Animar y recoger drops cercanos
    for (let i = drops.length - 1; i >= 0; i -= 1) {
      const drop = drops[i];
      drop.bobPhase += delta * 3.5;
      drop.mesh.position.y = drop.baseY + Math.sin(drop.bobPhase) * 0.1;
      drop.mesh.rotation.y += delta * 2.2;

      const dist = Math.hypot(
        drop.mesh.position.x - playerPos.x,
        drop.mesh.position.z - playerPos.z
      );

      if (dist < 1.65) {
        if (typeof onPickup === 'function') {
          onPickup({ food: drop.food, coins: drop.coins });
        }
        dropsGroup.remove(drop.mesh);
        drop.mesh.material.dispose();
        drops.splice(i, 1);
      }
    }
  }

  return {
    update,
    damageAnimal,
    getTargetMeshes,
    reset,
  };
}

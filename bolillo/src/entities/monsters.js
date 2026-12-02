import * as THREE from 'three';

/**
 * Calcula los parámetros de dificultad progresiva para cada noche (1 al 10),
 * escalando hasta un nivel casi imposible en la Noche 10.
 * @param {number} nightLevel
 */
export function getNightDifficulty(nightLevel) {
  const n = Math.max(1, Math.min(10, nightLevel));
  const t = (n - 1) / 9; // 0.0 en Noche 1 -> 1.0 en Noche 10

  return {
    maxAlive: Math.round(3 + t * 15),
    spawnInterval: Number((4.2 - t * 3.35).toFixed(2)),
    baseHp: Math.round(45 + Math.pow(t, 1.35) * 185),
    baseSpeed: Number((2.35 + t * 3.05).toFixed(2)),
    baseDamage: Math.round(8 + Math.pow(t, 1.25) * 22),
    attackCooldown: Number((1.2 - t * 0.6).toFixed(2)),
    coinsReward: Math.round(6 + t * 14),
  };
}

const VARIANT_STYLES = {
  walker: {
    bodyColor: 0x3f6212,
    headColor: 0x4d7c0f,
    eyeColor: 0xff2a2a,
    scale: 1,
    hpMult: 1,
    speedMult: 1,
    damageMult: 1,
    coinMult: 1,
  },
  stalker: {
    bodyColor: 0x7f1d1d,
    headColor: 0x991b1b,
    eyeColor: 0xfef08a,
    scale: 0.9,
    hpMult: 0.78,
    speedMult: 1.32,
    damageMult: 0.95,
    coinMult: 1.25,
  },
  colossus: {
    bodyColor: 0x312e81,
    headColor: 0x1e1b4b,
    eyeColor: 0x38bdf8,
    scale: 1.32,
    hpMult: 1.85,
    speedMult: 0.82,
    damageMult: 1.45,
    coinMult: 1.8,
  },
};

/**
 * Gestiona la aparición, persecución, ataque cuerpo a cuerpo y eliminación
 * de monstruos cúbicos durante las noches 1 a 10.
 * @param {{ scene: THREE.Scene, island: ReturnType<import('../world/island.js').createFloatingIsland>, onAttackPlayer?: (damage: number) => void, onKill?: (reward: { coins: number }) => void }} config
 */
export function createMonsterManager({ scene, island, onAttackPlayer, onKill }) {
  const monstersGroup = new THREE.Group();
  scene.add(monstersGroup);

  /** @type {Array<any>} */
  const monsters = [];
  let spawnTimer = 1.0;

  function pickVariant(nightLevel) {
    const roll = Math.random();
    if (nightLevel >= 6 && roll < 0.28) return 'colossus';
    if (nightLevel >= 3 && roll < 0.58) return 'stalker';
    return 'walker';
  }

  function buildMonsterMesh(entityRef, variantKey) {
    const style = VARIANT_STYLES[variantKey];
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshLambertMaterial({ color: style.bodyColor });
    const headMat = new THREE.MeshLambertMaterial({ color: style.headColor });
    const eyeMat = new THREE.MeshBasicMaterial({ color: style.eyeColor });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.95, 0.44), bodyMat);
    body.position.y = 0.65;
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.48, 0.48), headMat);
    head.position.y = 1.38;
    head.castShadow = true;

    const eyeGeo = new THREE.BoxGeometry(0.1, 0.08, 0.06);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.11, 1.42, 0.24);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.11, 1.42, 0.24);

    const armGeo = new THREE.BoxGeometry(0.2, 0.22, 0.62);
    const leftArm = new THREE.Mesh(armGeo, headMat);
    leftArm.position.set(-0.44, 0.95, 0.25);
    const rightArm = new THREE.Mesh(armGeo, headMat);
    rightArm.position.set(0.44, 0.95, 0.25);

    body.userData.entity = entityRef;
    head.userData.entity = entityRef;
    leftArm.userData.entity = entityRef;
    rightArm.userData.entity = entityRef;

    group.add(body, head, leftEye, rightEye, leftArm, rightArm);
    group.scale.setScalar(style.scale);

    return {
      group,
      hitMeshes: [body, head, leftArm, rightArm],
      bodyMat,
      headMat,
      baseBodyColor: style.bodyColor,
      baseHeadColor: style.headColor,
    };
  }

  function findSpawnSpot(playerPos) {
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 7.5 + Math.random() * 5;
      const gx = Math.round(Math.cos(angle) * dist);
      const gz = Math.round(Math.sin(angle) * dist);

      const distToPlayer = Math.hypot(gx - playerPos.x, gz - playerPos.z);
      if (distToPlayer < 4.5) continue;

      const surfaceY = island.getSurfaceY(gx, gz);
      if (surfaceY !== undefined && !island.hasBlockAt(gx, surfaceY + 1, gz)) {
        return { x: gx, y: surfaceY + 0.5, z: gz };
      }
    }
    return null;
  }

  function spawnMonster(nightLevel, playerPos) {
    const spot = findSpawnSpot(playerPos);
    if (!spot) return;

    const diff = getNightDifficulty(nightLevel);
    const variant = pickVariant(nightLevel);
    const style = VARIANT_STYLES[variant];

    const entity = {
      kind: 'monster',
      hp: Math.round(diff.baseHp * style.hpMult),
      speed: diff.baseSpeed * style.speedMult,
      damage: Math.round(diff.baseDamage * style.damageMult),
      attackCooldown: diff.attackCooldown,
      attackTimer: 0.4,
      coinsReward: Math.round(diff.coinsReward * style.coinMult),
      flashTimer: 0,
      knockX: 0,
      knockZ: 0,
      group: null,
      hitMeshes: [],
      bodyMat: null,
      headMat: null,
      baseBodyColor: 0,
      baseHeadColor: 0,
    };

    const built = buildMonsterMesh(entity, variant);
    Object.assign(entity, built);
    entity.group.position.set(spot.x, spot.y, spot.z);

    monstersGroup.add(entity.group);
    monsters.push(entity);
  }

  function damageMonster(entity, amount, attackerPos) {
    const index = monsters.indexOf(entity);
    if (index === -1) return;

    entity.hp -= amount;
    entity.flashTimer = 0.14;
    entity.bodyMat.color.setHex(0xffffff);
    entity.headMat.color.setHex(0xff4d4d);

    if (attackerPos) {
      const dx = entity.group.position.x - attackerPos.x;
      const dz = entity.group.position.z - attackerPos.z;
      const len = Math.hypot(dx, dz) || 1;
      entity.knockX = (dx / len) * 4.5;
      entity.knockZ = (dz / len) * 4.5;
    }

    if (entity.hp <= 0) {
      if (typeof onKill === 'function') {
        onKill({ coins: entity.coinsReward });
      }
      monstersGroup.remove(entity.group);
      monsters.splice(index, 1);
    }
  }

  function reset() {
    for (const m of monsters) {
      monstersGroup.remove(m.group);
    }
    monsters.length = 0;
    spawnTimer = 1.0;
  }

  function getTargetMeshes() {
    const targets = [];
    for (const m of monsters) {
      targets.push(...m.hitMeshes);
    }
    return targets;
  }

  function tryMove(monster, stepX, stepZ) {
    const nextX = monster.group.position.x + stepX;
    const nextZ = monster.group.position.z + stepZ;
    const surfaceY = island.getSurfaceY(nextX, nextZ);

    if (surfaceY === undefined || island.hasBlockAt(nextX, surfaceY + 1, nextZ)) {
      return false;
    }

    monster.group.position.x = nextX;
    monster.group.position.z = nextZ;
    monster.group.position.y = surfaceY + 0.5;
    return true;
  }

  /**
   * Actualiza oleadas nocturnas, persecución y ataques al jugador.
   * @param {number} delta
   * @param {boolean} isNight
   * @param {number} nightLevel
   * @param {THREE.Vector3} playerPos
   * @returns {number} Cantidad de monstruos activos
   */
  function update(delta, isNight, nightLevel, playerPos) {
    if (!isNight) {
      if (monsters.length > 0) {
        reset();
      }
      return 0;
    }

    const diff = getNightDifficulty(nightLevel);
    spawnTimer -= delta;
    if (spawnTimer <= 0 && monsters.length < diff.maxAlive) {
      spawnMonster(nightLevel, playerPos);
      spawnTimer = diff.spawnInterval;
    }

    for (let i = 0; i < monsters.length; i += 1) {
      const monster = monsters[i];

      if (monster.flashTimer > 0) {
        monster.flashTimer -= delta;
        if (monster.flashTimer <= 0) {
          monster.bodyMat.color.setHex(monster.baseBodyColor);
          monster.headMat.color.setHex(monster.baseHeadColor);
        }
      }

      if (monster.attackTimer > 0) {
        monster.attackTimer -= delta;
      }

      const dx = playerPos.x - monster.group.position.x;
      const dz = playerPos.z - monster.group.position.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const dirX = dx / dist;
      const dirZ = dz / dist;

      monster.group.rotation.y = Math.atan2(dirX, dirZ);

      // Separación suave entre monstruos para evitar superposición
      let sepX = 0;
      let sepZ = 0;
      for (let j = 0; j < monsters.length; j += 1) {
        if (i === j) continue;
        const other = monsters[j];
        const sx = monster.group.position.x - other.group.position.x;
        const sz = monster.group.position.z - other.group.position.z;
        const sDist = Math.hypot(sx, sz);
        if (sDist > 0 && sDist < 1.1) {
          sepX += (sx / sDist) * (1.1 - sDist) * 2.5;
          sepZ += (sz / sDist) * (1.1 - sDist) * 2.5;
        }
      }

      // Aplicar retroceso y persecución si está fuera del rango de golpe
      const chaseFactor = dist > 1.35 ? monster.speed : 0;
      const moveX = (dirX * chaseFactor + sepX + monster.knockX) * delta;
      const moveZ = (dirZ * chaseFactor + sepZ + monster.knockZ) * delta;

      monster.knockX *= Math.pow(0.01, delta);
      monster.knockZ *= Math.pow(0.01, delta);

      if (!tryMove(monster, moveX, moveZ)) {
        // Intentar deslizarse por un eje si el otro topa con bloque o borde
        if (!tryMove(monster, moveX, 0)) {
          tryMove(monster, 0, moveZ);
        }
      }

      // Ataque cuerpo a cuerpo si está suficientemente cerca en XZ e Y
      const dy = Math.abs(playerPos.y - monster.group.position.y);
      if (dist <= 1.65 && dy <= 2.1 && monster.attackTimer <= 0) {
        monster.attackTimer = monster.attackCooldown;
        if (typeof onAttackPlayer === 'function') {
          onAttackPlayer(monster.damage);
        }
      }
    }

    return monsters.length;
  }

  return {
    update,
    damageMonster,
    getTargetMeshes,
    reset,
    getCount: () => monsters.length,
  };
}

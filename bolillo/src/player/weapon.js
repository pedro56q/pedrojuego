import * as THREE from 'three';

export const WEAPON_TIERS = [
  { level: 1, name: 'Pistola Voxel', damage: 25, cooldown: 0.36, range: 32, accent: 0x94a3b8, cost: 0 },
  { level: 2, name: 'Escopeta Doom', damage: 48, cooldown: 0.52, range: 26, accent: 0xf59e0b, cost: 15 },
  { level: 3, name: 'Rifle Plasma', damage: 75, cooldown: 0.24, range: 44, accent: 0x38bdf8, cost: 35 },
  { level: 4, name: 'Cañón Infernal', damage: 120, cooldown: 0.22, range: 56, accent: 0xef4444, cost: 65 },
];

/**
 * Arma en primera persona estilo Doom acoplada a la cámara del jugador.
 * Gestiona raycasting desde el centro de la pantalla, retroceso, fogonazo y mejoras.
 * @param {{ camera: THREE.PerspectiveCamera, scene: THREE.Scene, worldGroup: THREE.Object3D }} config
 */
export function createWeaponSystem({ camera, scene, worldGroup }) {
  const gunHolder = new THREE.Group();
  const basePos = new THREE.Vector3(0.27, -0.25, -0.48);
  gunHolder.position.copy(basePos);
  camera.add(gunHolder);

  // Geometría voxel del arma
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x262b36 });
  const accentMat = new THREE.MeshLambertMaterial({ color: WEAPON_TIERS[0].accent });
  const barrelMat = new THREE.MeshLambertMaterial({ color: 0x475569 });

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.09), bodyMat);
  grip.position.set(0, -0.07, 0.06);
  grip.rotation.x = 0.2;

  const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.28), bodyMat);
  receiver.position.set(0, 0.01, -0.02);

  const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.035, 0.24), accentMat);
  topRail.position.set(0, 0.07, -0.03);

  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.22), barrelMat);
  barrel.position.set(0, 0.015, -0.22);

  const muzzleFlash = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.11, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9 })
  );
  muzzleFlash.position.set(0, 0.015, -0.36);
  muzzleFlash.visible = false;

  gunHolder.add(grip, receiver, topRail, barrel, muzzleFlash);

  const raycaster = new THREE.Raycaster();
  const screenCenter = new THREE.Vector2(0, 0);

  /** @type {Array<{ mesh: THREE.Mesh, life: number }>} */
  const sparks = [];
  const sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);

  let tierIndex = 0;
  let cooldownTimer = 0;
  let recoilZ = 0;
  let recoilPitch = 0;
  let flashTimer = 0;
  let bobPhase = 0;
  let audioCtx = null;

  function playShotSound() {
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = tierIndex >= 2 ? 'sawtooth' : 'square';
      osc.frequency.setValueAtTime(220 + tierIndex * 65, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.11);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      // Silencioso si el navegador bloquea Web Audio
    }
  }

  function spawnSpark(point, colorHex) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const mesh = new THREE.Mesh(sparkGeo, mat);
    mesh.position.copy(point);
    scene.add(mesh);
    sparks.push({ mesh, life: 0.18 });
  }

  function getCurrentTier() {
    return WEAPON_TIERS[tierIndex];
  }

  function getNextTier() {
    return WEAPON_TIERS[tierIndex + 1] ?? null;
  }

  function applyTierVisuals() {
    const tier = getCurrentTier();
    accentMat.color.setHex(tier.accent);
  }

  function setVisible(visible) {
    gunHolder.visible = visible;
  }

  /**
   * Dispara desde el centro de la cámara contra entidades y terreno.
   * @param {THREE.Object3D[]} targetObjects
   * @param {(entity: unknown, damage: number, point: THREE.Vector3) => void} [onHitEntity]
   * @returns {boolean} True si efectuó el disparo
   */
  function fire(targetObjects = [], onHitEntity) {
    if (cooldownTimer > 0) return false;

    const tier = getCurrentTier();
    cooldownTimer = tier.cooldown;
    recoilZ = 0.13;
    recoilPitch = 0.14;
    flashTimer = 0.065;
    muzzleFlash.visible = true;
    muzzleFlash.rotation.z = Math.random() * Math.PI;
    playShotSound();

    raycaster.setFromCamera(screenCenter, camera);
    raycaster.far = tier.range;

    const candidates = worldGroup ? [worldGroup, ...targetObjects] : targetObjects;
    const hits = raycaster.intersectObjects(candidates, true);

    if (hits.length > 0) {
      const hit = hits[0];
      const entity = hit.object.userData?.entity;
      if (entity && typeof onHitEntity === 'function') {
        spawnSpark(hit.point, 0xff595e);
        onHitEntity(entity, tier.damage, hit.point);
      } else {
        spawnSpark(hit.point, tier.accent);
      }
    }

    return true;
  }

  function upgrade() {
    if (tierIndex >= WEAPON_TIERS.length - 1) return false;
    tierIndex += 1;
    applyTierVisuals();
    return true;
  }

  function reset() {
    tierIndex = 0;
    cooldownTimer = 0;
    recoilZ = 0;
    recoilPitch = 0;
    flashTimer = 0;
    muzzleFlash.visible = false;
    applyTierVisuals();
  }

  /**
   * Actualiza enfriamiento, retroceso, balanceo al caminar y chispas de impacto.
   * @param {number} delta
   * @param {boolean} isMoving
   */
  function update(delta, isMoving) {
    if (cooldownTimer > 0) {
      cooldownTimer = Math.max(0, cooldownTimer - delta);
    }

    if (flashTimer > 0) {
      flashTimer -= delta;
      if (flashTimer <= 0) {
        muzzleFlash.visible = false;
      }
    }

    recoilZ *= Math.pow(0.001, delta);
    recoilPitch *= Math.pow(0.001, delta);

    if (isMoving) {
      bobPhase += delta * 9;
    } else {
      bobPhase += delta * 1.5;
    }

    const bobAmp = isMoving ? 0.014 : 0.003;
    gunHolder.position.x = basePos.x + Math.cos(bobPhase * 0.5) * bobAmp;
    gunHolder.position.y = basePos.y + Math.abs(Math.sin(bobPhase)) * bobAmp;
    gunHolder.position.z = basePos.z + recoilZ;
    gunHolder.rotation.x = recoilPitch;

    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      sparks[i].life -= delta;
      const scale = Math.max(0.01, sparks[i].life / 0.18);
      sparks[i].mesh.scale.setScalar(scale);
      if (sparks[i].life <= 0) {
        scene.remove(sparks[i].mesh);
        sparks[i].mesh.material.dispose();
        sparks.splice(i, 1);
      }
    }
  }

  applyTierVisuals();

  return {
    fire,
    upgrade,
    reset,
    update,
    setVisible,
    getCurrentTier,
    getNextTier,
  };
}

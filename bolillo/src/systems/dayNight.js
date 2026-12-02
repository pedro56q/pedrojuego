import * as THREE from 'three';

export const MAX_NIGHTS = 10;
const DAY_DURATION = 45;
const NIGHT_DURATION = 45;

const PALETTE = {
  daySky: new THREE.Color(0x8ecae6),
  sunsetSky: new THREE.Color(0xe77d56),
  nightSky: new THREE.Color(0x070d1f),
  daySun: new THREE.Color(0xfff6e0),
  sunsetSun: new THREE.Color(0xff9f43),
  nightMoon: new THREE.Color(0x86a8ff),
  hemiDaySky: new THREE.Color(0xdff3ff),
  hemiNightSky: new THREE.Color(0x1f305e),
  hemiDayGround: new THREE.Color(0x3b4d34),
  hemiNightGround: new THREE.Color(0x0e1320),
};

/**
 * Gestiona el ciclo progresivo de Día y Noche (Niveles 1 al 10),
 * interpolando cielo, niebla, luces y astros voxel en el firmamento.
 * @param {{ scene: THREE.Scene, onPhaseChange?: (info: { isNight: boolean, nightLevel: number }) => void, onVictory?: () => void }} config
 */
export function createDayNightSystem({ scene, onPhaseChange, onVictory }) {
  const hemiLight = new THREE.HemisphereLight(0xdff3ff, 0x3b4d34, 0.9);
  hemiLight.position.set(0, 30, 0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff6e0, 1.8);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 90;
  sunLight.shadow.camera.left = -22;
  sunLight.shadow.camera.right = 22;
  sunLight.shadow.camera.top = 22;
  sunLight.shadow.camera.bottom = -22;
  scene.add(sunLight);

  // Astros cúbicos en órbita para referencia visual rápida
  const sunMesh = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 3.5, 3.5),
    new THREE.MeshBasicMaterial({ color: 0xffe066 })
  );
  const moonMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.6, 2.6),
    new THREE.MeshBasicMaterial({ color: 0xdbe9ff })
  );
  scene.add(sunMesh);
  scene.add(moonMesh);

  let nightLevel = 1;
  let isNight = false;
  let phaseElapsed = 0;
  let completed = false;

  const workingSky = new THREE.Color();

  /**
   * Calcula posición orbital e interpola iluminación según progreso del día o noche.
   */
  function applyAtmosphere() {
    const duration = isNight ? NIGHT_DURATION : DAY_DURATION;
    const progress = THREE.MathUtils.clamp(phaseElapsed / duration, 0, 1);

    // 0..PI = arco diurno (amanecer -> mediodía -> atardecer), PI..2PI = arco nocturno
    const sunAngle = isNight
      ? Math.PI + progress * Math.PI
      : progress * Math.PI;

    const orbitRadius = 48;
    const sunX = Math.cos(sunAngle) * orbitRadius;
    const sunY = Math.sin(sunAngle) * orbitRadius;
    const sunZ = -18;

    sunMesh.position.set(sunX, sunY, sunZ);
    moonMesh.position.set(-sunX, -sunY, -sunZ);
    sunMesh.visible = sunY > -6;
    moonMesh.visible = -sunY > -6;

    const sunHeight = Math.sin(sunAngle);

    if (sunHeight >= 0) {
      // Transición suave amanecer/atardecer <-> mediodía
      const dayBlend = THREE.MathUtils.smoothstep(sunHeight, 0, 0.45);
      workingSky.lerpColors(PALETTE.sunsetSky, PALETTE.daySky, dayBlend);
      sunLight.position.set(sunX, Math.max(8, sunY), sunZ);
      sunLight.color.lerpColors(PALETTE.sunsetSun, PALETTE.daySun, dayBlend);
      sunLight.intensity = THREE.MathUtils.lerp(0.75, 1.85, dayBlend);
      hemiLight.color.lerpColors(PALETTE.hemiNightSky, PALETTE.hemiDaySky, dayBlend);
      hemiLight.groundColor.lerpColors(PALETTE.hemiNightGround, PALETTE.hemiDayGround, dayBlend);
      hemiLight.intensity = THREE.MathUtils.lerp(0.45, 0.9, dayBlend);
    } else {
      // Transición atardecer/amanecer <-> noche cerrada
      const nightBlend = THREE.MathUtils.smoothstep(-sunHeight, 0, 0.35);
      workingSky.lerpColors(PALETTE.sunsetSky, PALETTE.nightSky, nightBlend);
      sunLight.position.set(-sunX, Math.max(10, -sunY), -sunZ);
      sunLight.color.lerpColors(PALETTE.sunsetSun, PALETTE.nightMoon, nightBlend);
      sunLight.intensity = THREE.MathUtils.lerp(0.65, 0.35, nightBlend);
      hemiLight.color.copy(PALETTE.hemiNightSky);
      hemiLight.groundColor.copy(PALETTE.hemiNightGround);
      hemiLight.intensity = THREE.MathUtils.lerp(0.45, 0.28, nightBlend);
    }

    scene.background.copy(workingSky);
    if (scene.fog) {
      scene.fog.color.copy(workingSky);
    }
  }

  function reset() {
    nightLevel = 1;
    isNight = false;
    phaseElapsed = 0;
    completed = false;
    applyAtmosphere();
  }

  function update(delta) {
    if (completed) return getState();

    phaseElapsed += delta;
    const duration = isNight ? NIGHT_DURATION : DAY_DURATION;

    if (phaseElapsed >= duration) {
      phaseElapsed -= duration;

      if (!isNight) {
        isNight = true;
        if (typeof onPhaseChange === 'function') {
          onPhaseChange({ isNight, nightLevel });
        }
      } else if (nightLevel >= MAX_NIGHTS) {
        completed = true;
        phaseElapsed = duration;
        if (typeof onVictory === 'function') {
          onVictory();
        }
      } else {
        isNight = false;
        nightLevel += 1;
        if (typeof onPhaseChange === 'function') {
          onPhaseChange({ isNight, nightLevel });
        }
      }
    }

    applyAtmosphere();
    return getState();
  }

  function getState() {
    const duration = isNight ? NIGHT_DURATION : DAY_DURATION;
    const remainingSeconds = Math.max(0, Math.ceil(duration - phaseElapsed));
    return {
      isNight,
      nightLevel,
      maxNights: MAX_NIGHTS,
      remainingSeconds,
      completed,
    };
  }

  applyAtmosphere();

  return {
    reset,
    update,
    getState,
  };
}

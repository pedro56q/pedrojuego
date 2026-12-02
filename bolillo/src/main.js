import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { createFloatingIsland } from './world/island.js';
import { createPlayerController } from './player/controller.js';
import { createTouchControls } from './ui/touchControls.js';
import { createDayNightSystem } from './systems/dayNight.js';
import { createHealthSystem } from './player/health.js';
import { createWeaponSystem } from './player/weapon.js';
import { createAnimalManager } from './entities/animals.js';
import { createMerchant } from './entities/merchant.js';
import { createMonsterManager } from './entities/monsters.js';

const FOOD_SHOP_COST = 5;
const BEST_NIGHT_KEY = 'isla_bolillo_best_night';

const shellEl = document.getElementById('game-shell');
const viewportEl = document.getElementById('viewport-container');
const menuOverlayEl = document.getElementById('menu-overlay');
const gameTitleEl = document.getElementById('game-title');
const menuSubtitleEl = menuOverlayEl.querySelector('.menu-subtitle');
const startBtnEl = document.getElementById('start-btn');
const statusNoteEl = document.getElementById('status-note');
const stanceBadgeEl = document.getElementById('stance-badge');
const weaponBadgeEl = document.getElementById('weapon-badge');
const enemiesCountEl = document.getElementById('enemies-count');
const crosshairEl = document.getElementById('crosshair');
const damageFlashEl = document.getElementById('damage-flash');

const interactPromptEl = document.getElementById('interact-prompt');
const interactBtnEl = document.getElementById('btn-interact');

const shopModalEl = document.getElementById('shop-modal');
const shopCoinsEl = document.getElementById('shop-coins');
const shopWeaponCurrentEl = document.getElementById('shop-weapon-current');
const shopUpgradeDescEl = document.getElementById('shop-upgrade-desc');
const shopUpgradeBtnEl = document.getElementById('shop-upgrade-btn');
const shopFoodBtnEl = document.getElementById('shop-food-btn');
const shopCloseBtnEl = document.getElementById('shop-close-btn');

const healthFillEl = document.getElementById('health-fill');
const healthValueEl = document.getElementById('health-value');
const healthTrackEl = healthFillEl.parentElement;
const foodCountEl = document.getElementById('food-count');
const coinsCountEl = document.getElementById('coins-count');

const phaseBadgeEl = document.getElementById('phase-badge');
const nightCounterEl = document.getElementById('night-counter');
const timeRemainingEl = document.getElementById('time-remaining');

const DEFAULT_SUBTITLE =
  'Sobrevive 10 noches en una isla flotante de cubos. Caza de día, mejora tus armas con comerciantes y resiste las oleadas nocturnas.';

let scene;
let camera;
let renderer;
let controls;
let island;
let player;
let touchControls;
let dayNight;
let health;
let weapon;
let animals;
let merchant;
let monsters;

let isPlaying = false;
let isShopOpen = false;
let hasSpawned = false;
let gameEnded = false;
let pointerLockSupported = true;
let orbitAngle = 0;
let lastTime = performance.now();
let prevHp = 100;
let lastEnemiesRendered = -1;
let bestNight = loadBestNight();
let damageFlashTimeout = null;
let crosshairTimeout = null;

// Estado de teclado
const keys = new Set();
let keyJumpQueued = false;

// Estado para rotación por toque o arrastre de ratón (fallback si Pointer Lock falla)
let lookPointerId = null;
let lookStartX = 0;
let lookStartY = 0;
let lastLookX = 0;
let lastLookY = 0;
let lookMovedDistance = 0;
let yaw = 0;
let pitch = 0;

function loadBestNight() {
  try {
    const saved = Number(localStorage.getItem(BEST_NIGHT_KEY));
    return Number.isFinite(saved) && saved >= 1 ? Math.min(10, saved) : 1;
  } catch {
    return 1;
  }
}

function saveBestNight(nightLevel) {
  if (nightLevel <= bestNight) return;
  bestNight = Math.min(10, nightLevel);
  try {
    localStorage.setItem(BEST_NIGHT_KEY, String(bestNight));
  } catch {
    // Ignorar si localStorage no está disponible
  }
}

function updateRecordNote() {
  statusNoteEl.textContent = `Récord máximo: Noche ${bestNight} / 10`;
}

/**
 * Inicializa escena, mundo, entidades diurnas/nocturnas, sistemas y controles.
 */
function init() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8ecae6);
  scene.fog = new THREE.FogExp2(0x8ecae6, 0.014);

  const width = viewportEl.clientWidth || window.innerWidth;
  const height = viewportEl.clientHeight || window.innerHeight;

  camera = new THREE.PerspectiveCamera(70, width / height, 0.1, 250);

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  viewportEl.appendChild(renderer.domElement);

  island = createFloatingIsland(scene);

  dayNight = createDayNightSystem({
    scene,
    onPhaseChange: ({ nightLevel }) => saveBestNight(nightLevel),
    onVictory: handleVictory,
  });

  health = createHealthSystem({
    initialFood: 1,
    onChange: updateHealthHud,
    onDeath: handleGameOver,
  });

  player = createPlayerController({
    camera,
    island,
    onVoidFall: () => health.damage(35),
  });

  weapon = createWeaponSystem({
    camera,
    scene,
    worldGroup: island.group,
  });
  weapon.setVisible(false);

  animals = createAnimalManager({
    scene,
    island,
    onPickup: ({ food, coins }) => {
      if (food > 0) health.addFood(food);
      if (coins > 0) health.addCoins(coins);
    },
  });

  merchant = createMerchant({ scene, island });

  monsters = createMonsterManager({
    scene,
    island,
    onAttackPlayer: (dmg) => health.damage(dmg),
    onKill: ({ coins }) => health.addCoins(coins),
  });

  setupDesktopControls();
  setupTouchControls();
  setupCombatControls();
  setupShopControls();
  setupKeyboard();
  updateCycleHud(dayNight.getState());
  updateWeaponHud();
  updateRecordNote();

  window.addEventListener('resize', handleResize);
  renderer.setAnimationLoop(animate);
}

function triggerDamageFlash() {
  damageFlashEl.classList.add('is-active');
  clearTimeout(damageFlashTimeout);
  damageFlashTimeout = setTimeout(() => {
    damageFlashEl.classList.remove('is-active');
  }, 180);
}

/**
 * Actualiza barra de vida, comida y monedas en el HUD (y en tienda si está abierta).
 * @param {{ hp: number, maxHp: number, food: number, coins: number }} state
 */
function updateHealthHud(state) {
  if (state.hp < prevHp) {
    triggerDamageFlash();
  }
  prevHp = state.hp;

  const pct = Math.max(0, Math.min(100, (state.hp / state.maxHp) * 100));
  healthFillEl.style.width = `${pct}%`;
  healthValueEl.textContent = `${state.hp}/${state.maxHp}`;
  healthTrackEl.setAttribute('aria-valuenow', String(state.hp));

  if (pct > 50) {
    healthFillEl.style.backgroundColor = '#37c96b';
  } else if (pct > 25) {
    healthFillEl.style.backgroundColor = '#f59e0b';
  } else {
    healthFillEl.style.backgroundColor = '#ef4444';
  }

  foodCountEl.textContent = String(state.food);
  coinsCountEl.textContent = String(state.coins);

  if (isShopOpen) {
    refreshShopModal();
  }
}

function updateWeaponHud() {
  const tier = weapon.getCurrentTier();
  weaponBadgeEl.textContent = `${tier.name} Nv.${tier.level}`;
}

/**
 * Actualiza el indicador de Día/Noche, número de noche y reloj restante.
 * @param {{ isNight: boolean, nightLevel: number, maxNights: number, remainingSeconds: number }} state
 */
function updateCycleHud(state) {
  phaseBadgeEl.textContent = state.isNight ? 'Noche' : 'Día';
  phaseBadgeEl.style.backgroundColor = state.isNight ? '#5b5ce2' : '#f3b33d';
  phaseBadgeEl.style.color = state.isNight ? '#ffffff' : '#151922';

  nightCounterEl.textContent = `Noche ${state.nightLevel} / ${state.maxNights}`;
  const mins = String(Math.floor(state.remainingSeconds / 60)).padStart(2, '0');
  const secs = String(state.remainingSeconds % 60).padStart(2, '0');
  timeRemainingEl.textContent = `${mins}:${secs}`;
}

function refreshShopModal() {
  const { coins } = health.getState();
  const current = weapon.getCurrentTier();
  const next = weapon.getNextTier();

  shopCoinsEl.textContent = String(coins);
  shopWeaponCurrentEl.textContent = `${current.name} Nv.${current.level}`;

  if (next) {
    shopUpgradeDescEl.textContent = `Siguiente: ${next.name} (${next.damage} daño)`;
    shopUpgradeBtnEl.textContent = `Mejorar (${next.cost} monedas)`;
    shopUpgradeBtnEl.disabled = coins < next.cost;
  } else {
    shopUpgradeDescEl.textContent = 'Has alcanzado el arma máxima de la isla.';
    shopUpgradeBtnEl.textContent = 'Nivel máximo';
    shopUpgradeBtnEl.disabled = true;
  }

  shopFoodBtnEl.disabled = coins < FOOD_SHOP_COST;
}

function openShop() {
  if (!isPlaying || isShopOpen || !merchant.isPlayerNear(player.position)) return;

  isShopOpen = true;
  isPlaying = false;
  keys.clear();
  touchControls.reset();
  interactPromptEl.classList.add('is-hidden');
  shellEl.classList.remove('is-playing');
  weapon.setVisible(false);

  if (document.pointerLockElement) {
    document.exitPointerLock();
  }

  refreshShopModal();
  shopModalEl.classList.remove('is-hidden');
}

function closeShop() {
  if (!isShopOpen) return;
  isShopOpen = false;
  shopModalEl.classList.add('is-hidden');
  enterPlayMode();
}

function setupShopControls() {
  interactBtnEl.addEventListener('click', openShop);
  shopCloseBtnEl.addEventListener('click', closeShop);

  shopUpgradeBtnEl.addEventListener('click', () => {
    const next = weapon.getNextTier();
    if (!next) return;
    if (health.spendCoins(next.cost)) {
      weapon.upgrade();
      updateWeaponHud();
      refreshShopModal();
    }
  });

  shopFoodBtnEl.addEventListener('click', () => {
    if (health.spendCoins(FOOD_SHOP_COST)) {
      health.addFood(1);
      refreshShopModal();
    }
  });
}

function handleGameOver() {
  const currentNight = dayNight.getState().nightLevel;
  saveBestNight(currentNight);
  endMatch(
    'Has caído',
    `Fuiste derrotado en la Noche ${currentNight} de 10. Vuelve a intentarlo.`,
    'Reiniciar partida'
  );
}

function handleVictory() {
  saveBestNight(10);
  endMatch(
    '¡Victoria!',
    'Sobreviviste las 10 noches de Isla Bolillo.',
    'Jugar de nuevo'
  );
}

function endMatch(title, subtitle, btnLabel) {
  gameEnded = true;
  isShopOpen = false;
  shopModalEl.classList.add('is-hidden');
  interactPromptEl.classList.add('is-hidden');
  keys.clear();

  if (document.pointerLockElement) {
    document.exitPointerLock();
  }

  setPlayingState(false);
  gameTitleEl.textContent = title;
  menuSubtitleEl.textContent = subtitle;
  startBtnEl.textContent = btnLabel;
  updateRecordNote();
}

function resetMatch() {
  gameEnded = false;
  isShopOpen = false;
  hasSpawned = false;
  prevHp = 100;
  lastEnemiesRendered = -1;
  health.reset();
  dayNight.reset();
  weapon.reset();
  animals.reset();
  monsters.reset();
  enemiesCountEl.textContent = '0';
  shopModalEl.classList.add('is-hidden');
  interactPromptEl.classList.add('is-hidden');
  updateCycleHud(dayNight.getState());
  updateWeaponHud();
  gameTitleEl.textContent = 'Isla Bolillo';
  menuSubtitleEl.textContent = DEFAULT_SUBTITLE;
  updateRecordNote();
}

function performShot() {
  if (!isPlaying) return;

  const targetMeshes = [
    ...animals.getTargetMeshes(),
    ...monsters.getTargetMeshes(),
  ];

  const fired = weapon.fire(targetMeshes, (entity, damage) => {
    if (entity.kind === 'animal') {
      animals.damageAnimal(entity, damage, player.position);
    } else if (entity.kind === 'monster') {
      monsters.damageMonster(entity, damage, player.position);
    }
  });

  if (fired) {
    crosshairEl.classList.add('is-firing');
    clearTimeout(crosshairTimeout);
    crosshairTimeout = setTimeout(() => {
      crosshairEl.classList.remove('is-firing');
    }, 90);
  }
}

/**
 * Configura PointerLockControls para escritorio y manejo de pausa con ESC.
 */
function setupDesktopControls() {
  controls = new PointerLockControls(camera, document.body);
  scene.add(controls.object);

  startBtnEl.addEventListener('click', enterPlayMode);

  controls.addEventListener('lock', () => {
    setPlayingState(true);
  });

  controls.addEventListener('unlock', () => {
    keys.clear();
    if (isShopOpen) return;
    setPlayingState(false);
    if (!gameEnded) {
      startBtnEl.textContent = 'Continuar';
      updateRecordNote();
    }
  });

  document.addEventListener('pointerlockerror', () => {
    pointerLockSupported = false;
    if (isPlaying) {
      statusNoteEl.textContent = 'Pointer Lock bloqueado por el navegador: arrastra con el ratón para mirar y haz clic para disparar.';
    }
  });
}

/**
 * Conecta disparo con clic izquierdo en escritorio y botones táctiles de combate/comida.
 */
function setupCombatControls() {
  window.addEventListener('mousedown', (event) => {
    if (!isPlaying || event.button !== 0) return;
    if (controls.isLocked) {
      performShot();
    }
  });

  const fireBtnEl = document.getElementById('btn-fire');
  const eatBtnEl = document.getElementById('btn-eat');

  fireBtnEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    performShot();
  });

  eatBtnEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    health.consumeFood();
  });
}

/**
 * Inicializa joystick/botones táctiles y giro de cámara por arrastre
 * (multitáctil en móvil y fallback de ratón si Pointer Lock no está disponible).
 */
function setupTouchControls() {
  touchControls = createTouchControls({
    joystickBaseEl: document.getElementById('joystick-base'),
    joystickKnobEl: document.getElementById('joystick-knob'),
    jumpBtnEl: document.getElementById('btn-jump'),
    sprintBtnEl: document.getElementById('btn-sprint'),
    crouchBtnEl: document.getElementById('btn-crouch'),
  });

  const canvas = renderer.domElement;

  canvas.addEventListener('pointerdown', (event) => {
    if (!isPlaying || lookPointerId !== null) return;
    if (event.pointerType === 'mouse' && (controls.isLocked || event.button !== 0)) return;

    lookPointerId = event.pointerId;
    lookStartX = event.clientX;
    lookStartY = event.clientY;
    lastLookX = event.clientX;
    lastLookY = event.clientY;
    lookMovedDistance = 0;
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!isPlaying || event.pointerId !== lookPointerId) return;
    const dx = event.clientX - lastLookX;
    const dy = event.clientY - lastLookY;
    lastLookX = event.clientX;
    lastLookY = event.clientY;
    lookMovedDistance += Math.hypot(dx, dy);

    const sensitivity = 0.0045;
    yaw -= dx * sensitivity;
    pitch = Math.max(-Math.PI / 2.2, Math.min(Math.PI / 2.2, pitch - dy * sensitivity));

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
  });

  const clearLookPointer = (event) => {
    if (event.pointerId !== lookPointerId) return;
    const wasQuickMouseClick =
      event.pointerType === 'mouse' && !controls.isLocked && lookMovedDistance < 6;
    lookPointerId = null;

    if (wasQuickMouseClick && isPlaying) {
      performShot();
    }
  };

  canvas.addEventListener('pointerup', clearLookPointer);
  canvas.addEventListener('pointercancel', clearLookPointer);
}

/**
 * Registra teclado para moverse, comer (E) y comerciar (F).
 */
function setupKeyboard() {
  window.addEventListener('keydown', (event) => {
    if (isShopOpen) {
      if ((event.code === 'Escape' || event.code === 'KeyF') && !event.repeat) {
        event.preventDefault();
        closeShop();
      }
      return;
    }

    if (!isPlaying) return;

    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) {
        keyJumpQueued = true;
      }
    } else if (event.code === 'KeyE' && !event.repeat) {
      health.consumeFood();
    } else if (event.code === 'KeyF' && !event.repeat) {
      openShop();
    } else if ((event.code === 'KeyP' || (event.code === 'Escape' && !controls.isLocked)) && !event.repeat) {
      keys.clear();
      setPlayingState(false);
      startBtnEl.textContent = 'Continuar';
      updateRecordNote();
    }

    keys.add(event.code);
  });

  window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
  });
}

/**
 * Combina entradas de teclado y controles táctiles en un único estado de entrada.
 */
function readPlayerInput() {
  const touch = touchControls.getInput();

  const keyForward = Number(keys.has('KeyW') || keys.has('ArrowUp')) -
    Number(keys.has('KeyS') || keys.has('ArrowDown'));
  const keyStrafe = Number(keys.has('KeyD') || keys.has('ArrowRight')) -
    Number(keys.has('KeyA') || keys.has('ArrowLeft'));

  const jump = keyJumpQueued || touch.jump;
  keyJumpQueued = false;

  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || touch.sprint;
  const crouch = keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight') || touch.crouch;

  return {
    forward: Math.abs(keyForward) > 0 ? keyForward : touch.forward,
    strafe: Math.abs(keyStrafe) > 0 ? keyStrafe : touch.strafe,
    jump,
    sprint,
    crouch,
  };
}

/**
 * Posiciona al jugador en la isla al iniciar y activa Pointer Lock en escritorio
 * sin bloquear el arranque si el navegador rechaza el bloqueo del cursor.
 */
function enterPlayMode() {
  if (gameEnded) {
    resetMatch();
  }

  if (!hasSpawned) {
    player.respawn();
    camera.rotation.set(0, 0, 0);
    yaw = 0;
    pitch = 0;
    hasSpawned = true;
  }

  // Iniciamos siempre el estado jugable de inmediato para no quedar bloqueados en el menú
  setPlayingState(true);

  const isTouchOnly = window.matchMedia('(pointer: coarse)').matches;
  if (!isTouchOnly && pointerLockSupported && typeof document.body.requestPointerLock === 'function') {
    try {
      const maybePromise = controls.lock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          pointerLockSupported = false;
        });
      }
    } catch {
      pointerLockSupported = false;
    }
  }
}

/**
 * Alterna clases visuales entre menú y partida activa.
 * @param {boolean} active
 */
function setPlayingState(active) {
  isPlaying = active;
  menuOverlayEl.classList.toggle('is-hidden', active || isShopOpen);
  shellEl.classList.toggle('is-playing', active);
  weapon.setVisible(active && hasSpawned);
  if (!active) {
    interactPromptEl.classList.add('is-hidden');
    touchControls.reset();
    lookPointerId = null;
  }
}

/**
 * Ajusta relación de aspecto y tamaño del renderizador al redimensionar.
 */
function handleResize() {
  const width = viewportEl.clientWidth || window.innerWidth;
  const height = viewportEl.clientHeight || window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

/**
 * Bucle principal de animación, oleadas, ciclo día/noche y física.
 * @param {number} now
 */
function animate(now) {
  const delta = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  if (!isPlaying && !hasSpawned) {
    orbitAngle += delta * 0.22;
    const distance = 24;
    camera.position.set(
      Math.cos(orbitAngle) * distance,
      11,
      Math.sin(orbitAngle) * distance
    );
    camera.lookAt(0, 0, 0);
  } else if (isPlaying) {
    const cycleState = dayNight.update(delta);
    updateCycleHud(cycleState);

    const input = readPlayerInput();
    const isMoving = Math.hypot(input.forward, input.strafe) > 0.1;
    const state = player.update(delta, input);
    weapon.update(delta, isMoving && state.isGrounded);

    animals.update(delta, cycleState.isNight, player.position);
    merchant.update(delta, cycleState.isNight);

    const activeEnemies = monsters.update(
      delta,
      cycleState.isNight,
      cycleState.nightLevel,
      player.position
    );
    if (activeEnemies !== lastEnemiesRendered) {
      lastEnemiesRendered = activeEnemies;
      enemiesCountEl.textContent = String(activeEnemies);
    }

    const nearMerchant = merchant.isPlayerNear(player.position);
    interactPromptEl.classList.toggle('is-hidden', !nearMerchant);

    if (stanceBadgeEl.textContent !== state.stance) {
      stanceBadgeEl.textContent = state.stance;
    }
  }

  renderer.render(scene, camera);
}

try {
  init();
} catch (error) {
  console.error('Error al inicializar Isla Bolillo:', error);
  statusNoteEl.textContent = `Error al iniciar el motor 3D: ${error.message}`;
  statusNoteEl.style.color = '#fca5a5';
}

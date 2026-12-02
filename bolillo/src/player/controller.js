import * as THREE from 'three';

const PLAYER_HALF_WIDTH = 0.3;
const STAND_HEIGHT = 1.75;
const CROUCH_HEIGHT = 1.1;
const STAND_EYE_HEIGHT = 1.55;
const CROUCH_EYE_HEIGHT = 0.92;

const WALK_SPEED = 4.8;
const SPRINT_SPEED = 7.8;
const CROUCH_SPEED = 2.5;
const JUMP_VELOCITY = 7.6;
const GRAVITY = 21.0;
const VOID_Y_THRESHOLD = -14;

/**
 * Controlador en primera persona con colisiones AABB por eje contra bloques voxel.
 * Soporta caminar, correr, saltar, agacharse y caída al vacío.
 * @param {{ camera: THREE.PerspectiveCamera, island: ReturnType<import('../world/island.js').createFloatingIsland>, onVoidFall?: () => void }} config
 */
export function createPlayerController({ camera, island, onVoidFall }) {
  // Posición de los pies del jugador en coordenadas del mundo
  const position = new THREE.Vector3(0, 1, 0);
  const velocity = new THREE.Vector3(0, 0, 0);

  let isGrounded = false;
  let isCrouching = false;
  let currentHeight = STAND_HEIGHT;
  let currentEyeHeight = STAND_EYE_HEIGHT;

  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  /**
   * Comprueba si la caja AABB del jugador intersecta algún bloque sólido.
   * Cada bloque entero (bx, by, bz) ocupa [b - 0.5, b + 0.5].
   * @param {number} px
   * @param {number} py
   * @param {number} pz
   * @param {number} height
   * @returns {boolean}
   */
  function collidesAt(px, py, pz, height) {
    const eps = 0.001;
    const minX = Math.floor(px - PLAYER_HALF_WIDTH + 0.5 + eps);
    const maxX = Math.floor(px + PLAYER_HALF_WIDTH + 0.5 - eps);
    const minY = Math.floor(py + 0.5 + eps);
    const maxY = Math.floor(py + height + 0.5 - eps);
    const minZ = Math.floor(pz - PLAYER_HALF_WIDTH + 0.5 + eps);
    const maxZ = Math.floor(pz + PLAYER_HALF_WIDTH + 0.5 - eps);

    for (let bx = minX; bx <= maxX; bx += 1) {
      for (let by = minY; by <= maxY; by += 1) {
        for (let bz = minZ; bz <= maxZ; bz += 1) {
          if (island.hasBlockAt(bx, by, bz)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Mueve al jugador sobre un eje horizontal resolviendo colisiones contra cubos.
   * @param {'x'|'z'} axis
   * @param {number} deltaMove
   */
  function moveHorizontalAxis(axis, deltaMove) {
    if (deltaMove === 0) return;

    const prev = position[axis];
    position[axis] += deltaMove;

    if (collidesAt(position.x, position.y, position.z, currentHeight)) {
      position[axis] = prev;
      velocity[axis] = 0;
    }
  }

  /**
   * Mueve verticalmente y actualiza el estado de contacto con el suelo.
   * @param {number} deltaY
   */
  function moveVertical(deltaY) {
    const prevY = position.y;
    position.y += deltaY;

    if (collidesAt(position.x, position.y, position.z, currentHeight)) {
      if (deltaY < 0) {
        // Ajustar pies exactamente sobre la cara superior del bloque tocado
        const footBlockY = Math.floor(position.y + 0.5);
        position.y = footBlockY + 0.5;
        isGrounded = true;
      } else {
        position.y = prevY;
      }
      velocity.y = 0;
    } else if (deltaY < 0) {
      isGrounded = false;
    }
  }

  /**
   * Coloca al jugador sobre el punto seguro inicial de la isla.
   */
  function respawn() {
    const topY = island.getSurfaceY(0, 0) ?? 0;
    position.set(0, topY + 0.5, 0);
    velocity.set(0, 0, 0);
    isGrounded = true;
    isCrouching = false;
    currentHeight = STAND_HEIGHT;
    currentEyeHeight = STAND_EYE_HEIGHT;
    syncCamera();
  }

  /**
   * Sincroniza la cámara con la altura ocular actual (de pie o agachado).
   */
  function syncCamera() {
    camera.position.set(position.x, position.y + currentEyeHeight, position.z);
  }

  /**
   * Actualiza postura (agacharse/levantarse), movimiento horizontal, salto y gravedad.
   * @param {number} delta Segundos transcurridos en el frame
   * @param {{ forward: number, strafe: number, jump: boolean, sprint: boolean, crouch: boolean }} input
   * @returns {{ stance: string, isGrounded: boolean }}
   */
  function update(delta, input) {
    // 1. Postura: solo permite levantarse si no hay bloques encima de la cabeza
    if (input.crouch) {
      isCrouching = true;
    } else if (isCrouching && !collidesAt(position.x, position.y, position.z, STAND_HEIGHT)) {
      isCrouching = false;
    }

    const targetHeight = isCrouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    const targetEye = isCrouching ? CROUCH_EYE_HEIGHT : STAND_EYE_HEIGHT;
    currentHeight = targetHeight;
    currentEyeHeight += (targetEye - currentEyeHeight) * Math.min(1, delta * 14);

    // 2. Dirección horizontal relativa a la cámara
    camera.getWorldDirection(forwardVec);
    forwardVec.y = 0;
    if (forwardVec.lengthSq() > 0) {
      forwardVec.normalize();
    } else {
      forwardVec.set(0, 0, -1);
    }
    rightVec.crossVectors(forwardVec, upAxis).normalize();

    const moveInputX = Math.max(-1, Math.min(1, input.strafe));
    const moveInputZ = Math.max(-1, Math.min(1, input.forward));
    const inputMag = Math.hypot(moveInputX, moveInputZ);

    const isSprinting = Boolean(input.sprint && !isCrouching && moveInputZ > 0.1);
    const speed = isCrouching ? CROUCH_SPEED : isSprinting ? SPRINT_SPEED : WALK_SPEED;

    const normX = inputMag > 1 ? moveInputX / inputMag : moveInputX;
    const normZ = inputMag > 1 ? moveInputZ / inputMag : moveInputZ;

    velocity.x = (forwardVec.x * normZ + rightVec.x * normX) * speed;
    velocity.z = (forwardVec.z * normZ + rightVec.z * normX) * speed;

    // 3. Salto cuando está en el suelo
    if (input.jump && isGrounded) {
      velocity.y = JUMP_VELOCITY;
      isGrounded = false;
    }

    // 4. Gravedad y resolución separada por eje
    velocity.y -= GRAVITY * delta;

    moveHorizontalAxis('x', velocity.x * delta);
    moveHorizontalAxis('z', velocity.z * delta);
    moveVertical(velocity.y * delta);

    // 5. Caída al vacío fuera de la isla flotante
    if (position.y < VOID_Y_THRESHOLD) {
      if (typeof onVoidFall === 'function') {
        onVoidFall();
      }
      respawn();
    } else {
      syncCamera();
    }

    let stance = 'De pie';
    if (!isGrounded) {
      stance = 'En el aire';
    } else if (isCrouching) {
      stance = 'Agachado';
    } else if (isSprinting && inputMag > 0.1) {
      stance = 'Corriendo';
    }

    return { stance, isGrounded };
  }

  return {
    position,
    respawn,
    syncCamera,
    update,
  };
}

/**
 * Controles táctiles Mobile-First mediante Pointer Events (soporte multitáctil):
 * - Joystick virtual izquierdo para desplazamiento analógico
 * - Botones derechos para Saltar, Correr (toggle) y Agacharse (toggle)
 */
export function createTouchControls({
  joystickBaseEl,
  joystickKnobEl,
  jumpBtnEl,
  sprintBtnEl,
  crouchBtnEl,
}) {
  let activePointerId = null;
  let center = { x: 0, y: 0 };
  let maxRadius = 1;

  let moveX = 0;
  let moveZ = 0;
  let jumpQueued = false;
  let sprintActive = false;
  let crouchActive = false;

  const updateToggleButton = (btnEl, active) => {
    btnEl.classList.toggle('is-active', active);
    btnEl.setAttribute('aria-pressed', String(active));
  };

  const resetJoystick = () => {
    activePointerId = null;
    moveX = 0;
    moveZ = 0;
    joystickKnobEl.style.transform = 'translate(0%, 0%)';
  };

  const updateJoystickFromEvent = (event) => {
    let dx = event.clientX - center.x;
    let dy = event.clientY - center.y;
    const distance = Math.hypot(dx, dy);

    if (distance > maxRadius && distance > 0) {
      const scale = maxRadius / distance;
      dx *= scale;
      dy *= scale;
    }

    // Porcentaje relativo al tamaño del botón del joystick (sin usar px)
    const knobW = joystickKnobEl.offsetWidth || 1;
    const knobH = joystickKnobEl.offsetHeight || 1;
    const pctX = (dx / knobW) * 100;
    const pctY = (dy / knobH) * 100;
    joystickKnobEl.style.transform = `translate(${pctX.toFixed(1)}%, ${pctY.toFixed(1)}%)`;

    moveX = dx / maxRadius;
    moveZ = -dy / maxRadius; // Arriba en pantalla = avanzar (+Z)
  };

  joystickBaseEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    activePointerId = event.pointerId;
    joystickBaseEl.setPointerCapture(activePointerId);

    const rect = joystickBaseEl.getBoundingClientRect();
    center = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    maxRadius = Math.max(1, rect.width * 0.36);

    updateJoystickFromEvent(event);
  });

  joystickBaseEl.addEventListener('pointermove', (event) => {
    if (event.pointerId !== activePointerId) return;
    event.preventDefault();
    updateJoystickFromEvent(event);
  });

  const endJoystick = (event) => {
    if (event.pointerId !== activePointerId) return;
    resetJoystick();
  };

  joystickBaseEl.addEventListener('pointerup', endJoystick);
  joystickBaseEl.addEventListener('pointercancel', endJoystick);

  jumpBtnEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    jumpQueued = true;
  });

  sprintBtnEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    sprintActive = !sprintActive;
    if (sprintActive && crouchActive) {
      crouchActive = false;
      updateToggleButton(crouchBtnEl, false);
    }
    updateToggleButton(sprintBtnEl, sprintActive);
  });

  crouchBtnEl.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    crouchActive = !crouchActive;
    if (crouchActive && sprintActive) {
      sprintActive = false;
      updateToggleButton(sprintBtnEl, false);
    }
    updateToggleButton(crouchBtnEl, crouchActive);
  });

  return {
    getInput() {
      const jump = jumpQueued;
      jumpQueued = false;
      return {
        strafe: moveX,
        forward: moveZ,
        jump,
        sprint: sprintActive,
        crouch: crouchActive,
      };
    },
    reset() {
      resetJoystick();
      jumpQueued = false;
    },
  };
}

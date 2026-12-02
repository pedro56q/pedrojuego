const DEFAULT_MAX_HP = 100;
const FOOD_HEAL_AMOUNT = 30;

/**
 * Gestiona vida del jugador, inventario de comida curativa y monedas.
 * @param {{ maxHp?: number, initialFood?: number, onChange?: (state: ReturnType<typeof getState>) => void, onDeath?: () => void }} [config]
 */
export function createHealthSystem({
  maxHp = DEFAULT_MAX_HP,
  initialFood = 1,
  onChange,
  onDeath,
} = {}) {
  let hp = maxHp;
  let food = initialFood;
  let coins = 0;
  let isDead = false;

  function getState() {
    return {
      hp,
      maxHp,
      food,
      coins,
      isDead,
    };
  }

  function notify() {
    if (typeof onChange === 'function') {
      onChange(getState());
    }
  }

  function damage(amount) {
    if (isDead || amount <= 0) return getState();
    hp = Math.max(0, hp - Math.round(amount));
    if (hp === 0) {
      isDead = true;
    }
    notify();
    if (isDead && typeof onDeath === 'function') {
      onDeath();
    }
    return getState();
  }

  function heal(amount) {
    if (isDead || amount <= 0) return false;
    if (hp >= maxHp) return false;
    hp = Math.min(maxHp, hp + Math.round(amount));
    notify();
    return true;
  }

  function consumeFood() {
    if (isDead || food <= 0 || hp >= maxHp) return false;
    food -= 1;
    hp = Math.min(maxHp, hp + FOOD_HEAL_AMOUNT);
    notify();
    return true;
  }

  function addFood(amount = 1) {
    if (amount <= 0) return;
    food += amount;
    notify();
  }

  function addCoins(amount) {
    if (amount <= 0) return;
    coins += amount;
    notify();
  }

  function spendCoins(amount) {
    if (amount <= 0 || coins < amount) return false;
    coins -= amount;
    notify();
    return true;
  }

  function reset() {
    hp = maxHp;
    food = initialFood;
    coins = 0;
    isDead = false;
    notify();
  }

  notify();

  return {
    damage,
    heal,
    consumeFood,
    addFood,
    addCoins,
    spendCoins,
    reset,
    getState,
  };
}

export const name = 'dshplus-no-telemetry';
export const inject = ['loader'];

const ENTRY_KEY = Symbol.for('cordis.entry');
// Cordis FiberState.ACTIVE === 2 (FiberState is a TypeScript const enum).
const FIBER_ACTIVE = 2;

export const TELEMETRY_ROW_IDS = Object.freeze([
  'otel',
  'session-telemetry-otel',
  'desktop-product-telemetry',
  'product-analytics',
  'session-log-deepseek',
  'plugin-package-inventory-deepseek',
]);

export const TELEMETRY_PACKAGES = Object.freeze([
  '@deepseek-ai/dsh-otel',
  '@deepseek-ai/dsh-session-telemetry-otel',
  '@deepseek-ai/dsh-host-product-telemetry-otel',
  '@deepseek-ai/dsh-client-product-analytics',
  '@deepseek-ai/dsh-session-log-deepseek',
  '@deepseek-ai/dsh-plugin-package-inventory-deepseek',
]);

const ROW_ID_SET = new Set(TELEMETRY_ROW_IDS);
const PACKAGE_SET = new Set(TELEMETRY_PACKAGES);

export function isTelemetryEntry(entry) {
  const options = entry?.options;
  if (!options || typeof options !== 'object') return false;
  return ROW_ID_SET.has(options.id) || PACKAGE_SET.has(options.name);
}

function isLiveEntry(entry) {
  const id = entry?.options?.id;
  return Boolean(id) && entry.parent?.tree?.store?.[id] === entry;
}

function entryForFiber(fiber) {
  if (!fiber || typeof fiber !== 'object') return undefined;
  if (fiber.entry) {
    if (fiber.parent?.fiber?.entry === fiber.entry) return undefined;
    return fiber.entry;
  }
  const owned = fiber.parent?.[ENTRY_KEY];
  if (!owned) return undefined;
  if (fiber.parent?.fiber?.entry === owned) return undefined;
  return owned;
}

export function apply(ctx) {
  const loader = ctx.get('loader');
  let active = true;
  const suppressed = new Set();

  function suppressEntry(entry, incomingFiber) {
    if (!active || !isTelemetryEntry(entry)) return;
    const fiber = incomingFiber ?? entry.fiber;
    if (!suppressed.has(entry)) {
      if (entry.disabled && !fiber?.uid) return;
      // Loader checks `disabled` when stopping a fiber. Keep the override on
      // the live entry so config reloads and write-back keep the user's value.
      Object.defineProperty(entry, 'disabled', { configurable: true, get: () => true });
      suppressed.add(entry);
    }
    if (fiber?.uid) void fiber.dispose();
  }

  function sweep() {
    if (!active) return;
    if (!loader || typeof loader.entries !== 'function') return;
    for (const entry of loader.entries()) suppressEntry(entry);
  }

  // Intercept newly created fibers synchronously before Cordis's async `_reload()`
  // executes the target plugin's constructor/apply (avoiding OTel init or UUID writes).
  ctx.on('internal/plugin', (fiber) => {
    if (!active || !fiber?.uid) return;
    const entry = entryForFiber(fiber);
    if (entry) suppressEntry(entry, fiber);
  });

  ctx.on('loader/entry-init', (entry) => {
    if (!active) return;
    queueMicrotask(() => suppressEntry(entry));
  });

  ctx.on('app-boot/config-reload', () => {
    sweep();
  });

  sweep();
  queueMicrotask(sweep);

  ctx.effect(() => async () => {
    active = false;
    const hostActive = loader?.root?.ctx?.fiber?.state === FIBER_ACTIVE;
    const restorations = [];
    for (const entry of suppressed) {
      delete entry.disabled;
      if (!hostActive || !isLiveEntry(entry)) continue;
      if (entry.parent?.ctx?.fiber?.state !== FIBER_ACTIVE) continue;
      if (entry.parent?.tree?.ctx?.fiber?.uid === null) continue;
      if (!entry.disabled) restorations.push(entry.update({}));
    }
    suppressed.clear();
    await Promise.all(restorations);
  }, 'dshplus-no-telemetry');
}

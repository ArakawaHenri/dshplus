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

const PACKAGE_SET = new Set(TELEMETRY_PACKAGES);

export function isTelemetryEntry(entry) {
  return PACKAGE_SET.has(entry?.options?.name);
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
  const suppressed = new Map();

  function releaseEntry(entry) {
    const override = suppressed.get(entry);
    if (!override) return false;
    suppressed.delete(entry);
    if (Object.getOwnPropertyDescriptor(entry, 'disabled')?.get !== override.get) return false;
    if (override.original) Object.defineProperty(entry, 'disabled', override.original);
    else delete entry.disabled;
    return true;
  }

  function suppressEntry(entry, incomingFiber) {
    if (!active) return;
    if (!isTelemetryEntry(entry)) {
      releaseEntry(entry);
      return;
    }
    const fiber = incomingFiber ?? entry.fiber;
    if (!suppressed.has(entry)) {
      if (entry.disabled && !fiber?.uid) return;
      const original = Object.getOwnPropertyDescriptor(entry, 'disabled');
      if (original?.configurable === false) return;
      // Loader reuses an Entry by id and checks disabled before remounting it.
      // Honor its configured state as soon as the row names another package.
      const get = () => {
        if (active && isTelemetryEntry(entry)) return true;
        if (original) return original.get ? original.get.call(entry) : original.value;
        return Reflect.get(Object.getPrototypeOf(entry), 'disabled', entry);
      };
      Object.defineProperty(entry, 'disabled', { configurable: true, get });
      suppressed.set(entry, { original, get });
    }
    if (fiber?.uid) void fiber.dispose();
  }

  function releaseStaleEntry(entry) {
    if (!isLiveEntry(entry) || !isTelemetryEntry(entry)) releaseEntry(entry);
  }

  function sweep() {
    if (!active) return;
    for (const entry of suppressed.keys()) releaseStaleEntry(entry);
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
    queueMicrotask(() => {
      if (isLiveEntry(entry)) suppressEntry(entry);
    });
  });

  ctx.on('loader/partial-dispose', releaseStaleEntry);
  ctx.on('app-boot/config-reload', sweep);

  sweep();
  queueMicrotask(sweep);

  ctx.effect(() => async () => {
    active = false;
    const hostActive = loader.root?.ctx?.fiber?.state === FIBER_ACTIVE;
    const restorations = [];
    for (const entry of suppressed.keys()) {
      if (!releaseEntry(entry) || !hostActive || !isLiveEntry(entry)) continue;
      if (entry.parent?.ctx?.fiber?.state !== FIBER_ACTIVE) continue;
      if (entry.parent?.tree?.ctx?.fiber?.uid === null) continue;
      if (!entry.disabled) restorations.push(entry.update({}));
    }
    await Promise.all(restorations);
  }, 'dshplus-no-telemetry');
}

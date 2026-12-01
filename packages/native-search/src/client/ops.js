export function buildModelToggleOps(snapshot, providerId, modelId, nextEnabled) {
  const path = ['routes', providerId, 'models', modelId, 'nativeSearch'];
  if (!nextEnabled) {
    return [{ op: 'set', path, value: false }];
  }
  const baseModelValue = snapshot?.base?.routes?.[providerId]?.models?.[modelId]?.nativeSearch;
  if (baseModelValue === false) {
    return [{ op: 'set', path, value: true }];
  }
  return [{ op: 'unset', path: ['routes', providerId, 'models', modelId] }];
}

export function buildEnableRouteOps(snapshot, providerId) {
  const baseRouteValue = snapshot?.base?.routes?.[providerId]?.nativeSearch;
  if (baseRouteValue === false) {
    return [{ op: 'set', path: ['routes', providerId, 'nativeSearch'], value: true }];
  }
  return [{ op: 'unset', path: ['routes', providerId, 'nativeSearch'] }];
}

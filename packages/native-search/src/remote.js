export function remoteContribution() {
  const packageName = '@dshplus/native-search';

  return {
    package: packageName,
    descriptors: [
      {
        id: `${packageName}#dshplusNativeSearch/listModels`,
        service: 'dshplusNativeSearch',
        namespace: 'dshplusNativeSearch',
        method: 'listModels',
        invocation: { kind: 'direct' },
        parameters: [],
        result: { mode: 'src-json' },
      },
    ],
  };
}

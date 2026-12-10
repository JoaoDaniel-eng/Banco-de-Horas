// Há uma atualização quando a versão do servidor mudou desde que a página
// foi carregada. Sem versão carregada ou atual, não há como comparar.
export function isNewVersionAvailable(loadedVersion, currentVersion) {
  if (!loadedVersion || !currentVersion) return false;
  return loadedVersion !== currentVersion;
}

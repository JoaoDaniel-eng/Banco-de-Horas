export async function processExpiredObjectBatches(expiredKeys, { deleteBatch, markExpired, warn = console.warn, batchSize = 1000 }) {
  for (let offset = 0; offset < expiredKeys.length; offset += batchSize) {
    const keys = expiredKeys.slice(offset, offset + batchSize);
    await deleteBatch(keys);
    try {
      await markExpired(keys);
    } catch (error) {
      warn(`Não foi possível atualizar o status do lote de backups expirados: ${String(error?.message || error).slice(0, 500)}`);
    }
  }
}

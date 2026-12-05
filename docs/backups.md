
As cópias são criptografadas com AES-256-GCM antes do upload, além da criptografia server-side do bucket. `BACKUP_ENCRYPTION_KEY` é uma chave base64 de exatamente 32 bytes e nunca deve ser armazenada junto aos dumps; mantenha-a em cofre seguro offline com acesso de recuperação controlado. A rotação exige versionar as chaves/metadata para cada geração; não substitua a chave antiga antes de recriptografar ou reter cópias recuperáveis.

Para restaurar, baixe o objeto privado e leia seus metadados `iv` e `auth-tag`; confira o checksum SHA-256 do objeto. Execute `node scripts/decrypt-backup.js <arquivo.aesgcm> <arquivo.dump> <iv-base64> <tag-base64>` com `BACKUP_ENCRYPTION_KEY` no ambiente seguro, depois `pg_restore --list <arquivo.dump>` e prossiga com os passos acima.

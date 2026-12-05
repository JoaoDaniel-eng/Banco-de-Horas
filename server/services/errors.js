// Erro de entrada inválida corrigível pelo usuário (ex.: saída antes da entrada). A API responde 422 com a mensagem.
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 422;
    this.code = 'validation_error';
  }
}

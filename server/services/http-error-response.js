export function httpErrorResponse(error) {
  const status = Number(error?.status);
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    return {
      status,
      body: { error: error.code || 'request_error', message: error.message || 'Revise os dados enviados.' },
    };
  }
  return {
    status: 500,
    body: { error: 'internal_error', message: 'Não foi possível concluir a operação. Verifique os dados e tente novamente.' },
  };
}

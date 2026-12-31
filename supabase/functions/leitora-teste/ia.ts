export const modeloIA = (cadastrado?: string | null) => !cadastrado || /^gpt-4/.test(cadastrado) ? "gpt-6-luna" : cadastrado;
export const limites = (modelo: string, max?: number) =>
  /^gpt-[56]/.test(modelo) ? { reasoning_effort: "none", ...(max ? { max_completion_tokens: max } : {}) } : (max ? { max_tokens: max } : {});

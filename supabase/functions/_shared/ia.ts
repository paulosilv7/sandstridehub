// Modelo de IA do sistema. Os gpt-4* saem do ar em 14/01/2027: segredo antigo ainda cadastrado cai no substituto.
export const modeloIA = (cadastrado?: string | null) => !cadastrado || /^gpt-4/.test(cadastrado) ? "gpt-6-luna" : cadastrado;
// Para ler foto (etiqueta, devolução, comprovante) o Luna troca números: usa o Terra.
export const modeloFoto = (cadastrado?: string | null) => !cadastrado || /^gpt-4/.test(cadastrado) ? "gpt-6.1-terra" : cadastrado;
// Sem raciocínio: é o que aceita temperatura e ferramentas neste endereço.
export const limites = (modelo: string, max?: number) =>
  /^gpt-[56]/.test(modelo) ? { reasoning_effort: "none", ...(max ? { max_completion_tokens: max } : {}) } : (max ? { max_tokens: max } : {});

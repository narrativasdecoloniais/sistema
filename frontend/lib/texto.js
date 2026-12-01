// Normalização de texto para busca — sem acento e sem caixa. Mora aqui (e
// não dentro da lib de um módulo) porque é usada pela busca dos Anais e pela
// da programação pública.
export function normalizarBusca(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

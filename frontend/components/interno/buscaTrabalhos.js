import { normalizarTexto } from "./useTabela";

// Casamento da busca global das tabelas de trabalhos (Recebimento, Avaliação,
// Resultado e Apresentação): título mais nome e e-mail de cada autor. Vai como
// `busca` em useTabela porque os autores não são coluna dessas tabelas — ou
// aparecem só como contagem —, então o casamento padrão, que varre o texto das
// colunas, não os acharia.
//
// É função de módulo, já estável, então não precisa de useCallback no painel.
export default function casaTituloOuAutor(trabalho, termo) {
  const alvo = normalizarTexto(termo);
  if (normalizarTexto(trabalho.titulo).includes(alvo)) return true;
  return trabalho.autores.some((autor) => normalizarTexto(`${autor.nome} ${autor.email}`).includes(alvo));
}

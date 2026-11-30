"use client";

import { useMemo, useState } from "react";

// Ordenação e filtro client-side das tabelas da área interna.
//
// Cada coluna é descrita por:
//   chave    — identificador único na tabela
//   rotulo   — texto do cabeçalho
//   valor    — (linha) => string | number | null; usado na ordenação
//   texto    — (linha) => string; alvo do filtro de texto (padrão: String(valor))
//   filtro   — "texto" (padrão) ou "select" (colunas vindas de enum/catálogo
//              fechado; multiseleção — a linha passa se casar com qualquer
//              um dos valores marcados)
//   opcoes   — [{ valor, rotulo }] do select; sem isso, derivadas dos valores distintos
//   corresponde — (linha, valorSelecionado) => boolean; filtro de select customizado,
//                 chamado uma vez por valor marcado
//                 (padrão: compara com `valor(linha)`)
//   exportar — (linha) => string | number; valor na planilha exportada
//              (padrão: `texto`, se houver, senão `valor`)
//   classe   — className extra aplicada ao <th>
//
// Além dos filtros por coluna, há uma busca global (`busca`): a linha passa se
// o termo casar com o texto de qualquer coluna. É o único controle de filtro
// sempre visível no celular — os por coluna ficam no painel recolhido do
// <CabecalhoTabela>.
//
// `opcoes.busca` — (linha, termo) => boolean: substitui o casamento padrão da
// busca global quando a tabela precisa procurar em dados que não são coluna
// (ex.: CPF/documento em InscricoesAtividadePainel). Recebe o termo cru, já sem
// espaço nas pontas, e só é chamado quando há termo. Precisa ser estável
// (useCallback), porque entra nas dependências da filtragem.

export function normalizarTexto(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const colador = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

function comparar(a, b) {
  const aVazio = a === null || a === undefined || a === "";
  const bVazio = b === null || b === undefined || b === "";
  // Vazios sempre no fim, independente da direção.
  if (aVazio || bVazio) return aVazio === bVazio ? 0 : aVazio ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return colador.compare(String(a), String(b));
}

// Texto: string não vazia. Select: array com pelo menos um valor marcado.
function filtroAtivo(termo) {
  if (Array.isArray(termo)) return termo.length > 0;
  return termo !== undefined && termo !== "";
}

// Texto que o filtro de coluna e a busca global comparam.
function alvoDeTexto(coluna, linha) {
  return coluna.texto ? coluna.texto(linha) : coluna.valor(linha);
}

export function valorExportado(coluna, linha) {
  const valor = coluna.exportar
    ? coluna.exportar(linha)
    : coluna.texto
      ? coluna.texto(linha)
      : coluna.valor(linha);
  return valor === null || valor === undefined ? "" : valor;
}

export function opcoesDaColuna(coluna, linhas) {
  if (coluna.opcoes) return coluna.opcoes;

  const distintos = new Set();
  linhas.forEach((linha) => {
    const valor = coluna.valor(linha);
    if (valor !== null && valor !== undefined && valor !== "") distintos.add(valor);
  });
  return [...distintos].sort(comparar).map((valor) => ({ valor, rotulo: String(valor) }));
}

export default function useTabela(linhas, colunas, { busca: casaBusca } = {}) {
  const [ordenacao, setOrdenacao] = useState({ chave: null, direcao: null });
  const [filtros, setFiltros] = useState({});
  const [busca, setBusca] = useState("");

  function alternarOrdenacao(chave) {
    setOrdenacao((atual) => {
      if (atual.chave !== chave) return { chave, direcao: "asc" };
      if (atual.direcao === "asc") return { chave, direcao: "desc" };
      return { chave: null, direcao: null };
    });
  }

  // Usada pelo seletor "Ordenar por" do celular, onde não há rótulo de coluna
  // pra clicar.
  function definirOrdenacao(chave, direcao) {
    setOrdenacao(chave ? { chave, direcao: direcao || "asc" } : { chave: null, direcao: null });
  }

  function definirFiltro(chave, valor) {
    setFiltros((atual) => ({ ...atual, [chave]: valor }));
  }

  function limparFiltros() {
    setFiltros({});
    setBusca("");
  }

  const linhasVisiveis = useMemo(() => {
    const ativos = colunas
      .map((coluna) => ({ coluna, termo: filtros[coluna.chave] }))
      .filter(({ termo }) => filtroAtivo(termo));

    let resultado = linhas.filter((linha) =>
      ativos.every(({ coluna, termo }) => {
        if (coluna.filtro === "select") {
          return termo.some((selecionado) =>
            coluna.corresponde
              ? coluna.corresponde(linha, selecionado)
              : String(coluna.valor(linha)) === String(selecionado)
          );
        }
        return normalizarTexto(alvoDeTexto(coluna, linha)).includes(normalizarTexto(termo.trim()));
      })
    );

    const termoBusca = busca.trim();
    if (termoBusca && casaBusca) {
      resultado = resultado.filter((linha) => casaBusca(linha, termoBusca));
    } else if (termoBusca) {
      const normalizado = normalizarTexto(termoBusca);
      resultado = resultado.filter((linha) =>
        colunas.some((coluna) => normalizarTexto(alvoDeTexto(coluna, linha)).includes(normalizado))
      );
    }

    const colunaOrdenada = colunas.find((coluna) => coluna.chave === ordenacao.chave);
    if (colunaOrdenada) {
      const fator = ordenacao.direcao === "desc" ? -1 : 1;
      resultado = [...resultado].sort((a, b) => {
        const va = colunaOrdenada.valor(a);
        const vb = colunaOrdenada.valor(b);
        const vazio = (v) => v === null || v === undefined || v === "";
        // Mantém vazios no fim também na ordem decrescente.
        if (vazio(va) || vazio(vb)) return comparar(va, vb);
        return comparar(va, vb) * fator;
      });
    }

    return resultado;
  }, [linhas, colunas, filtros, busca, casaBusca, ordenacao]);

  // Só os filtros por coluna: a busca global tem campo próprio visível, então
  // não entra no contador do botão que abre o painel.
  const quantidadeFiltrosAtivos = colunas.filter((coluna) => filtroAtivo(filtros[coluna.chave])).length;
  const temFiltroAtivo = quantidadeFiltrosAtivos > 0 || busca.trim() !== "";

  return {
    colunas,
    linhas,
    linhasVisiveis,
    ordenacao,
    alternarOrdenacao,
    definirOrdenacao,
    filtros,
    definirFiltro,
    busca,
    definirBusca: setBusca,
    limparFiltros,
    temFiltroAtivo,
    quantidadeFiltrosAtivos,
  };
}

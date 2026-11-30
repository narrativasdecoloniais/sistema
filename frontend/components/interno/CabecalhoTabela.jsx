"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Search, SlidersHorizontal, X } from "lucide-react";
import CampoMultiSelect from "./CampoMultiSelect";
import { opcoesDaColuna } from "./useTabela";
import styles from "./CabecalhoTabela.module.scss";

// <thead> das tabelas da área interna: cada coluna ganha ordenação (clique no
// rótulo: crescente → decrescente → sem ordem) e um filtro logo abaixo —
// multiselect para colunas de enum/catálogo fechado, texto para as demais. A coluna
// de ações (quando existe) não é ordenável nem filtrável.
//
// No celular um controle por coluna empilhava acima dos cartões e ocupava mais
// de uma tela antes do primeiro registro, então essa linha é trocada pelos
// <ControlesMobile>: busca global sempre visível, os filtros por coluna e a
// ordenação num painel recolhido, e o que está ativo em pílulas removíveis.
//
// Com `selecao` (useSelecaoLinhas), ganha uma coluna inicial de checkbox que
// marca/desmarca todas as linhas visíveis — cada linha usa <CelulaSelecao>.
//
// `comBusca={false}` tira o campo de busca da barra do celular: é pro painel que
// já mostra uma busca própria acima da tabela, ligada ao mesmo `tabela.busca`
// (ver InscricoesAtividadePainel), pra não haver dois campos iguais na tela.
export default function CabecalhoTabela({
  tabela,
  idTabela,
  comAcoes = true,
  comBusca = true,
  classeAcoes,
  selecao,
}) {
  const { colunas, ordenacao, alternarOrdenacao } = tabela;
  const totalColunas = colunas.length + (selecao ? 1 : 0) + (comAcoes ? 1 : 0);

  return (
    <thead className={styles.cabecalho}>
      <tr className={styles.linhaMobile}>
        <th colSpan={totalColunas}>
          <ControlesMobile tabela={tabela} idTabela={idTabela} selecao={selecao} comBusca={comBusca} />
        </th>
      </tr>

      <tr className={styles.linhaColunas}>
        {selecao && (
          <th className={styles.colunaSelecao}>
            <CaixaSelecao
              marcada={selecao.todosMarcados}
              indeterminada={selecao.algunsMarcados}
              onChange={selecao.alternarTodos}
              rotulo="Selecionar todas as linhas visíveis"
            />
          </th>
        )}
        {colunas.map((coluna) => {
          const direcao = ordenacao.chave === coluna.chave ? ordenacao.direcao : null;
          const Icone = direcao === "asc" ? ArrowUp : direcao === "desc" ? ArrowDown : ArrowUpDown;

          return (
            <th
              key={coluna.chave}
              className={coluna.classe}
              aria-sort={direcao === "asc" ? "ascending" : direcao === "desc" ? "descending" : "none"}
            >
              <button
                type="button"
                className={`${styles.botaoOrdenar} ${direcao ? styles.botaoOrdenarAtivo : ""}`}
                onClick={() => alternarOrdenacao(coluna.chave)}
              >
                {coluna.rotulo}
                <Icone size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>

              <FiltroColuna tabela={tabela} coluna={coluna} id={`${idTabela}-filtro-${coluna.chave}`} />
            </th>
          );
        })}
        {comAcoes && (
          <th className={`${classeAcoes || ""} ${styles.colunaAcoes}`}>
            <span className={styles.rotuloAcoes}>Ações</span>
          </th>
        )}
      </tr>
    </thead>
  );
}

// Filtro de uma coluna: multiselect pros valores fechados, busca de texto pro
// resto. No celular (`mobile`) ganha rótulo próprio, já que não há cabeçalho de
// coluna acima pra nomeá-lo.
function FiltroColuna({ tabela, coluna, id, mobile = false }) {
  const { linhas, filtros, definirFiltro } = tabela;

  if (coluna.filtro === "select") {
    return (
      <CampoMultiSelect
        id={id}
        compacto={!mobile}
        rotulo={mobile ? coluna.rotulo : undefined}
        aria-label={mobile ? undefined : `Filtrar por ${coluna.rotulo}`}
        value={filtros[coluna.chave] ?? []}
        onChange={(valores) => definirFiltro(coluna.chave, valores)}
        options={opcoesDaColuna(coluna, linhas)}
        optionLabel="rotulo"
        optionValue="valor"
        placeholder="Todos"
      />
    );
  }

  const campo = (
    <input
      id={id}
      type="search"
      className={`${styles.filtro} ${mobile ? styles.filtroMobile : ""}`}
      aria-label={mobile ? undefined : `Filtrar por ${coluna.rotulo}`}
      placeholder="Filtrar..."
      value={filtros[coluna.chave] ?? ""}
      onChange={(evento) => definirFiltro(coluna.chave, evento.target.value)}
    />
  );

  if (!mobile) return campo;

  return (
    <div className={styles.grupoMobile}>
      <label htmlFor={id} className={styles.rotuloMobile}>
        {coluna.rotulo}
      </label>
      {campo}
    </div>
  );
}

// Uma pílula por valor de filtro ativo, pro estado não ficar escondido atrás do
// botão que fecha o painel. A busca global não entra: o campo dela fica à vista.
function pilhasDeFiltro({ colunas, linhas, filtros, definirFiltro }) {
  const pilhas = [];

  colunas.forEach((coluna) => {
    const termo = filtros[coluna.chave];

    if (coluna.filtro === "select") {
      if (!Array.isArray(termo) || termo.length === 0) return;
      const opcoes = opcoesDaColuna(coluna, linhas);

      termo.forEach((valor) => {
        const opcao = opcoes.find((item) => String(item.valor) === String(valor));
        pilhas.push({
          id: `${coluna.chave}:${valor}`,
          rotulo: coluna.rotulo,
          valor: opcao ? opcao.rotulo : String(valor),
          remover: () =>
            definirFiltro(
              coluna.chave,
              termo.filter((item) => String(item) !== String(valor))
            ),
        });
      });
      return;
    }

    if (typeof termo === "string" && termo.trim() !== "") {
      pilhas.push({
        id: coluna.chave,
        rotulo: coluna.rotulo,
        valor: termo,
        remover: () => definirFiltro(coluna.chave, ""),
      });
    }
  });

  return pilhas;
}

function ControlesMobile({ tabela, idTabela, selecao, comBusca }) {
  const {
    colunas,
    busca,
    definirBusca,
    limparFiltros,
    quantidadeFiltrosAtivos,
    ordenacao,
    definirOrdenacao,
  } = tabela;
  const [aberto, setAberto] = useState(false);
  const idPainel = `${idTabela}-filtros-mobile`;
  const pilhas = pilhasDeFiltro(tabela);
  const IconeDirecao = ordenacao.direcao === "desc" ? ArrowDown : ArrowUp;

  return (
    <div className={styles.controlesMobile}>
      <div className={styles.barraMobile}>
        {comBusca && (
          <span className={styles.campoBusca}>
            <Search size={16} strokeWidth={1.5} aria-hidden="true" />
            <input
              type="search"
              value={busca}
              onChange={(evento) => definirBusca(evento.target.value)}
              aria-label="Buscar em todas as colunas"
              placeholder="Buscar..."
            />
          </span>
        )}

        <button
          type="button"
          className={`${styles.botaoFiltros} ${quantidadeFiltrosAtivos > 0 ? styles.botaoFiltrosAtivo : ""}`}
          onClick={() => setAberto((atual) => !atual)}
          aria-expanded={aberto}
          aria-controls={idPainel}
        >
          <SlidersHorizontal size={16} strokeWidth={1.5} aria-hidden="true" />
          Filtros
          {quantidadeFiltrosAtivos > 0 && <span className={styles.contador}>{quantidadeFiltrosAtivos}</span>}
        </button>
      </div>

      <div id={idPainel} className={styles.painelFiltros} hidden={!aberto}>
        <div className={styles.grupoMobile}>
          <label htmlFor={`${idPainel}-ordenar`} className={styles.rotuloMobile}>
            Ordenar por
          </label>
          <div className={styles.linhaOrdenar}>
            <select
              id={`${idPainel}-ordenar`}
              className={styles.seletorOrdenar}
              value={ordenacao.chave ?? ""}
              onChange={(evento) => definirOrdenacao(evento.target.value || null, ordenacao.direcao)}
            >
              <option value="">Sem ordem</option>
              {colunas.map((coluna) => (
                <option key={coluna.chave} value={coluna.chave}>
                  {coluna.rotulo}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={styles.botaoDirecao}
              disabled={!ordenacao.chave}
              onClick={() => definirOrdenacao(ordenacao.chave, ordenacao.direcao === "asc" ? "desc" : "asc")}
            >
              <IconeDirecao size={15} strokeWidth={1.5} aria-hidden="true" />
              {ordenacao.direcao === "desc" ? "Decrescente" : "Crescente"}
            </button>
          </div>
        </div>

        <div className={styles.gradeFiltros}>
          {colunas.map((coluna) => (
            <FiltroColuna
              key={coluna.chave}
              tabela={tabela}
              coluna={coluna}
              id={`${idTabela}-filtro-mobile-${coluna.chave}`}
              mobile
            />
          ))}
        </div>
      </div>

      {pilhas.length > 0 && (
        <div className={styles.pilhas}>
          {pilhas.map((pilha) => (
            <button key={pilha.id} type="button" className={styles.pilha} onClick={pilha.remover}>
              <span className={styles.pilhaRotulo}>{pilha.rotulo}:</span>
              <span className={styles.pilhaValor}>{pilha.valor}</span>
              <X size={13} strokeWidth={2} aria-hidden="true" />
              <span className={styles.apenasLeitor}>Remover filtro</span>
            </button>
          ))}
          <button type="button" className={styles.botaoLimpar} onClick={limparFiltros}>
            Limpar
          </button>
        </div>
      )}

      {selecao && (
        <label className={styles.selecaoTudo}>
          <CaixaSelecao
            marcada={selecao.todosMarcados}
            indeterminada={selecao.algunsMarcados}
            onChange={selecao.alternarTodos}
          />
          Selecionar tudo
        </label>
      )}
    </div>
  );
}

function CaixaSelecao({ marcada, indeterminada = false, onChange, rotulo }) {
  const ref = useRef(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminada;
  }, [indeterminada]);

  return (
    <input
      ref={ref}
      type="checkbox"
      className={styles.caixaSelecao}
      checked={marcada}
      onChange={onChange}
      aria-label={rotulo}
    />
  );
}

export function CelulaSelecao({ selecao, id, rotulo }) {
  return (
    <td className={styles.colunaSelecao} data-rotulo="Selecionar">
      <CaixaSelecao marcada={selecao.estaSelecionado(id)} onChange={() => selecao.alternar(id)} rotulo={rotulo} />
    </td>
  );
}

// Linha exibida no <tbody> quando os filtros não deixam nenhum resultado.
export function LinhaSemResultado({ tabela, colSpan }) {
  return (
    <tr className={styles.linhaSemResultado}>
      <td colSpan={colSpan}>
        Nenhum resultado para os filtros aplicados.{" "}
        <button type="button" className={styles.botaoLimpar} onClick={tabela.limparFiltros}>
          Limpar filtros
        </button>
      </td>
    </tr>
  );
}

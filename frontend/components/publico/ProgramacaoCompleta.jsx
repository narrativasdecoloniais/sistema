"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import FaixaLateral from "@/components/publico/FaixaLateral";
import Marcador from "@/components/publico/Marcador";
import ModalConfirmacaoPublico from "@/components/publico/ModalConfirmacaoPublico";
import { useToast } from "@/components/publico/ToastProvider";
import { agruparAtividadesPorDia, haSobreposicao } from "@/lib/inscricao";
import {
  formatarDiaAtividade,
  formatarHoraCurta,
  formatarLocalEdicao,
  formatarPeriodoEdicao,
} from "@/lib/publico";
import { avisoAtividade } from "@/lib/avisoAtividade";
import { estiloCoresPersonalizadas } from "@/lib/cores";
import { paraNumeroRomano } from "@/lib/romanos";
import { hojeIngenuo } from "@/lib/horarioBrasilia";
import { baixarPdfProgramacao } from "@/lib/pdfProgramacao";
import {
  buscarInscricaoEdicao,
  cancelarInscricaoAtividade,
  salvarInscricao,
} from "@/lib/participanteInscricoes";
import {
  FILTROS_VAZIOS,
  OPCOES_HORARIO,
  TODOS_OS_DIAS,
  ancoraDoDia,
  diaDaAncora,
  diaVisivel,
  duraODiaTodo,
  filtrarProgramacao,
  linkDaAtividade,
  locaisDaProgramacao,
  metaDaAtividade,
  temFiltroAtivo,
  textoBuscavelDaAtividade,
  tiposDaProgramacao,
  vagasDaAtividade,
} from "@/lib/programacao";
import styles from "./ProgramacaoCompleta.module.scss";

const ROTULO_STATUS = {
  CONFIRMADA: "Você está inscrito(a)",
  LISTA_ESPERA: "Você está na lista de espera",
};

function capitalizar(texto) {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

// Horário próprio da atividade; quando ela atravessa a meia-noite o fim
// precisa dizer em que dia cai (mesma regra do PDF).
function fimComDia(atividade) {
  const mesmoDia =
    new Date(atividade.inicioAtividade).toISOString().slice(0, 10) ===
    new Date(atividade.fimAtividade).toISOString().slice(0, 10);
  const hora = formatarHoraCurta(atividade.fimAtividade);
  return mesmoDia ? hora : `${hora} (${formatarDiaAtividade(atividade.fimAtividade).dataCurta})`;
}

// Programação completa da edição: um dia por vez (todos de uma vez ficava uma
// listagem imensa; "Todos os dias" continua à mão), sem carrossel por horário,
// com filtros, PDF e, para quem está logado, a situação da própria inscrição
// em cada atividade. Serve ao visitante e ao participante:
// é a mesma página nos dois casos.
export default function ProgramacaoCompleta({ edicao, atividades, temEdicaoAtual = false, logado = false }) {
  const { notificar } = useToast();

  const [filtros, setFiltros] = useState(FILTROS_VAZIOS);
  const [diaEscolhido, setDiaEscolhido] = useState(null);
  const [estado, setEstado] = useState(null);
  const [salvando, setSalvando] = useState(null);
  const [cancelando, setCancelando] = useState(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  const edicaoId = edicao?.id;
  const podeInscrever = Boolean(temEdicaoAtual && edicao?.inscricoesAbertas);

  const carregarInscricao = useCallback(async () => {
    if (!logado || !edicaoId) return;
    try {
      setEstado(await buscarInscricaoEdicao(edicaoId));
    } catch {
      // Visitante sem sessão válida continua vendo a programação pública —
      // a situação da inscrição é um extra, não o conteúdo da página.
      setEstado(null);
    }
  }, [logado, edicaoId]);

  useEffect(() => {
    carregarInscricao();
  }, [carregarInscricao]);

  const tipos = useMemo(() => tiposDaProgramacao(atividades), [atividades]);
  const locais = useMemo(() => locaisDaProgramacao(atividades), [atividades]);
  const textosPorId = useMemo(
    () => new Map(atividades.map((atividade) => [atividade.id, textoBuscavelDaAtividade(atividade)])),
    [atividades]
  );

  // Inscrições da pessoa nesta edição, por atividade.
  const minhas = useMemo(() => {
    const porAtividade = new Map();
    for (const inscricao of estado?.inscricaoAtual?.inscricoesAtividade || []) {
      porAtividade.set(inscricao.atividade.id, inscricao);
    }
    return porAtividade;
  }, [estado]);

  // Vagas restantes vêm do estado da inscrição (só o backend sabe quantas
  // sobraram); o payload público traz só o total de vagas da atividade.
  const vagasPorAtividade = useMemo(
    () => new Map((estado?.atividades || []).map((atividade) => [atividade.id, atividade])),
    [estado]
  );

  const filtradas = useMemo(
    () => filtrarProgramacao(atividades, filtros, textosPorId, new Set(minhas.keys())),
    [atividades, filtros, textosPorId, minhas]
  );
  const dias = useMemo(() => agruparAtividadesPorDia(filtradas), [filtradas]);
  const todosOsDias = useMemo(() => agruparAtividadesPorDia(atividades), [atividades]);

  const diaAtivo = diaVisivel(dias, diaEscolhido, hojeIngenuo());
  const diasNaTela = diaAtivo === TODOS_OS_DIAS ? dias : dias.filter((dia) => dia.chave === diaAtivo);

  // O dia vai na URL (#dia-AAAA-MM-DD), para voltar da página de uma atividade
  // ou compartilhar o link sem cair em outro dia.
  useEffect(() => {
    const chave = diaDaAncora(window.location.hash);
    if (chave) setDiaEscolhido(chave);
  }, []);

  function escolherDia(chave) {
    setDiaEscolhido(chave);
    window.history.replaceState(window.history.state, "", `#${ancoraDoDia(chave)}`);
  }

  function alterarFiltro(campo, valor) {
    setFiltros((atual) => ({ ...atual, [campo]: valor }));
  }

  // Conflito de horário com o que a pessoa já tem — o servidor é a
  // autoridade (409), isto só evita o clique perdido, como no seletor de
  // atividades da inscrição.
  function conflitoCom(atividade) {
    for (const inscricao of minhas.values()) {
      if (inscricao.atividade.id === atividade.id) continue;
      if (haSobreposicao(inscricao.atividade, atividade)) return inscricao.atividade.nome;
    }
    return null;
  }

  async function inscrever(atividade) {
    setSalvando(atividade.id);
    try {
      const resultado = await salvarInscricao(edicaoId, [atividade.id]);
      const nova = resultado.inscricoesAtividade.find((item) => resultado.novas.includes(item.id));
      await carregarInscricao();
      notificar(
        nova?.status === "LISTA_ESPERA"
          ? `Você entrou na lista de espera de "${atividade.nome}".`
          : `Inscrição confirmada em "${atividade.nome}".`
      );
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(null);
    }
  }

  async function confirmarCancelamento() {
    const inscricao = cancelando;
    setSalvando(inscricao.atividade.id);
    try {
      await cancelarInscricaoAtividade(edicaoId, inscricao.id);
      await carregarInscricao();
      notificar(`Inscrição cancelada em "${inscricao.atividade.nome}".`);
      setCancelando(null);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(null);
    }
  }

  async function baixarPdf() {
    setGerandoPdf(true);
    try {
      await baixarPdfProgramacao(edicao, filtradas);
    } catch {
      notificar("Não foi possível gerar o PDF. Tente novamente.", "erro");
    } finally {
      setGerandoPdf(false);
    }
  }

  const corFundo = edicao?.corFundoAgenda || "PAPEL";
  const opacidadeFundo = edicao?.opacidadeFundoAgenda ?? 100;
  const corTexto = edicao?.corTextoAgenda || "TINTA";
  const corBuzio = edicao?.corBuzioAgenda || "BUZIO";
  const mostrarFaixa = edicao?.mostrarFaixaAgenda ?? true;

  const faixaHeroTipoDesktop = edicao?.faixaHeroTipoDesktop || "COR";
  const corFaixaHeroDesktop = edicao?.corFaixaHeroDesktop || "OCRE";
  const faixaHeroTipoMobile = edicao?.faixaHeroTipoMobile || "COR";
  const corFaixaHeroMobile = edicao?.corFaixaHeroMobile || "OCRE";

  // Mesmo cálculo de DetalheAtividade.jsx: a largura da faixa entra no
  // padding da página e zera por eixo quando não há faixa naquele breakpoint.
  const estiloFaixaLateral = {
    ...(edicao?.imagemFaixaHeroDesktop
      ? { "--imagem-faixa-hero-desktop": `url(${edicao.imagemFaixaHeroDesktop})` }
      : {}),
    ...(edicao?.imagemFaixaHeroMobile
      ? { "--imagem-faixa-hero-mobile": `url(${edicao.imagemFaixaHeroMobile})` }
      : {}),
    "--largura-faixa-hero-mobile-valor": `${edicao?.larguraFaixaHeroMobile ?? 40}px`,
    "--largura-faixa-hero-desktop-valor": `${edicao?.larguraFaixaHeroDesktop ?? 96}px`,
    ...estiloCoresPersonalizadas({
      "--cor-faixa-hero-desktop": corFaixaHeroDesktop,
      "--cor-faixa-hero-mobile": corFaixaHeroMobile,
    }),
  };

  const estiloPagina = {
    "--opacidade-fundo-secao": `${opacidadeFundo}%`,
    ...estiloFaixaLateral,
    "--largura-faixa-hero-mobile-valor":
      mostrarFaixa && faixaHeroTipoMobile !== "NENHUMA"
        ? estiloFaixaLateral["--largura-faixa-hero-mobile-valor"]
        : "0px",
    "--largura-faixa-hero-desktop-valor":
      mostrarFaixa && faixaHeroTipoDesktop !== "NENHUMA"
        ? estiloFaixaLateral["--largura-faixa-hero-desktop-valor"]
        : "0px",
    ...estiloCoresPersonalizadas({
      "--cor-fundo-secao-base": corFundo,
      "--cor-texto-secao": corTexto,
      "--cor-buzio-secao": corBuzio,
    }),
  };

  const periodo = [formatarPeriodoEdicao(edicao?.dataInicio, edicao?.dataFim), formatarLocalEdicao(edicao)]
    .filter(Boolean)
    .join(" · ");

  return (
    <article
      className={styles.pagina}
      data-cor-fundo={corFundo}
      data-cor-texto={corTexto}
      data-cor-buzio={corBuzio}
      style={estiloPagina}
    >
      {mostrarFaixa && (
        <FaixaLateral
          estilo={estiloFaixaLateral}
          corDesktop={corFaixaHeroDesktop}
          corMobile={corFaixaHeroMobile}
          tipoDesktop={faixaHeroTipoDesktop}
          tipoMobile={faixaHeroTipoMobile}
        />
      )}

      <div className={styles.paginaConteudo}>
        <Marcador />
        <div className={styles.paginaCorpo}>
          <header className={styles.cabecalho}>
            {edicao?.numero && (
              <span className={styles.eyebrow}>{paraNumeroRomano(edicao.numero)} edição</span>
            )}
            <h1 className={`${styles.titulo} stencil`}>Programação completa</h1>
            {periodo && <p className={styles.subtitulo}>{periodo}</p>}
            {logado && (
              <Link href="/participante" className={styles.voltarParticipante}>
                ← Voltar para a área do participante
              </Link>
            )}
          </header>

          {atividades.length === 0 ? (
            <p className={styles.vazio}>
              A programação desta edição está sendo organizada — as atividades aparecem aqui assim que
              publicadas.
            </p>
          ) : (
            <>
              {podeInscrever && !logado && (
                <p className={styles.chamada}>
                  As inscrições estão abertas.{" "}
                  <Link href="/inscricao" className={styles.chamadaLink}>
                    Entre ou cadastre-se para se inscrever
                  </Link>{" "}
                  e esta página passa a mostrar em quais atividades você está.
                </p>
              )}

              <section className={styles.ferramentas} aria-label="Filtros da programação">
                <div className={styles.campos}>
                  <label className={styles.campo}>
                    <span className={styles.rotuloCampo}>Buscar</span>
                    <input
                      type="search"
                      value={filtros.busca}
                      onChange={(evento) => alterarFiltro("busca", evento.target.value)}
                      placeholder="Nome, tema, local ou quem conduz"
                      className={styles.entrada}
                    />
                  </label>

                  <label className={styles.campo}>
                    <span className={styles.rotuloCampo}>Tipo</span>
                    <select
                      value={filtros.tipo}
                      onChange={(evento) => alterarFiltro("tipo", evento.target.value)}
                      className={styles.entrada}
                    >
                      <option value="">Todos</option>
                      {tipos.map((tipo) => (
                        <option key={tipo.id} value={tipo.id}>
                          {tipo.nome}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className={styles.campo}>
                    <span className={styles.rotuloCampo}>Horário</span>
                    <select
                      value={filtros.horario}
                      onChange={(evento) => alterarFiltro("horario", evento.target.value)}
                      className={styles.entrada}
                    >
                      <option value="">Todos</option>
                      {OPCOES_HORARIO.map((opcao) => (
                        <option key={opcao.valor} value={opcao.valor}>
                          {opcao.rotulo}
                        </option>
                      ))}
                    </select>
                  </label>

                  {locais.length > 0 && (
                    <label className={styles.campo}>
                      <span className={styles.rotuloCampo}>Local</span>
                      <select
                        value={filtros.local}
                        onChange={(evento) => alterarFiltro("local", evento.target.value)}
                        className={styles.entrada}
                      >
                        <option value="">Todos</option>
                        {locais.map((local) => (
                          <option key={local} value={local}>
                            {local}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className={styles.linhaAcoes}>
                  {minhas.size > 0 && (
                    <label className={styles.alternador}>
                      <input
                        type="checkbox"
                        checked={filtros.minhas}
                        onChange={(evento) => alterarFiltro("minhas", evento.target.checked)}
                      />
                      Só as minhas atividades
                    </label>
                  )}
                  {temFiltroAtivo(filtros) && (
                    <button type="button" className={styles.limpar} onClick={() => setFiltros(FILTROS_VAZIOS)}>
                      Limpar filtros
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.botaoPdf}
                    onClick={baixarPdf}
                    disabled={gerandoPdf || filtradas.length === 0}
                  >
                    {gerandoPdf ? "Gerando PDF…" : "Baixar programação (PDF)"}
                  </button>
                </div>

                {temFiltroAtivo(filtros) && (
                  <p className={styles.notaPdf}>
                    {filtradas.length === 0
                      ? "Nenhuma atividade no filtro atual."
                      : `${filtradas.length} de ${atividades.length} atividades — o PDF sai com o que está filtrado.`}
                  </p>
                )}
              </section>

              {todosOsDias.length > 1 && (
                <nav className={styles.diasAtalho} aria-label="Escolher o dia">
                  {todosOsDias.map((dia) => {
                    const { diaSemana, dataCurta, completo } = formatarDiaAtividade(dia.inicioIso);
                    const total = dias.find((filtrado) => filtrado.chave === dia.chave)?.atividades.length || 0;
                    return (
                      <button
                        key={dia.chave}
                        type="button"
                        onClick={() => escolherDia(dia.chave)}
                        disabled={total === 0}
                        aria-pressed={diaAtivo === dia.chave}
                        aria-label={`${completo}: ${total === 1 ? "1 atividade" : `${total} atividades`}`}
                        className={styles.atalhoDia}
                      >
                        <span className={styles.atalhoDiaSemana}>{diaSemana}</span>
                        <span className={styles.atalhoDataCurta}>{dataCurta}</span>
                        {temFiltroAtivo(filtros) && <span className={styles.atalhoTotal}>{total}</span>}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => escolherDia(TODOS_OS_DIAS)}
                    aria-pressed={diaAtivo === TODOS_OS_DIAS}
                    className={`${styles.atalhoDia} ${styles.atalhoTodos}`}
                  >
                    Todos os dias
                  </button>
                </nav>
              )}

              {dias.length === 0 ? (
                <p className={styles.vazio}>
                  Nenhuma atividade encontrada com esses filtros.{" "}
                  <button type="button" className={styles.limparEmLinha} onClick={() => setFiltros(FILTROS_VAZIOS)}>
                    Limpar filtros
                  </button>
                </p>
              ) : (
                diasNaTela.map((dia) => (
                  <section key={dia.chave} className={styles.dia}>
                    <h2 className={styles.rotuloDia}>
                      {capitalizar(formatarDiaAtividade(dia.inicioIso).completo)}
                    </h2>

                    <ul className={styles.lista}>
                      {/* As do dia todo vão para o fim: não disputam o topo com a agenda por horário. */}
                      {[...dia.atividades].sort((a, b) => duraODiaTodo(a) - duraODiaTodo(b)).map((atividade) => {
                        const inscricao = minhas.get(atividade.id);
                        const comVagas = vagasPorAtividade.get(atividade.id);
                        const conflito = inscricao ? null : conflitoCom(atividade);
                        const href = linkDaAtividade(atividade, { temEdicaoAtual, edicaoSlug: edicao?.slug });
                        const meta = metaDaAtividade(atividade);
                        const aviso = avisoAtividade(atividade, "PROGRAMACAO");

                        return (
                          <li key={atividade.id} className={styles.item}>
                            <div className={styles.horario}>
                              <span className={styles.horaInicio}>
                                {formatarHoraCurta(atividade.inicioAtividade)}
                              </span>
                              <span className={styles.horaFim}>{fimComDia(atividade)}</span>
                              {duraODiaTodo(atividade) && <span className={styles.diaTodo}>O dia todo</span>}
                            </div>

                            <div className={styles.corpo}>
                              <span className={styles.tipo}>{atividade.tipoAtividade?.nome}</span>
                              <h3 className={styles.nome}>
                                {href ? (
                                  <Link href={href} className={styles.linkNome}>
                                    {atividade.nome}
                                  </Link>
                                ) : (
                                  atividade.nome
                                )}
                              </h3>
                              {meta && <p className={styles.meta}>{meta}</p>}
                              {(atividade.pessoas || []).length > 0 && (
                                <p className={styles.pessoas}>
                                  {atividade.pessoas.map((pessoa) => pessoa.nome).join(", ")}
                                </p>
                              )}
                              {aviso && <p className={styles.aviso}>{aviso}</p>}
                              <p className={styles.vagas}>{vagasDaAtividade(atividade)}</p>
                            </div>

                            <div className={styles.acao}>
                              {inscricao && (
                                <span
                                  className={`${styles.selo} ${
                                    inscricao.status === "CONFIRMADA" ? styles.seloConfirmada : styles.seloEspera
                                  }`}
                                >
                                  {ROTULO_STATUS[inscricao.status]}
                                </span>
                              )}

                              {podeInscrever && atividade.exigeInscricao && (
                                <>
                                  {inscricao ? (
                                    <button
                                      type="button"
                                      className={styles.botaoSecundario}
                                      onClick={() => setCancelando(inscricao)}
                                      disabled={salvando === atividade.id}
                                    >
                                      Cancelar inscrição
                                    </button>
                                  ) : !logado ? (
                                    <Link href="/inscricao" className={styles.botaoPrimario}>
                                      Inscreva-se
                                    </Link>
                                  ) : !estado ? null : !estado.jaInscritoNaEdicao ? (
                                    <Link
                                      href={`/participante/inscricoes/${edicaoId}?inscrever=1`}
                                      className={styles.botaoPrimario}
                                    >
                                      Inscreva-se
                                    </Link>
                                  ) : conflito ? (
                                    <span className={styles.conflito}>
                                      Choca com “{conflito}”, em que você já está
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        className={styles.botaoPrimario}
                                        onClick={() => inscrever(atividade)}
                                        disabled={salvando === atividade.id}
                                      >
                                        {salvando === atividade.id
                                          ? "Inscrevendo…"
                                          : comVagas?.lotada
                                            ? "Entrar na lista de espera"
                                            : "Inscrever-se"}
                                      </button>
                                      {comVagas && !comVagas.semLimiteVagas && !comVagas.lotada && (
                                        <span className={styles.restantes}>
                                          {comVagas.vagasRestantes === 1
                                            ? "1 vaga restante"
                                            : `${comVagas.vagasRestantes} vagas restantes`}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))
              )}
            </>
          )}
        </div>
      </div>

      {cancelando && (
        <ModalConfirmacaoPublico
          titulo="Cancelar inscrição nesta atividade?"
          mensagem={`Você sairá de "${cancelando.atividade.nome}". Se houver lista de espera, a próxima pessoa da fila assume a sua vaga — para voltar depois, pode não haver vaga.`}
          rotuloConfirmar="Cancelar inscrição"
          rotuloCancelar="Manter inscrição"
          carregando={salvando === cancelando.atividade.id}
          aoConfirmar={confirmarCancelamento}
          aoFechar={() => setCancelando(null)}
        />
      )}
    </article>
  );
}

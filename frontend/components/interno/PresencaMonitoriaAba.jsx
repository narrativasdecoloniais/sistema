"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, CheckCheck, CircleDashed, Plus, Search, Trash2, Undo2, X, XCircle } from "lucide-react";
import Botao from "@/components/forms/Botao";
import Modal from "./Modal";
import ModalConfirmacao from "./ModalConfirmacao";
import CampoTexto from "./CampoTexto";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import useSelecaoLinhas from "./useSelecaoLinhas";
import useTabela, { normalizarTexto } from "./useTabela";
import { useToast } from "./ToastProvider";
import {
  listarPresencaMonitoria,
  conferirPresencaMonitoria,
  decidirPresencaMonitoria,
  registrarEntradaManualMonitoria,
  removerEntradaMonitoria,
  formatarDiaPresenca,
  horaBrasiliaDe,
} from "@/lib/monitoria";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./PresencaMonitoriaAba.module.scss";

const DECISOES = [
  { valor: "A_DECIDIR", rotulo: "A decidir" },
  { valor: "CUMPRIU", rotulo: "Cumpriu" },
  { valor: "NAO_CUMPRIU", rotulo: "Não cumpriu" },
];

const CHECKINS = [
  { valor: "COMPLETO", rotulo: "Completos" },
  { valor: "INCOMPLETO", rotulo: "Incompletos" },
  { valor: "SEM", rotulo: "Sem check-in" },
];

// Ciclo do clique no dia: a conferir → validado → não validado → a conferir.
const PROXIMA_CONFERENCIA = { null: true, true: false, false: null };

function decisaoDe(monitor) {
  if (monitor.presencaCumprida === true) return "CUMPRIU";
  if (monitor.presencaCumprida === false) return "NAO_CUMPRIU";
  return "A_DECIDIR";
}

const rotuloDe = (lista, valor) => lista.find((item) => item.valor === valor)?.rotulo || "";

function diaCurto(dia) {
  const semana = new Date(`${dia}T12:00:00Z`)
    .toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" })
    .replace(".", "");
  return `${semana} ${formatarDiaPresenca(dia).slice(0, 5)}`;
}

function textoEntrada(entrada) {
  const origem = entrada.origem === "EQUIPE" ? "lançada pela equipe" : `a ${Math.round(entrada.distanciaM)} m`;
  return `${horaBrasiliaDe(entrada.registradoEm)} (${origem})`;
}

function textoConferencia(validado) {
  if (validado === true) return "validado";
  if (validado === false) return "não validado";
  return "a conferir";
}

const casaBusca = (monitor, termo) => normalizarTexto(`${monitor.nome} ${monitor.email}`).includes(normalizarTexto(termo));
const idMonitor = (monitor) => monitor.inscricaoId;

// Lista de presença dos monitores (seção MONITORIA): um cartão por monitor
// com cada dia do evento em coluna e as duas entradas do dia. A coordenação
// confere os dias (clique no dia) e decide por monitor se a presença foi
// cumprida — a decisão vale mais que os check-ins e é ela que libera o
// certificado. "Confirmar presença completa" aprova e valida todos os dias de
// uma vez, inclusive o dia em que o monitor esqueceu de registrar.
export default function PresencaMonitoriaAba({ edicaoId }) {
  const { notificar } = useToast();
  const [dados, setDados] = useState(null);
  const [erroCarga, setErroCarga] = useState(false);
  const [ocupado, setOcupado] = useState(null);
  const [removendo, setRemovendo] = useState(null);
  const [manual, setManual] = useState(null);
  const [emLote, setEmLote] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const recarregar = useCallback(async () => {
    try {
      setDados(await listarPresencaMonitoria(edicaoId));
      setErroCarga(false);
    } catch {
      setErroCarga(true);
    }
  }, [edicaoId]);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  const dias = useMemo(() => dados?.dias || [], [dados]);
  const maximo = dados?.maximoPorDia || 2;
  const monitores = useMemo(() => dados?.monitores || [], [dados]);

  const checkinDe = useCallback(
    (monitor) => {
      const quantidades = dias.map((dia) => monitor.dias[dia].entradas.length);
      if (quantidades.every((q) => q === 0)) return "SEM";
      return quantidades.every((q) => q >= maximo) ? "COMPLETO" : "INCOMPLETO";
    },
    [dias, maximo]
  );

  const colunas = useMemo(
    () => [
      { chave: "nome", rotulo: "Monitor(a)", valor: (m) => m.nome },
      { chave: "email", rotulo: "E-mail", valor: (m) => m.email },
      ...dias.map((dia) => ({
        chave: `dia-${dia}`,
        rotulo: formatarDiaPresenca(dia),
        valor: (m) => m.dias[dia].entradas.length,
        exportar: (m) => {
          const { entradas, validado } = m.dias[dia];
          const horas = entradas.map((e) => horaBrasiliaDe(e.registradoEm)).join(", ") || "sem check-in";
          return `${horas} · ${textoConferencia(validado)}`;
        },
      })),
      { chave: "checkin", rotulo: "Check-ins", valor: checkinDe, filtro: "select", opcoes: CHECKINS, exportar: (m) => rotuloDe(CHECKINS, checkinDe(m)) },
      { chave: "decisao", rotulo: "Decisão", valor: decisaoDe, filtro: "select", opcoes: DECISOES, exportar: (m) => rotuloDe(DECISOES, decisaoDe(m)) },
    ],
    [dias, checkinDe]
  );

  const tabela = useTabela(monitores, colunas, { busca: casaBusca });
  const selecao = useSelecaoLinhas(tabela, idMonitor);
  const selecionados = tabela.linhasVisiveis.filter((m) => selecao.estaSelecionado(m.inscricaoId));

  const contagem = useMemo(() => {
    const total = { A_DECIDIR: 0, CUMPRIU: 0, NAO_CUMPRIU: 0 };
    monitores.forEach((m) => (total[decisaoDe(m)] += 1));
    return total;
  }, [monitores]);

  async function executar(chave, acao) {
    setOcupado(chave);
    try {
      const resposta = await acao();
      notificar(resposta.mensagem);
      await recarregar();
      return true;
    } catch (erro) {
      notificar(erro.message, "erro");
      return false;
    } finally {
      setOcupado(null);
    }
  }

  function decidir(ids, presencaCumprida, validarDias = false) {
    return executar(`decisao-${ids.join(",")}`, () => decidirPresencaMonitoria(edicaoId, ids, presencaCumprida, validarDias));
  }

  function alternarDia(monitor, dia) {
    const atual = monitor.dias[dia].validado;
    return executar(`dia-${monitor.inscricaoId}-${dia}`, () =>
      conferirPresencaMonitoria(edicaoId, [{ inscricaoId: monitor.inscricaoId, dia }], PROXIMA_CONFERENCIA[String(atual)])
    );
  }

  async function confirmarLote() {
    setSalvando(true);
    const ids = selecionados.map(idMonitor);
    const ok =
      emLote === "CUMPRIU" ? await decidir(ids, true, true) : await decidir(ids, false);
    setSalvando(false);
    if (ok) {
      setEmLote(null);
      selecao.limpar();
    }
  }

  async function confirmarRemocao() {
    setSalvando(true);
    const ok = await executar("remover", () => removerEntradaMonitoria(edicaoId, removendo.id));
    setSalvando(false);
    if (ok) setRemovendo(null);
  }

  async function salvarManual(evento) {
    evento.preventDefault();
    if (!manual.inscricaoId || !manual.dia) {
      notificar("Escolha o monitor e o dia.", "erro");
      return;
    }
    setSalvando(true);
    const ok = await executar("manual", () =>
      registrarEntradaManualMonitoria(edicaoId, {
        inscricaoId: manual.inscricaoId,
        dia: manual.dia,
        ...(manual.hora ? { hora: manual.hora } : {}),
      })
    );
    setSalvando(false);
    if (ok) setManual(null);
  }

  if (erroCarga) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar a lista de presença.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }
  if (!dados) return <p className={styles.textoApoio}>Carregando…</p>;

  const filtro = (chave) => tabela.filtros[chave]?.[0] || "";
  const definirFiltroUnico = (chave, valor) => tabela.definirFiltro(chave, valor ? [valor] : []);

  return (
    <>
      {!dados.configurada && (
        <p className={styles.textoApoio}>
          A lista de presença está desligada: defina o local e o raio em Configurações para os monitores registrarem
          entrada. Enquanto isso, o certificado de monitor sai para todos os selecionados.
        </p>
      )}

      <div className={estilos.topo}>
        <div className={estilos.textoTopo}>
          <p>
            Clique em um dia para conferi-lo e decida, por monitor, se a presença foi cumprida — é essa decisão que
            libera o certificado. &quot;Confirmar presença completa&quot; vale mesmo para quem esqueceu de registrar
            algum dia.
          </p>
          <p className={estilos.contagem}>
            {contagem.CUMPRIU} cumpriram · {contagem.NAO_CUMPRIU} não cumpriram · {contagem.A_DECIDIR} a decidir
          </p>
        </div>
        <Botao type="button" variante="secundario" onClick={() => setManual({ inscricaoId: "", dia: "", hora: "" })} disabled={monitores.length === 0}>
          <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          Registrar presença manual
        </Botao>
      </div>

      {monitores.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhum monitor selecionado.</p>
        </div>
      ) : (
        <>
          <div className={estilos.filtros}>
            <label className={estilos.busca}>
              <Search size={16} strokeWidth={1.5} aria-hidden="true" />
              <input
                type="search"
                placeholder="Buscar por nome ou e-mail"
                aria-label="Buscar monitor por nome ou e-mail"
                value={tabela.busca}
                onChange={(e) => tabela.definirBusca(e.target.value)}
              />
            </label>
            <select aria-label="Filtrar por decisão" className={estilos.seletor} value={filtro("decisao")} onChange={(e) => definirFiltroUnico("decisao", e.target.value)}>
              <option value="">Todas as decisões</option>
              {DECISOES.map((d) => (
                <option key={d.valor} value={d.valor}>{d.rotulo}</option>
              ))}
            </select>
            <select aria-label="Filtrar por check-ins" className={estilos.seletor} value={filtro("checkin")} onChange={(e) => definirFiltroUnico("checkin", e.target.value)}>
              <option value="">Todos os check-ins</option>
              {CHECKINS.map((c) => (
                <option key={c.valor} value={c.valor}>Check-ins {c.rotulo.toLowerCase()}</option>
              ))}
            </select>
          </div>

          <BotaoExportarTabela tabela={tabela} nomeArquivo="presenca-monitores" nomeAba="Presença">
            {tabela.linhasVisiveis.length > 0 && (
              <label className={estilos.marcarTodos}>
                <input
                  type="checkbox"
                  checked={selecao.todosMarcados}
                  ref={(el) => el && (el.indeterminate = selecao.algunsMarcados)}
                  onChange={selecao.alternarTodos}
                />
                Selecionar todos
              </label>
            )}
            {selecionados.length > 0 && (
              <>
                <BotaoAcaoTabela onClick={() => setEmLote("CUMPRIU")}>
                  <CheckCheck size={16} strokeWidth={1.5} aria-hidden="true" />
                  Confirmar presença completa ({selecionados.length})
                </BotaoAcaoTabela>
                <BotaoAcaoTabela onClick={() => setEmLote("NAO_CUMPRIU")}>
                  <XCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                  Não cumpriu ({selecionados.length})
                </BotaoAcaoTabela>
              </>
            )}
          </BotaoExportarTabela>

          {tabela.linhasVisiveis.length === 0 ? (
            <div className={styles.vazio}>
              <p>Nenhum monitor com esses filtros.</p>
              <Botao type="button" variante="secundario" onClick={tabela.limparFiltros}>Limpar filtros</Botao>
            </div>
          ) : (
            <ul className={estilos.lista}>
              {tabela.linhasVisiveis.map((monitor) => (
                <CartaoMonitor
                  key={monitor.inscricaoId}
                  monitor={monitor}
                  dias={dias}
                  maximo={maximo}
                  checkin={checkinDe(monitor)}
                  selecionado={selecao.estaSelecionado(monitor.inscricaoId)}
                  aoSelecionar={() => selecao.alternar(monitor.inscricaoId)}
                  ocupado={ocupado}
                  aoAlternarDia={(dia) => alternarDia(monitor, dia)}
                  aoDecidir={(cumpriu, validarDias) => decidir([monitor.inscricaoId], cumpriu, validarDias)}
                  aoLancar={(dia) => setManual({ inscricaoId: monitor.inscricaoId, dia, hora: "" })}
                  aoRemover={(entrada, dia, i) =>
                    setRemovendo({ id: entrada.id, rotulo: `${i + 1}ª entrada de ${monitor.nome} em ${formatarDiaPresenca(dia)}` })
                  }
                />
              ))}
            </ul>
          )}
        </>
      )}

      {manual && (
        <Modal titulo="Registrar presença manual" onFechar={() => setManual(null)}>
          <form onSubmit={salvarManual} noValidate className={estilos.formManual}>
            <div>
              <label htmlFor="presencaManualMonitor" className={estilos.rotuloManual}>Monitor(a)</label>
              <select id="presencaManualMonitor" className={estilos.seletor} value={manual.inscricaoId} onChange={(e) => setManual({ ...manual, inscricaoId: e.target.value })}>
                <option value="">Selecione…</option>
                {monitores.map((m) => (
                  <option key={m.inscricaoId} value={m.inscricaoId}>{m.nome}</option>
                ))}
              </select>
            </div>
            <CampoTexto id="presencaManualDia" rotulo="Dia" type="date" value={manual.dia} onChange={(e) => setManual({ ...manual, dia: e.target.value })} />
            <CampoTexto id="presencaManualHora" rotulo="Horário (opcional)" type="time" value={manual.hora} onChange={(e) => setManual({ ...manual, hora: e.target.value })} />
            <Botao type="submit" carregando={salvando}>Registrar</Botao>
          </form>
        </Modal>
      )}

      {removendo && (
        <ModalConfirmacao
          titulo="Remover entrada"
          mensagem={`Remover a ${removendo.rotulo}? A conferência do dia e a decisão do monitor não são alteradas.`}
          rotuloConfirmar="Remover"
          confirmando={salvando}
          onConfirmar={confirmarRemocao}
          onCancelar={() => setRemovendo(null)}
        />
      )}

      {emLote && (
        <ModalConfirmacao
          titulo={emLote === "CUMPRIU" ? "Confirmar presença completa" : "Marcar como não cumprida"}
          mensagem={
            emLote === "CUMPRIU"
              ? `Confirmar a presença completa de ${selecionados.length} ${selecionados.length === 1 ? "monitor(a)" : "monitores"}? Todos os dias do evento ficam validados, mesmo os sem check-in.`
              : `Marcar a presença de ${selecionados.length} ${selecionados.length === 1 ? "monitor(a)" : "monitores"} como não cumprida? ${selecionados.length === 1 ? "Ele(a) fica" : "Eles ficam"} sem o certificado de monitor.`
          }
          rotuloConfirmar={emLote === "CUMPRIU" ? "Confirmar" : "Marcar"}
          perigo={emLote !== "CUMPRIU"}
          confirmando={salvando}
          onConfirmar={confirmarLote}
          onCancelar={() => setEmLote(null)}
        />
      )}
    </>
  );
}

function CartaoMonitor({ monitor, dias, maximo, checkin, selecionado, aoSelecionar, ocupado, aoAlternarDia, aoDecidir, aoLancar, aoRemover }) {
  const decisao = decisaoDe(monitor);
  const decidindo = ocupado === `decisao-${monitor.inscricaoId}`;
  const completos = dias.filter((dia) => monitor.dias[dia].entradas.length >= maximo).length;

  return (
    <li className={`${estilos.cartao} ${selecionado ? estilos.cartaoSelecionado : ""}`}>
      <div className={estilos.identificacao}>
        <input
          type="checkbox"
          className={estilos.caixa}
          checked={selecionado}
          onChange={aoSelecionar}
          aria-label={`Selecionar ${monitor.nome}`}
        />
        <div>
          <p className={estilos.nome}>{monitor.nome}</p>
          <p className={estilos.email}>{monitor.email}</p>
          <p className={estilos.apoio}>
            {checkin === "SEM"
              ? "Nenhum check-in"
              : `Check-in completo em ${completos} de ${dias.length} ${dias.length === 1 ? "dia" : "dias"}`}
          </p>
        </div>
      </div>

      <div className={estilos.dias} style={{ "--colunas": dias.length }}>
        {dias.map((dia) => {
          const { entradas, validado, observacao } = monitor.dias[dia];
          const chave = `dia-${monitor.inscricaoId}-${dia}`;
          const Icone = validado === true ? Check : validado === false ? X : CircleDashed;
          const classeConferencia = validado === true ? estilos.validado : validado === false ? estilos.naoValidado : "";
          return (
            <div key={dia} className={estilos.dia}>
              <button
                type="button"
                className={`${estilos.cabecalhoDia} ${classeConferencia}`}
                onClick={() => aoAlternarDia(dia)}
                disabled={ocupado === chave}
                title={`${formatarDiaPresenca(dia)}: ${textoConferencia(validado)}${observacao ? ` — ${observacao}` : ""}. Clique para mudar.`}
                aria-label={`${formatarDiaPresenca(dia)}, ${textoConferencia(validado)}. Mudar conferência do dia.`}
              >
                <span>{diaCurto(dia)}</span>
                <Icone size={14} strokeWidth={2} aria-hidden="true" />
              </button>
              {Array.from({ length: maximo }, (_, i) => {
                const entrada = entradas[i];
                if (!entrada) {
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`${estilos.slot} ${estilos.slotVazio}`}
                      onClick={() => aoLancar(dia)}
                      title={`Lançar entrada em ${formatarDiaPresenca(dia)}`}
                      aria-label={`Lançar entrada de ${monitor.nome} em ${formatarDiaPresenca(dia)}`}
                    >
                      <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  );
                }
                return (
                  <div key={entrada.id} className={estilos.slot} title={textoEntrada(entrada)}>
                    <span className={estilos.hora}>{horaBrasiliaDe(entrada.registradoEm)}</span>
                    <span className={estilos.origem}>
                      {entrada.origem === "EQUIPE" ? "equipe" : `${Math.round(entrada.distanciaM)} m`}
                    </span>
                    <button
                      type="button"
                      className={estilos.remover}
                      onClick={() => aoRemover(entrada, dia, i)}
                      aria-label={`Remover ${i + 1}ª entrada de ${monitor.nome} em ${formatarDiaPresenca(dia)}`}
                      title="Remover entrada"
                    >
                      <Trash2 size={12} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className={estilos.decisao}>
        <p className={`${estilos.situacao} ${estilos[`situacao${decisao}`] || ""}`}>
          {decisao === "CUMPRIU" && <CheckCheck size={16} strokeWidth={1.75} aria-hidden="true" />}
          {decisao === "NAO_CUMPRIU" && <XCircle size={16} strokeWidth={1.75} aria-hidden="true" />}
          {rotuloDe(DECISOES, decisao)}
        </p>
        {decisao === "A_DECIDIR" ? (
          <div className={estilos.botoesDecisao}>
            <Botao type="button" onClick={() => aoDecidir(true, true)} disabled={decidindo}>
              Confirmar presença completa
            </Botao>
            <Botao type="button" variante="secundario" onClick={() => aoDecidir(false)} disabled={decidindo}>
              Não cumpriu
            </Botao>
          </div>
        ) : (
          <button type="button" className={estilos.desfazer} onClick={() => aoDecidir(null)} disabled={decidindo}>
            <Undo2 size={14} strokeWidth={1.5} aria-hidden="true" />
            Desfazer decisão
          </button>
        )}
      </div>
    </li>
  );
}

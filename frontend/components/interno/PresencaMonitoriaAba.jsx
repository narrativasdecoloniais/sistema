"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCheck, Plus, Trash2, XCircle } from "lucide-react";
import Botao from "@/components/forms/Botao";
import Modal from "./Modal";
import ModalConfirmacao from "./ModalConfirmacao";
import CampoTexto from "./CampoTexto";
import CabecalhoTabela, { CelulaSelecao, LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import useSelecaoLinhas from "./useSelecaoLinhas";
import useTabela from "./useTabela";
import { useToast } from "./ToastProvider";
import {
  listarPresencaMonitoria,
  conferirPresencaMonitoria,
  registrarEntradaManualMonitoria,
  removerEntradaMonitoria,
  formatarDiaPresenca,
  horaBrasiliaDe,
} from "@/lib/monitoria";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./MonitoriaPainel.module.scss";

const SITUACOES = [
  { valor: "VALIDADO", rotulo: "Validado" },
  { valor: "NAO_VALIDADO", rotulo: "Não validado" },
  { valor: "PENDENTE", rotulo: "A conferir" },
];

function situacaoDe(linha) {
  return linha.validado === true ? "VALIDADO" : linha.validado === false ? "NAO_VALIDADO" : "PENDENTE";
}

function textoEntrada(entrada) {
  if (!entrada) return "";
  const distancia = entrada.origem === "EQUIPE" ? "equipe" : `${Math.round(entrada.distanciaM)} m`;
  return `${horaBrasiliaDe(entrada.registradoEm)} (${distancia})`;
}

const COLUNAS = [
  { chave: "nome", rotulo: "Monitor(a)", valor: (l) => l.nome },
  { chave: "email", rotulo: "E-mail", valor: (l) => l.email },
  { chave: "dia", rotulo: "Dia", valor: (l) => l.dia, texto: (l) => formatarDiaPresenca(l.dia) },
  { chave: "entrada1", rotulo: "1ª entrada", valor: (l) => textoEntrada(l.entradas[0]) || null },
  { chave: "entrada2", rotulo: "2ª entrada", valor: (l) => textoEntrada(l.entradas[1]) || null },
  {
    chave: "situacao",
    rotulo: "Conferência",
    valor: situacaoDe,
    filtro: "select",
    opcoes: SITUACOES,
    exportar: (l) => SITUACOES.find((s) => s.valor === situacaoDe(l)).rotulo,
  },
  { chave: "observacao", rotulo: "Observação", valor: (l) => l.observacao || null },
];

const idLinha = (linha) => linha.chave;

// Lista de presença dos monitores (seção MONITORIA): uma linha por monitor e
// dia, com as entradas registradas no local, a conferência da coordenação
// (que decide o certificado) e o lançamento manual para quem não conseguiu
// registrar pelo celular.
export default function PresencaMonitoriaAba({ edicaoId }) {
  const { notificar } = useToast();
  const [dados, setDados] = useState(null);
  const [erroCarga, setErroCarga] = useState(false);
  const [removendo, setRemovendo] = useState(null);
  const [manual, setManual] = useState(null);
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

  const linhas = dados?.linhas || [];
  const tabela = useTabela(linhas, COLUNAS);
  const selecao = useSelecaoLinhas(tabela, idLinha);
  const selecionadas = linhas.filter((l) => selecao.estaSelecionado(l.chave));

  async function conferir(itens, validado) {
    try {
      const resposta = await conferirPresencaMonitoria(
        edicaoId,
        itens.map((l) => ({ inscricaoId: l.inscricaoId, dia: l.dia })),
        validado
      );
      notificar(resposta.mensagem);
      selecao.limpar();
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    }
  }

  async function confirmarRemocao() {
    setSalvando(true);
    try {
      const resposta = await removerEntradaMonitoria(edicaoId, removendo.id);
      notificar(resposta.mensagem);
      setRemovendo(null);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  async function salvarManual(evento) {
    evento.preventDefault();
    if (!manual.inscricaoId || !manual.dia) {
      notificar("Escolha o monitor e o dia.", "erro");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await registrarEntradaManualMonitoria(edicaoId, {
        inscricaoId: manual.inscricaoId,
        dia: manual.dia,
        ...(manual.hora ? { hora: manual.hora } : {}),
      });
      notificar(resposta.mensagem);
      setManual(null);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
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

  return (
    <>
      {!dados.configurada && (
        <p className={styles.textoApoio}>
          A lista de presença está desligada: defina o local e o raio em Configurações para os monitores registrarem
          entrada. Enquanto isso, o certificado de monitor sai para todos os selecionados.
        </p>
      )}

      <div className={estilos.topoPresenca}>
        <p className={styles.textoApoio}>
          Confira os dias de cada monitor e valide para liberar o certificado. Quem não conseguiu registrar pelo
          celular pode ter a entrada lançada aqui.
        </p>
        <Botao type="button" onClick={() => setManual({ inscricaoId: "", dia: "", hora: "" })} disabled={dados.resumo.length === 0}>
          <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          Registrar presença manual
        </Botao>
      </div>

      <details className={estilos.resumoPresenca}>
        <summary className={estilos.tituloResumo}>Dias validados por monitor ({dados.resumo.length})</summary>
        {dados.resumo.length === 0 ? (
          <p className={styles.textoApoio}>Nenhum monitor selecionado.</p>
        ) : (
          <ul className={estilos.listaResumo}>
            {dados.resumo.map((m) => (
              <li key={m.inscricaoId}>
                <span>{m.nome}</span>
                <span>
                  {m.diasValidados} {m.diasValidados === 1 ? "dia validado" : "dias validados"} · {m.diasComEntrada} com entrada
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>

      {linhas.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhuma entrada registrada ainda.</p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela tabela={tabela} nomeArquivo="presenca-monitores" nomeAba="Presença">
            {selecionadas.length > 0 && (
              <>
                <BotaoAcaoTabela onClick={() => conferir(selecionadas, true)}>
                  <CheckCheck size={16} strokeWidth={1.5} aria-hidden="true" />
                  Validar ({selecionadas.length})
                </BotaoAcaoTabela>
                <BotaoAcaoTabela onClick={() => conferir(selecionadas, false)}>
                  <XCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                  Não validar ({selecionadas.length})
                </BotaoAcaoTabela>
              </>
            )}
          </BotaoExportarTabela>
          <table className={styles.tabela}>
            <CabecalhoTabela tabela={tabela} idTabela="presenca-monitores" classeAcoes={styles.colunaAcoes} selecao={selecao} />
            <tbody>
              {tabela.linhasVisiveis.length === 0 && <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 2} />}
              {tabela.linhasVisiveis.map((linha) => (
                <tr key={linha.chave}>
                  <CelulaSelecao selecao={selecao} id={linha.chave} rotulo={`Selecionar ${linha.nome} em ${formatarDiaPresenca(linha.dia)}`} />
                  <td data-rotulo="Monitor(a)">{linha.nome}</td>
                  <td data-rotulo="E-mail">{linha.email}</td>
                  <td data-rotulo="Dia">{formatarDiaPresenca(linha.dia)}</td>
                  <td data-rotulo="1ª entrada">{textoEntrada(linha.entradas[0]) || "—"}</td>
                  <td data-rotulo="2ª entrada">{textoEntrada(linha.entradas[1]) || "—"}</td>
                  <td data-rotulo="Conferência">{SITUACOES.find((s) => s.valor === situacaoDe(linha)).rotulo}</td>
                  <td data-rotulo="Observação">{linha.observacao || "—"}</td>
                  <td data-rotulo="Ações" className={styles.colunaAcoes}>
                    <div className={styles.acoesLinha}>
                      <button type="button" className={styles.botaoIcone} title="Validar dia" aria-label={`Validar ${linha.nome} em ${formatarDiaPresenca(linha.dia)}`} onClick={() => conferir([linha], true)}>
                        <CheckCheck size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button type="button" className={styles.botaoIcone} title="Não validar dia" aria-label={`Não validar ${linha.nome} em ${formatarDiaPresenca(linha.dia)}`} onClick={() => conferir([linha], false)}>
                        <XCircle size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      {linha.entradas.map((entrada, i) => (
                        <button
                          key={entrada.id}
                          type="button"
                          className={`${styles.botaoIcone} ${styles.botaoIconePerigo}`}
                          title={`Remover ${i + 1}ª entrada`}
                          aria-label={`Remover ${i + 1}ª entrada de ${linha.nome} em ${formatarDiaPresenca(linha.dia)}`}
                          onClick={() => setRemovendo({ id: entrada.id, rotulo: `${i + 1}ª entrada de ${linha.nome} em ${formatarDiaPresenca(linha.dia)}` })}
                        >
                          <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {manual && (
        <Modal titulo="Registrar presença manual" onFechar={() => setManual(null)}>
          <form onSubmit={salvarManual} noValidate className={estilos.formManual}>
            <div>
              <label htmlFor="presencaManualMonitor" className={estilos.rotuloManual}>Monitor(a)</label>
              <select id="presencaManualMonitor" className={estilos.seletorManual} value={manual.inscricaoId} onChange={(e) => setManual({ ...manual, inscricaoId: e.target.value })}>
                <option value="">Selecione…</option>
                {dados.resumo.map((m) => (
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
          mensagem={`Remover a ${removendo.rotulo}? A conferência do dia não é alterada.`}
          rotuloConfirmar="Remover"
          confirmando={salvando}
          onConfirmar={confirmarRemocao}
          onCancelar={() => setRemovendo(null)}
        />
      )}
    </>
  );
}

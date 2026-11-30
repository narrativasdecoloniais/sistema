"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, RefreshCw, Send } from "lucide-react";
import Botao from "@/components/forms/Botao";
import CabecalhoTabela, { CelulaSelecao, LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import ModalConfirmacao from "./ModalConfirmacao";
import ModeloEmailCracha from "./ModeloEmailCracha";
import CartoesContadores from "./CartoesContadores";
import useSelecaoLinhas from "./useSelecaoLinhas";
import useTabela from "./useTabela";
import { useToast } from "./ToastProvider";
import { credenciamentoAdmin } from "@/lib/credenciamento";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./CertificadosPainel.module.scss";

// Enquanto a fila do backend está enviando, a situação é recarregada de tempos
// em tempos — mesmo padrão do acompanhamento dos e-mails em massa.
const INTERVALO_ATUALIZACAO_MS = 5000;

function formatarDataHora(valor) {
  return valor ? new Date(valor).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
}

// Enviado ganha precedência: um erro antigo que depois deu certo não deve
// continuar aparecendo como falha.
function situacaoDaLinha(linha) {
  if (linha.enviadoEm) return "ENVIADO";
  if (linha.erro) return "ERRO";
  if (linha.solicitadoEm) return "NA_FILA";
  return "NAO_ENVIADO";
}

const ROTULOS_SITUACAO = {
  ENVIADO: "Enviado",
  ERRO: "Falha",
  NA_FILA: "Na fila",
  NAO_ENVIADO: "Não enviado",
};

const COLUNAS = [
  { chave: "nome", rotulo: "Nome", valor: (linha) => linha.nome },
  { chave: "email", rotulo: "E-mail", valor: (linha) => linha.email },
  {
    chave: "situacao",
    rotulo: "Situação",
    valor: situacaoDaLinha,
    filtro: "select",
    opcoes: Object.entries(ROTULOS_SITUACAO).map(([valor, rotulo]) => ({ valor, rotulo })),
    exportar: (linha) => ROTULOS_SITUACAO[situacaoDaLinha(linha)],
  },
  {
    chave: "enviadoEm",
    rotulo: "Enviado em",
    valor: (linha) => (linha.enviadoEm ? new Date(linha.enviadoEm).getTime() : null),
    texto: (linha) => formatarDataHora(linha.enviadoEm),
  },
  { chave: "erro", rotulo: "Erro", valor: (linha) => linha.erro || null },
];

// Aba "Crachá por e-mail" do Credenciamento: manda a cada inscrito o QR code do
// crachá virtual embutido no e-mail, com a agenda da pessoa no evento
// (backend: envioCracha.service.js). Pensada para a véspera — o QR inline
// funciona offline no celular de quem está na fila.
export default function CrachaEmailAba({ edicaoId }) {
  const { notificar } = useToast();
  const [dados, setDados] = useState(null);
  const [erroCarga, setErroCarga] = useState(false);
  const [confirmando, setConfirmando] = useState(null); // { modo, usuarioIds, reenviar }
  const [enviando, setEnviando] = useState(false);
  const [retomando, setRetomando] = useState(false);

  const linhas = dados?.linhas || [];
  const tabela = useTabela(linhas, COLUNAS);
  const selecao = useSelecaoLinhas(tabela);

  const carregar = useCallback(async () => {
    try {
      setDados(await credenciamentoAdmin.situacaoEmailCracha(edicaoId));
    } catch {
      setErroCarga(true);
    }
  }, [edicaoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Só consulta de novo enquanto há envio em andamento no servidor.
  useEffect(() => {
    if (!dados?.enviando) return undefined;
    const intervalo = setInterval(() => {
      if (document.visibilityState === "visible") carregar();
    }, INTERVALO_ATUALIZACAO_MS);
    return () => clearInterval(intervalo);
  }, [dados?.enviando, carregar]);

  if (erroCarga) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar a situação dos envios.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }

  if (!dados) {
    return (
      <div className={styles.vazio} aria-live="polite">
        <p>Carregando...</p>
      </div>
    );
  }

  const { contadores } = dados;
  const selecionados = linhas.filter((linha) => selecao.estaSelecionado(linha.id));
  const selecionadosPendentes = selecionados.filter((linha) => !linha.enviadoEm);
  const selecionadosEnviados = selecionados.filter((linha) => linha.enviadoEm);

  async function confirmarEnvio() {
    const { usuarioIds, reenviar } = confirmando;
    setEnviando(true);
    try {
      // Sem usuarioIds = todos os inscritos; a chave não vai no corpo.
      const resposta = await credenciamentoAdmin.enviarEmailCracha(edicaoId, {
        ...(usuarioIds ? { usuarioIds } : {}),
        reenviar,
      });
      notificar(resposta.mensagem);
      selecao.limpar();
      await carregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setEnviando(false);
      setConfirmando(null);
    }
  }

  async function retomar() {
    setRetomando(true);
    try {
      const resposta = await credenciamentoAdmin.retomarEmailCracha(edicaoId);
      notificar(resposta.mensagem);
      await carregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setRetomando(false);
    }
  }

  const mensagemConfirmacao = (() => {
    if (!confirmando) return "";
    const quantidade = confirmando.usuarioIds ? confirmando.usuarioIds.length : contadores.inscritos - contadores.enviados;
    const pessoas = `${quantidade} ${quantidade === 1 ? "pessoa" : "pessoas"}`;
    return (
      `O e-mail vai para ${pessoas}, com o QR code do crachá e a agenda de cada uma. ` +
      `São ${pessoas === "1 pessoa" ? "1 e-mail" : `${quantidade} e-mails`} na cota mensal do serviço de envio. ` +
      (confirmando.reenviar ? "Quem já havia recebido receberá de novo." : "Quem já recebeu fica de fora.")
    );
  })();

  return (
    <>
      <CartoesContadores
        itens={[
          { rotulo: "Inscritos", valor: contadores.inscritos },
          { rotulo: "Já receberam", valor: contadores.enviados, tom: "sucesso" },
          { rotulo: "Na fila", valor: contadores.pendentes, tom: contadores.pendentes ? "alerta" : undefined },
          { rotulo: "Com falha", valor: contadores.comErro, tom: contadores.comErro ? "alerta" : undefined },
          { rotulo: "Nunca enviados", valor: contadores.naoSolicitados },
        ]}
      />

      <div className={styles.barraAcoes}>
        <p className={styles.textoApoio}>
          Cada pessoa recebe o QR code do próprio crachá embutido no e-mail, com a agenda dela no evento. Como a
          imagem vai dentro da mensagem, o QR funciona no celular mesmo sem internet na fila do credenciamento.
          {dados.enviando ? " Enviando agora — os números se atualizam sozinhos." : ""}
        </p>
        <div className={estilos.acoesCartao}>
          <Botao
            type="button"
            onClick={() => setConfirmando({ usuarioIds: null, reenviar: false })}
            disabled={dados.enviando || contadores.inscritos === 0}
          >
            <Send size={18} strokeWidth={1.5} aria-hidden="true" />
            Enviar a quem ainda não recebeu
          </Botao>
          {contadores.pendentes > 0 && (
            <Botao type="button" variante="secundario" onClick={retomar} carregando={retomando} disabled={dados.enviando}>
              <RefreshCw size={18} strokeWidth={1.5} aria-hidden="true" />
              Retomar pendentes e falhas
            </Botao>
          )}
        </div>
      </div>

      {linhas.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhuma inscrição nesta edição ainda.</p>
          <p className={styles.vazioApoio}>O crachá por e-mail vai para quem tem inscrição no evento.</p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela tabela={tabela} nomeArquivo="cracha-por-email" nomeAba="Crachá por e-mail">
            {selecionadosPendentes.length > 0 && (
              <BotaoAcaoTabela
                onClick={() =>
                  setConfirmando({ usuarioIds: selecionadosPendentes.map((linha) => linha.usuarioId), reenviar: false })
                }
              >
                <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
                Enviar a {selecionadosPendentes.length}{" "}
                {selecionadosPendentes.length === 1 ? "selecionada" : "selecionadas"}
              </BotaoAcaoTabela>
            )}
            {selecionadosEnviados.length > 0 && (
              <BotaoAcaoTabela
                onClick={() => setConfirmando({ usuarioIds: selecionados.map((linha) => linha.usuarioId), reenviar: true })}
              >
                <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                Reenviar a {selecionados.length} {selecionados.length === 1 ? "selecionada" : "selecionadas"}
              </BotaoAcaoTabela>
            )}
          </BotaoExportarTabela>
          <table className={styles.tabela}>
            <CabecalhoTabela tabela={tabela} idTabela="cracha-por-email" comAcoes={false} selecao={selecao} />
            <tbody>
              {tabela.linhasVisiveis.length === 0 && <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 1} />}
              {tabela.linhasVisiveis.map((linha) => (
                <tr key={linha.id}>
                  <CelulaSelecao selecao={selecao} id={linha.id} rotulo={`Selecionar ${linha.nome}`} />
                  <td data-rotulo="Nome">{linha.nome}</td>
                  <td data-rotulo="E-mail">{linha.email}</td>
                  <td data-rotulo="Situação">{ROTULOS_SITUACAO[situacaoDaLinha(linha)]}</td>
                  <td data-rotulo="Enviado em">{formatarDataHora(linha.enviadoEm) || "—"}</td>
                  <td data-rotulo="Erro">{linha.erro || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModeloEmailCracha edicaoId={edicaoId} />

      {confirmando && (
        <ModalConfirmacao
          titulo={confirmando.reenviar ? "Reenviar o crachá por e-mail" : "Enviar o crachá por e-mail"}
          mensagem={mensagemConfirmacao}
          rotuloConfirmar={confirmando.reenviar ? "Reenviar" : "Enviar"}
          perigo={false}
          confirmando={enviando}
          onConfirmar={confirmarEnvio}
          onCancelar={() => setConfirmando(null)}
        />
      )}
    </>
  );
}

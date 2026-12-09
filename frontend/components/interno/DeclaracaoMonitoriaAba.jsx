"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Download, RefreshCw, RotateCcw } from "lucide-react";
import Botao from "@/components/forms/Botao";
import ModalConfirmacao from "./ModalConfirmacao";
import CartoesContadores from "./CartoesContadores";
import ModeloCertificadoForm, { formDoModelo } from "./ModeloCertificadoForm";
import CabecalhoTabela, { CelulaSelecao, LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import useTabela from "./useTabela";
import useSelecaoLinhas from "./useSelecaoLinhas";
import { useToast } from "./ToastProvider";
import { declaracoesMonitoriaAdmin } from "@/lib/certificados";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./CertificadosPainel.module.scss";

// Aba Declaração da tela de Monitoria (seção MONITORIA): a declaração de que
// a pessoa foi selecionada como monitora, com o período do evento, para ela
// apresentar onde precisar. É o tipo DECLARACAO_MONITORIA dos certificados
// (backend: certificados.service.js, declaracoesMonitoria.controller.js) —
// mesmo editor de modelo, PDF, QR code e código de validação pública.
// Liberada sozinha com a divulgação do resultado da monitoria, sem botão
// Liberar e sem envio por e-mail: quem baixa é o próprio monitor.

const ROTULOS_SITUACAO = { VALIDA: "Válida", REVOGADA: "Revogada" };
const ROTULOS_REGRA = { ATENDE: "Selecionado(a)", NAO_ATENDE: "Não é mais monitor(a)" };

const situacaoDe = (d) => (d.revogadoEm ? "REVOGADA" : "VALIDA");
const regraDe = (d) => (d.foraDaRegra ? "NAO_ATENDE" : "ATENDE");
const opcoesDe = (rotulos) => Object.entries(rotulos).map(([valor, rotulo]) => ({ valor, rotulo }));
const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function formatarData(valor) {
  return valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
}

const COLUNAS = [
  { chave: "nome", rotulo: "Monitor(a)", valor: (d) => d.nome },
  { chave: "email", rotulo: "E-mail", valor: (d) => d.email || null },
  { chave: "funcoes", rotulo: "Atividades", valor: (d) => d.funcoes || null },
  { chave: "codigo", rotulo: "Código", valor: (d) => d.codigo },
  {
    chave: "situacao",
    rotulo: "Situação",
    valor: situacaoDe,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_SITUACAO),
    exportar: (d) => ROTULOS_SITUACAO[situacaoDe(d)],
  },
  {
    chave: "regra",
    rotulo: "Regra",
    valor: regraDe,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_REGRA),
    exportar: (d) => ROTULOS_REGRA[regraDe(d)],
  },
  {
    chave: "emitidoEm",
    rotulo: "Emitida em",
    valor: (d) => new Date(d.emitidoEm).getTime(),
    texto: (d) => formatarData(d.emitidoEm),
  },
];

export default function DeclaracaoMonitoriaAba({ edicaoId }) {
  const { notificar } = useToast();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(false);
  // Rascunho do modelo fica aqui — recarregar a lista não perde o que foi
  // editado.
  const [form, setForm] = useState(null);

  const carregar = useCallback(
    async (manterForm = false) => {
      try {
        const resposta = await declaracoesMonitoriaAdmin.listar(edicaoId);
        setDados(resposta);
        if (!manterForm) setForm(formDoModelo(resposta.modelo));
        setErro(false);
      } catch (falha) {
        setErro(true);
        notificar(falha.message, "erro");
      }
    },
    [edicaoId, notificar]
  );

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar as declarações de monitoria.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }

  if (!dados || !form) {
    return (
      <div className={styles.vazio}>
        <p>Carregando...</p>
      </div>
    );
  }

  const modeloAlterado = !iguais(form, formDoModelo(dados.modelo));

  return (
    <>
      <ListaDeclaracoes edicaoId={edicaoId} dados={dados} recarregar={() => carregar(true)} />

      <section className={estilos.secao} aria-labelledby="modelo-declaracao-monitoria">
        <div>
          <h3 id="modelo-declaracao-monitoria" className={estilos.tituloSecao}>
            Modelo da declaração
          </h3>
          <p className={estilos.descricaoSecao}>
            O papel timbrado e o texto da declaração, em A4 retrato. Enquanto nenhum modelo for salvo, vale o texto
            padrão — a declaração já funciona assim.
          </p>
        </div>
        <ModeloCertificadoForm
          edicaoId={edicaoId}
          tipo="DECLARACAO_MONITORIA"
          form={form}
          alterarForm={setForm}
          modeloSalvo={dados.modelo}
          alterado={modeloAlterado}
          layoutPadrao={dados.layouts?.RETRATO}
          marcadores={dados.marcadores}
          exemplo={dados.exemplo}
          aoSalvar={(modelo) => {
            setDados((atual) => ({ ...atual, modelo }));
            setForm(formDoModelo(modelo));
          }}
          api={declaracoesMonitoriaAdmin}
        />
      </section>
    </>
  );
}

function ListaDeclaracoes({ edicaoId, dados, recarregar }) {
  const { notificar } = useToast();
  const tabela = useTabela(dados.declaracoes, COLUNAS);
  const selecao = useSelecaoLinhas(tabela);
  const [confirmacao, setConfirmacao] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [baixandoId, setBaixandoId] = useState(null);

  const { resumo } = dados;

  if (!dados.divulgadoEm) {
    return (
      <div className={styles.vazio}>
        <p>O resultado da monitoria desta edição ainda não foi divulgado.</p>
        <p className={styles.vazioApoio}>
          As declarações ficam disponíveis sozinhas quando você divulgar o resultado, e cada monitor(a)
          selecionado(a) baixa a sua na área do participante. Enquanto isso, ajuste o texto e o papel timbrado no
          modelo abaixo.
        </p>
      </div>
    );
  }

  const idsSelecionadosVisiveis = () =>
    tabela.linhasVisiveis.filter((linha) => selecao.estaSelecionado(linha.id)).map((linha) => linha.id);

  async function executar(acao) {
    setProcessando(true);
    try {
      const resposta = await acao();
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setProcessando(false);
      setConfirmacao(null);
    }
  }

  async function gerar() {
    setGerando(true);
    try {
      const resposta = await declaracoesMonitoriaAdmin.gerar(edicaoId);
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setGerando(false);
    }
  }

  async function baixar(declaracao) {
    setBaixandoId(declaracao.id);
    try {
      await declaracoesMonitoriaAdmin.baixar(edicaoId, declaracao);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setBaixandoId(null);
    }
  }

  function confirmarRevogar(declaracao) {
    setConfirmacao({
      titulo: "Revogar declaração de monitoria",
      mensagem: `A declaração de ${declaracao.nome} (${declaracao.codigo}) some da área do participante e a validação pública passa a mostrá-la como revogada. Dá para restaurar depois.`,
      rotulo: "Revogar",
      perigo: true,
      acao: () => declaracoesMonitoriaAdmin.revogar(edicaoId, declaracao.id),
    });
  }

  function confirmarRestaurar(declaracao) {
    setConfirmacao({
      titulo: "Restaurar declaração de monitoria",
      mensagem: `A declaração de ${declaracao.nome} (${declaracao.codigo}) volta a valer, com o mesmo código.`,
      rotulo: "Restaurar",
      perigo: false,
      acao: () => declaracoesMonitoriaAdmin.restaurar(edicaoId, declaracao.id),
    });
  }

  function confirmarRevogarLote() {
    const ids = idsSelecionadosVisiveis();
    setConfirmacao({
      titulo: "Revogar declarações em lote",
      mensagem: `${ids.length} ${ids.length === 1 ? "declaração será revogada" : "declarações serão revogadas"} (as já revogadas ficam como estão).`,
      rotulo: "Revogar",
      perigo: true,
      acao: async () => {
        const resposta = await declaracoesMonitoriaAdmin.revogarEmLote(edicaoId, ids);
        selecao.limpar();
        return resposta;
      },
    });
  }

  return (
    <>
      <CartoesContadores
        itens={[
          { rotulo: "Monitores com direito", valor: resumo.elegiveis },
          { rotulo: "Declarações válidas", valor: resumo.emitidas, tom: "sucesso" },
          { rotulo: "A gerar", valor: resumo.novas, tom: resumo.novas ? "alerta" : undefined },
          { rotulo: "Revogadas", valor: resumo.revogadas },
        ]}
      />

      <div className={styles.barraAcoes}>
        <p className={styles.textoApoio}>
          Cada monitor(a) selecionado(a) baixa a declaração na própria área, sem você fazer nada — a declaração é
          criada na hora do download. &quot;Atualizar declarações&quot; cria as que faltarem e atualiza o nome e as
          atividades das já emitidas, mantendo o código.
        </p>
        <div className={estilos.acoesCartao}>
          <Botao type="button" variante="secundario" carregando={gerando} onClick={gerar}>
            <RefreshCw size={18} strokeWidth={1.5} aria-hidden="true" />
            Atualizar declarações
          </Botao>
        </div>
      </div>

      {dados.declaracoes.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhuma declaração emitida ainda.</p>
          <p className={styles.vazioApoio}>
            {resumo.novas > 0
              ? 'As declarações saem quando cada monitor(a) baixar a sua. Use "Atualizar declarações" para criá-las agora e conferir.'
              : "Nenhuma inscrição está com a situação Selecionado(a) nesta edição."}
          </p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela
            tabela={tabela}
            nomeArquivo="declaracoes-de-monitoria"
            nomeAba="Declarações de monitoria"
          >
            {selecao.quantidade > 0 && (
              <BotaoAcaoTabela perigo onClick={confirmarRevogarLote}>
                <Ban size={16} strokeWidth={1.5} aria-hidden="true" />
                Revogar ({selecao.quantidade})
              </BotaoAcaoTabela>
            )}
          </BotaoExportarTabela>
          <table className={styles.tabela}>
            <CabecalhoTabela
              tabela={tabela}
              idTabela="declaracoes-monitoria"
              classeAcoes={styles.colunaAcoes}
              selecao={selecao}
            />
            <tbody>
              {tabela.linhasVisiveis.length === 0 && <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 2} />}
              {tabela.linhasVisiveis.map((declaracao) => (
                <tr key={declaracao.id}>
                  <CelulaSelecao
                    selecao={selecao}
                    id={declaracao.id}
                    rotulo={`Selecionar declaração de ${declaracao.nome}`}
                  />
                  <td data-rotulo="Monitor(a)">{declaracao.nome}</td>
                  <td data-rotulo="E-mail">{declaracao.email || "—"}</td>
                  <td data-rotulo="Atividades">{declaracao.funcoes || "—"}</td>
                  <td data-rotulo="Código">
                    <code>{declaracao.codigo}</code>
                  </td>
                  <td data-rotulo="Situação" title={declaracao.motivoRevogacao || undefined}>
                    {declaracao.revogadoEm ? <strong>{ROTULOS_SITUACAO.REVOGADA}</strong> : ROTULOS_SITUACAO.VALIDA}
                  </td>
                  <td data-rotulo="Regra">
                    {declaracao.foraDaRegra ? <strong>{ROTULOS_REGRA.NAO_ATENDE}</strong> : ROTULOS_REGRA.ATENDE}
                  </td>
                  <td data-rotulo="Emitida em">{formatarData(declaracao.emitidoEm)}</td>
                  <td data-rotulo="Ações" className={styles.colunaAcoes}>
                    <div className={styles.acoesLinha}>
                      <button
                        type="button"
                        className={styles.botaoIcone}
                        aria-label={`Baixar declaração de ${declaracao.nome}`}
                        title="Baixar PDF"
                        disabled={baixandoId === declaracao.id}
                        onClick={() => baixar(declaracao)}
                      >
                        <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      {declaracao.revogadoEm ? (
                        <button
                          type="button"
                          className={styles.botaoIcone}
                          aria-label={`Restaurar declaração de ${declaracao.nome}`}
                          title="Restaurar"
                          onClick={() => confirmarRestaurar(declaracao)}
                        >
                          <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.botaoIcone} ${styles.botaoIconePerigo}`}
                          aria-label={`Revogar declaração de ${declaracao.nome}`}
                          title="Revogar"
                          onClick={() => confirmarRevogar(declaracao)}
                        >
                          <Ban size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {confirmacao && (
        <ModalConfirmacao
          titulo={confirmacao.titulo}
          mensagem={confirmacao.mensagem}
          rotuloConfirmar={confirmacao.rotulo}
          perigo={confirmacao.perigo}
          confirmando={processando}
          onConfirmar={() => executar(confirmacao.acao)}
          onCancelar={() => setConfirmacao(null)}
        />
      )}
    </>
  );
}

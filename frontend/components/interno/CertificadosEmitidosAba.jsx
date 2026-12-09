"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, RotateCcw, Ban, Eye, EyeOff, UserPlus, Mail } from "lucide-react";
import Botao from "@/components/forms/Botao";
import BuscaUsuario from "./BuscaUsuario";
import EnviarCertificadosEmailModal from "./EnviarCertificadosEmailModal";
import Campo from "@/components/forms/Campo";
import CampoSelecao from "./CampoSelecao";
import Modal from "./Modal";
import ModalConfirmacao from "./ModalConfirmacao";
import CabecalhoTabela, { CelulaSelecao, LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import useTabela from "./useTabela";
import useSelecaoLinhas from "./useSelecaoLinhas";
import { useToast } from "./ToastProvider";
import { MAX_CERTIFICADOS_ZIP, ROTULOS_TIPO_CERTIFICADO, certificadosAdmin } from "@/lib/certificados";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./CertificadosPainel.module.scss";

const ROTULOS_SITUACAO = { DISPONIVEL: "Disponível", NAO_LIBERADO: "Não liberado", REVOGADO: "Revogado" };
const ROTULOS_REGRA = { ATENDE: "Atende", NAO_ATENDE: "Não atende mais", MANUAL: "Incluído manualmente" };
const ROTULOS_ENVIO = { NAO_ENVIADO: "Não enviado", PENDENTE: "Na fila", ENVIADO: "Enviado", ERRO: "Falhou" };
const textoEnvio = (c) =>
  c.situacaoEmail === "ENVIADO" ? `Enviado em ${formatarData(c.emailEnviadoEm)}` : ROTULOS_ENVIO[c.situacaoEmail];

const situacaoDe = (c) => (c.revogadoEm ? "REVOGADO" : c.liberado ? "DISPONIVEL" : "NAO_LIBERADO");
const regraDe = (c) => (c.origem === "MANUAL" ? "MANUAL" : c.foraDaRegra ? "NAO_ATENDE" : "ATENDE");

function formatarData(valor) {
  return valor ? new Date(valor).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
}

const opcoesDe = (rotulos) => Object.entries(rotulos).map(([valor, rotulo]) => ({ valor, rotulo }));

// rotulos: tipo (ou categoria extra da equipe) → nome, vindo do servidor.
const montarColunas = (rotulos) => [
  { chave: "nome", rotulo: "Nome", valor: (c) => c.nome },
  { chave: "email", rotulo: "E-mail", valor: (c) => c.email || null },
  {
    chave: "tipo",
    rotulo: "Tipo",
    valor: (c) => c.tipo,
    filtro: "select",
    opcoes: opcoesDe(rotulos),
    exportar: (c) => rotulos[c.tipo],
  },
  { chave: "referencia", rotulo: "Atividade / trabalho", valor: (c) => c.referencia || null },
  { chave: "carga", rotulo: "Carga horária", valor: (c) => c.cargaHoraria ?? null },
  { chave: "codigo", rotulo: "Código", valor: (c) => c.codigo },
  {
    chave: "situacao",
    rotulo: "Situação",
    valor: situacaoDe,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_SITUACAO),
    exportar: (c) => ROTULOS_SITUACAO[situacaoDe(c)],
  },
  {
    chave: "regra",
    rotulo: "Regra",
    valor: regraDe,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_REGRA),
    exportar: (c) => ROTULOS_REGRA[regraDe(c)],
  },
  {
    chave: "envio",
    rotulo: "E-mail do certificado",
    valor: (c) => c.situacaoEmail,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_ENVIO),
    exportar: textoEnvio,
  },
  {
    chave: "emitidoEm",
    rotulo: "Emitido em",
    valor: (c) => new Date(c.emitidoEm).getTime(),
    texto: (c) => formatarData(c.emitidoEm),
  },
];

// Quem recebe o certificado de presença em atividade (Edicao.certificadoPresencaCriterio).
const CRITERIOS_PRESENCA = [
  { valor: "PRESENCA_NA_ATIVIDADE", rotulo: "Presença registrada na atividade" },
  { valor: "INSCRITOS_CREDENCIADOS", rotulo: "Inscritos credenciados no evento" },
];

const TIPOS_MANUAIS = ["PARTICIPACAO_EVENTO", "PRESENCA_ATIVIDADE", "AVALIADOR", "MONITOR"];

function ModalIncluirCertificado({ edicaoId, atividades, onFechar, onIncluido }) {
  const { notificar } = useToast();
  const [tipo, setTipo] = useState("PARTICIPACAO_EVENTO");
  const [usuario, setUsuario] = useState(null);
  const [atividadeId, setAtividadeId] = useState("");
  const [erros, setErros] = useState({});
  const [enviando, setEnviando] = useState(false);

  async function incluir(evento) {
    evento.preventDefault();
    const novos = {};
    if (!usuario) novos.usuario = "Escolha a pessoa";
    if (tipo === "PRESENCA_ATIVIDADE" && !atividadeId) novos.atividade = "Escolha a atividade";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    setEnviando(true);
    try {
      const resposta = await certificadosAdmin.incluirManual(edicaoId, {
        tipo,
        usuarioId: usuario.id,
        atividadeId: tipo === "PRESENCA_ATIVIDADE" ? atividadeId : null,
      });
      notificar(resposta.mensagem);
      onIncluido();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Incluir certificado manualmente" onFechar={onFechar}>
      <form className={styles.formulario} onSubmit={incluir} noValidate>
        <p className={styles.textoApoio}>
          Para quem tem direito mas ficou fora da regra (ex. presença não registrada). Apresentação de trabalho sai só
          pela regra; atuação em atividade, pelas pessoas cadastradas nas atividades; e equipe do evento, pela aba
          Equipe do evento.
        </p>
        <CampoSelecao id="incluir-tipo" rotulo="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {TIPOS_MANUAIS.map((valor) => (
            <option key={valor} value={valor}>
              {ROTULOS_TIPO_CERTIFICADO[valor]}
            </option>
          ))}
        </CampoSelecao>
        <BuscaUsuario
          id="incluir-usuario"
          rotulo="Pessoa"
          usuarioSelecionado={usuario}
          onSelecionar={setUsuario}
          erro={erros.usuario}
        />
        {tipo === "PRESENCA_ATIVIDADE" && (
          <CampoSelecao
            id="incluir-atividade"
            rotulo="Atividade"
            value={atividadeId}
            onChange={(e) => setAtividadeId(e.target.value)}
            erro={erros.atividade}
          >
            <option value="">Escolha a atividade</option>
            {atividades.map((atividade) => (
              <option key={atividade.id} value={atividade.id}>
                {atividade.nome}
              </option>
            ))}
          </CampoSelecao>
        )}
        <div className={styles.acoesFormulario}>
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" carregando={enviando}>
            Incluir
          </Botao>
        </div>
      </form>
    </Modal>
  );
}

export default function CertificadosEmitidosAba({ edicaoId, dados, recarregar }) {
  const { notificar } = useToast();
  const rotulos = useMemo(() => Object.fromEntries(dados.tipos.map((t) => [t.tipo, t.rotulo])), [dados.tipos]);
  const COLUNAS = useMemo(() => montarColunas(rotulos), [rotulos]);
  const tabela = useTabela(dados.certificados, COLUNAS);
  const [baixandoZip, setBaixandoZip] = useState(false);
  const selecao = useSelecaoLinhas(tabela);
  const [confirmacao, setConfirmacao] = useState(null);
  const [processando, setProcessando] = useState(false);
  const [baixandoId, setBaixandoId] = useState(null);
  const [incluindo, setIncluindo] = useState(false);
  // null = fechado; { ids } = selecionados; {} = por tipo.
  const [envioEmail, setEnvioEmail] = useState(null);
  const [retomando, setRetomando] = useState(false);
  const [salvandoCriterio, setSalvandoCriterio] = useState(false);
  // Mínimo de avaliações do certificado de avaliador, salvo ao sair do campo.
  const minimoSalvo = dados.minimoAvaliacoes ?? 1;
  const [minimoAvaliacoes, setMinimoAvaliacoes] = useState(String(minimoSalvo));
  const [erroMinimo, setErroMinimo] = useState(null);
  const [salvandoMinimo, setSalvandoMinimo] = useState(false);

  useEffect(() => {
    setMinimoAvaliacoes(String(minimoSalvo));
  }, [minimoSalvo]);

  const tipos = useMemo(() => dados.tipos.map((t) => t.tipo), [dados.tipos]);
  // Um critério só (Edicao.certificadoPresencaCriterio): escolhe quem recebe
  // o certificado de presença e as atividades do verso da participação, então
  // aparece nos dois cartões quando o verso está ligado.
  const criterioPresenca = dados.criterioPresenca || "PRESENCA_NA_ATIVIDADE";
  const versoLigado = Boolean(dados.modelos.PARTICIPACAO_EVENTO?.versoAtividades);
  const presencaLiberada = Boolean(dados.modelos.PRESENCA_ATIVIDADE?.liberadoEm);

  function mostraCriterio(tipo) {
    return tipo === "PRESENCA_ATIVIDADE" || (tipo === "PARTICIPACAO_EVENTO" && versoLigado);
  }

  function textoCriterio(tipo) {
    const quem =
      criterioPresenca === "INSCRITOS_CREDENCIADOS"
        ? "Inscritos (inclusive lista de espera) credenciados no evento."
        : "Só quem teve presença registrada na atividade.";
    if (tipo === "PARTICIPACAO_EVENTO") {
      return `${quem} Mesmo critério do certificado de presença em atividade — use "Gerar" nos dois depois de mudar.`;
    }
    if (!versoLigado) return `${quem} Use "Gerar" depois de mudar.`;
    return presencaLiberada
      ? `${quem} Estas atividades também saem no verso do certificado de participação; os certificados de presença já liberados continuam valendo. Use "Gerar" nos dois depois de mudar.`
      : `${quem} Estas atividades já saem no verso do certificado de participação — para entregar um certificado só, não libere este tipo. Use "Gerar" nos dois depois de mudar.`;
  }
  const { enviando, pendentes, comErro } = dados.envioEmail;

  // Acompanha o envio em segundo plano.
  useEffect(() => {
    if (!enviando) return undefined;
    const intervalo = setInterval(recarregar, 5000);
    return () => clearInterval(intervalo);
  }, [enviando, recarregar]);

  async function retomarEnvio() {
    setRetomando(true);
    try {
      const resposta = await certificadosAdmin.retomarEnvioEmail(edicaoId);
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setRetomando(false);
    }
  }

  async function baixarZip() {
    const ids = idsSelecionadosVisiveis();
    if (ids.length > MAX_CERTIFICADOS_ZIP) {
      notificar(`Selecione no máximo ${MAX_CERTIFICADOS_ZIP} certificados por ZIP.`, "erro");
      return;
    }
    setBaixandoZip(true);
    try {
      await certificadosAdmin.baixarZip(edicaoId, ids);
      notificar(`ZIP com ${ids.length} ${ids.length === 1 ? "certificado baixado" : "certificados baixados"}.`);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setBaixandoZip(false);
    }
  }

  function idsSelecionadosVisiveis() {
    return tabela.linhasVisiveis.filter((linha) => selecao.estaSelecionado(linha.id)).map((linha) => linha.id);
  }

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

  async function baixar(certificado) {
    setBaixandoId(certificado.id);
    try {
      await certificadosAdmin.baixar(edicaoId, certificado);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setBaixandoId(null);
    }
  }

  function confirmarGerar(tipo) {
    const resumo = dados.resumo[tipo];
    const rotulo = rotulos[tipo];
    setConfirmacao({
      titulo: `Gerar certificados — ${rotulo}`,
      mensagem:
        (tipo === "ATUACAO_ATIVIDADE"
          ? "Antes de gerar, as pessoas das atividades sem conta nem e-mail são ligadas à conta que tiver exatamente o mesmo nome (se houver mais de uma, ficam para você ligar em Convidados das atividades). "
          : "") +
        (resumo.novos > 0
          ? `${resumo.novos} ${resumo.novos === 1 ? "certificado novo será criado" : "certificados novos serão criados"} para quem tem direito e ainda não tem. Os já emitidos têm os dados atualizados (nome, atividade, carga) e mantêm o código; os revogados continuam revogados.`
          : "Ninguém novo tem direito a este certificado. Os já emitidos terão os dados atualizados (nome, atividade, carga), mantendo o código."),
      rotulo: "Gerar",
      perigo: false,
      acao: () => certificadosAdmin.gerar(edicaoId, tipo),
    });
  }

  async function alterarCriterioPresenca(criterio) {
    setSalvandoCriterio(true);
    try {
      const resposta = await certificadosAdmin.salvarCriterioPresenca(edicaoId, criterio);
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvandoCriterio(false);
    }
  }

  async function salvarMinimoAvaliacoes() {
    const texto = minimoAvaliacoes.trim();
    const minimo = Number(texto);
    if (texto === "" || !Number.isInteger(minimo) || minimo < 0 || minimo > 1000) {
      setErroMinimo("Informe um número inteiro de 0 a 1000");
      return;
    }
    setErroMinimo(null);
    if (minimo === minimoSalvo) return;
    setSalvandoMinimo(true);
    try {
      const resposta = await certificadosAdmin.salvarMinimoAvaliacoes(edicaoId, minimo);
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
      setMinimoAvaliacoes(String(minimoSalvo));
    } finally {
      setSalvandoMinimo(false);
    }
  }

  function textoMinimoAvaliacoes() {
    if (minimoSalvo > 0) {
      return `Só avaliadores com ao menos ${minimoSalvo} ${minimoSalvo === 1 ? "decisão registrada" : "decisões registradas"} no sistema. Use 0 para emitir a todos os cadastrados na edição. Use "Gerar" depois de mudar.`;
    }
    const usaQuantidade = /\{\{\s*trabalhosAvaliados\s*\}\}/.test(dados.modelos.AVALIADOR?.texto || "");
    return `Todos os avaliadores cadastrados na edição, mesmo sem avaliação no sistema. Use "Gerar" depois de mudar.${
      usaQuantidade ? " Atenção: o texto do modelo usa {{trabalhosAvaliados}}, que sairá 0 para quem avaliou fora do sistema — ajuste o texto na aba Modelos." : ""
    }`;
  }

  function confirmarLiberacao(tipo, liberar) {
    const rotulo = rotulos[tipo];
    setConfirmacao({
      titulo: liberar ? `Liberar certificados — ${rotulo}` : `Ocultar certificados — ${rotulo}`,
      mensagem: liberar
        ? "Os certificados emitidos deste tipo (e os que forem gerados depois) ficam disponíveis para download na área do participante e passam a ser validados publicamente pelo código."
        : "Os participantes deixam de ver e baixar os certificados deste tipo, e a validação pública passa a não encontrá-los. Nada é apagado.",
      rotulo: liberar ? "Liberar" : "Ocultar",
      perigo: !liberar,
      acao: () => certificadosAdmin.definirLiberacao(edicaoId, tipo, liberar),
    });
  }

  function confirmarRevogar(certificado) {
    setConfirmacao({
      titulo: "Revogar certificado",
      mensagem: `O certificado de ${certificado.nome} (${certificado.codigo}) some da área do participante e a validação pública passa a mostrá-lo como revogado. Dá para restaurar depois.`,
      rotulo: "Revogar",
      perigo: true,
      acao: () => certificadosAdmin.revogar(edicaoId, certificado.id),
    });
  }

  function confirmarRestaurar(certificado) {
    setConfirmacao({
      titulo: "Restaurar certificado",
      mensagem: `O certificado de ${certificado.nome} (${certificado.codigo}) volta a valer, com o mesmo código.`,
      rotulo: "Restaurar",
      perigo: false,
      acao: () => certificadosAdmin.restaurar(edicaoId, certificado.id),
    });
  }

  function confirmarRevogarLote() {
    const ids = tabela.linhasVisiveis.filter((linha) => selecao.estaSelecionado(linha.id)).map((linha) => linha.id);
    setConfirmacao({
      titulo: "Revogar certificados em lote",
      mensagem: `${ids.length} ${ids.length === 1 ? "certificado será revogado" : "certificados serão revogados"} (os já revogados ficam como estão).`,
      rotulo: "Revogar",
      perigo: true,
      acao: async () => {
        const resposta = await certificadosAdmin.revogarEmLote(edicaoId, ids);
        selecao.limpar();
        return resposta;
      },
    });
  }

  return (
    <>
      <div className={estilos.gradeTipos}>
        {tipos.map((tipo) => {
          const resumo = dados.resumo[tipo];
          const modelo = dados.modelos[tipo];
          return (
            <article key={tipo} className={estilos.cartaoTipo}>
              <div className={estilos.cabecalhoCartao}>
                <h3 className={estilos.tituloCartao}>{rotulos[tipo]}</h3>
                <span className={modelo.liberadoEm ? styles.tag : estilos.tagNeutra}>
                  {modelo.liberadoEm ? `Liberado em ${formatarData(modelo.liberadoEm)}` : "Não liberado"}
                </span>
              </div>
              <dl className={estilos.numeros}>
                <div>
                  <dt>Emitidos</dt>
                  <dd>{resumo.emitidos}</dd>
                </div>
                <div>
                  <dt>Novos a gerar</dt>
                  <dd>{resumo.novos}</dd>
                </div>
                <div>
                  <dt>Revogados</dt>
                  <dd>{resumo.revogados}</dd>
                </div>
              </dl>
              {mostraCriterio(tipo) && (
                <div className={estilos.criterioCartao}>
                  <CampoSelecao
                    id={`criterio-presenca-${tipo}`}
                    rotulo={tipo === "PARTICIPACAO_EVENTO" ? "Atividades do verso" : "Quem recebe"}
                    value={criterioPresenca}
                    disabled={salvandoCriterio}
                    onChange={(evento) => alterarCriterioPresenca(evento.target.value)}
                  >
                    {CRITERIOS_PRESENCA.map((opcao) => (
                      <option key={opcao.valor} value={opcao.valor}>
                        {opcao.rotulo}
                      </option>
                    ))}
                  </CampoSelecao>
                  <p className={styles.textoApoio}>{textoCriterio(tipo)}</p>
                </div>
              )}
              {tipo === "AVALIADOR" && (
                <div className={estilos.criterioCartao}>
                  <Campo
                    id="minimo-avaliacoes"
                    rotulo="Mínimo de avaliações"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000}
                    step={1}
                    value={minimoAvaliacoes}
                    disabled={salvandoMinimo}
                    erro={erroMinimo}
                    onChange={(evento) => setMinimoAvaliacoes(evento.target.value)}
                    onBlur={salvarMinimoAvaliacoes}
                    onKeyDown={(evento) => {
                      if (evento.key === "Enter") {
                        evento.preventDefault();
                        salvarMinimoAvaliacoes();
                      }
                    }}
                  />
                  <p className={styles.textoApoio}>{textoMinimoAvaliacoes()}</p>
                </div>
              )}
              {resumo.foraDaRegra > 0 && (
                <p className={styles.textoApoio}>
                  {resumo.foraDaRegra} {resumo.foraDaRegra === 1 ? "emitido não atende" : "emitidos não atendem"} mais à
                  regra — revise na tabela (coluna Regra).
                </p>
              )}
              <div className={estilos.acoesCartao}>
                <Botao type="button" variante="secundario" onClick={() => confirmarGerar(tipo)}>
                  <RefreshCw size={16} strokeWidth={1.5} aria-hidden="true" />
                  Gerar
                </Botao>
                {modelo.liberadoEm ? (
                  <Botao type="button" variante="secundario" onClick={() => confirmarLiberacao(tipo, false)}>
                    <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" />
                    Ocultar
                  </Botao>
                ) : (
                  <Botao
                    type="button"
                    variante="secundario"
                    disabled={!modelo.salvo}
                    title={modelo.salvo ? undefined : "Salve o modelo deste tipo antes de liberar"}
                    onClick={() => confirmarLiberacao(tipo, true)}
                  >
                    <Eye size={16} strokeWidth={1.5} aria-hidden="true" />
                    Liberar
                  </Botao>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className={styles.barraAcoes}>
        <p className={styles.textoApoio}>
          Gerar cria os certificados de quem tem direito pela regra do tipo; liberar deixa o tipo disponível na área do
          participante.
        </p>
        <div className={estilos.acoesCartao}>
          <Botao type="button" variante="secundario" onClick={() => setEnvioEmail({})}>
            <Mail size={18} strokeWidth={1.5} aria-hidden="true" />
            Enviar por e-mail
          </Botao>
          <Botao type="button" variante="secundario" onClick={() => setIncluindo(true)}>
            <UserPlus size={18} strokeWidth={1.5} aria-hidden="true" />
            Incluir manualmente
          </Botao>
        </div>
      </div>

      {(enviando || pendentes > 0 || comErro > 0) && (
        <div className={estilos.statusEnvio} role="status">
          <span>
            {enviando
              ? `Enviando certificados por e-mail… ${pendentes} na fila.`
              : `Envio por e-mail parado: ${pendentes} na fila${comErro > 0 ? `, ${comErro} com falha` : ""}.`}
          </span>
          {!enviando && (
            <Botao type="button" variante="secundario" carregando={retomando} onClick={retomarEnvio}>
              <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
              Retomar pendentes e falhas
            </Botao>
          )}
        </div>
      )}

      {dados.certificados.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhum certificado emitido ainda.</p>
          <p className={styles.vazioApoio}>Configure o modelo na aba Modelos e use &quot;Gerar&quot; em cada tipo.</p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela tabela={tabela} nomeArquivo="certificados" nomeAba="Certificados">
            {selecao.quantidade > 0 && (
              <BotaoAcaoTabela onClick={baixarZip} disabled={baixandoZip}>
                <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                {baixandoZip ? "Gerando ZIP…" : `Baixar ZIP (${selecao.quantidade})`}
              </BotaoAcaoTabela>
            )}
            {selecao.quantidade > 0 && (
              <BotaoAcaoTabela onClick={() => setEnvioEmail({ ids: idsSelecionadosVisiveis() })}>
                <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
                Enviar por e-mail ({selecao.quantidade})
              </BotaoAcaoTabela>
            )}
            {selecao.quantidade > 0 && (
              <BotaoAcaoTabela perigo onClick={confirmarRevogarLote}>
                <Ban size={16} strokeWidth={1.5} aria-hidden="true" />
                Revogar ({selecao.quantidade})
              </BotaoAcaoTabela>
            )}
          </BotaoExportarTabela>
          <table className={styles.tabela}>
            <CabecalhoTabela tabela={tabela} idTabela="certificados" classeAcoes={styles.colunaAcoes} selecao={selecao} />
            <tbody>
              {tabela.linhasVisiveis.length === 0 && <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 2} />}
              {tabela.linhasVisiveis.map((certificado) => (
                <tr key={certificado.id}>
                  <CelulaSelecao selecao={selecao} id={certificado.id} rotulo={`Selecionar ${certificado.nome}`} />
                  <td data-rotulo="Nome">{certificado.nome}</td>
                  <td data-rotulo="E-mail">{certificado.email || "—"}</td>
                  <td data-rotulo="Tipo">{rotulos[certificado.tipo]}</td>
                  <td data-rotulo="Atividade / trabalho">{certificado.referencia || "—"}</td>
                  <td data-rotulo="Carga horária">{certificado.cargaHoraria != null ? `${certificado.cargaHoraria} h` : "—"}</td>
                  <td data-rotulo="Código">
                    <code>{certificado.codigo}</code>
                  </td>
                  <td data-rotulo="Situação">
                    {certificado.revogadoEm ? (
                      <strong>Revogado</strong>
                    ) : (
                      ROTULOS_SITUACAO[situacaoDe(certificado)]
                    )}
                  </td>
                  <td data-rotulo="Regra">
                    {certificado.foraDaRegra ? <strong>{ROTULOS_REGRA.NAO_ATENDE}</strong> : ROTULOS_REGRA[regraDe(certificado)]}
                  </td>
                  <td data-rotulo="E-mail do certificado" title={certificado.emailErro || undefined}>
                    {certificado.situacaoEmail === "ERRO" ? <strong>{ROTULOS_ENVIO.ERRO}</strong> : textoEnvio(certificado)}
                  </td>
                  <td data-rotulo="Emitido em">{formatarData(certificado.emitidoEm)}</td>
                  <td data-rotulo="Ações" className={styles.colunaAcoes}>
                    <div className={styles.acoesLinha}>
                      <button
                        type="button"
                        className={styles.botaoIcone}
                        aria-label={`Baixar certificado de ${certificado.nome}`}
                        title="Baixar PDF"
                        disabled={baixandoId === certificado.id}
                        onClick={() => baixar(certificado)}
                      >
                        <Download size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      {certificado.revogadoEm ? (
                        <button
                          type="button"
                          className={styles.botaoIcone}
                          aria-label={`Restaurar certificado de ${certificado.nome}`}
                          title="Restaurar"
                          onClick={() => confirmarRestaurar(certificado)}
                        >
                          <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.botaoIcone} ${styles.botaoIconePerigo}`}
                          aria-label={`Revogar certificado de ${certificado.nome}`}
                          title="Revogar"
                          onClick={() => confirmarRevogar(certificado)}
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

      {envioEmail && (
        <EnviarCertificadosEmailModal
          edicaoId={edicaoId}
          dados={dados}
          idsSelecionados={envioEmail.ids}
          onFechar={() => setEnvioEmail(null)}
          onEnviado={async () => {
            setEnvioEmail(null);
            if (envioEmail.ids) selecao.limpar();
            await recarregar();
          }}
        />
      )}

      {incluindo && (
        <ModalIncluirCertificado
          edicaoId={edicaoId}
          atividades={dados.atividades}
          onFechar={() => setIncluindo(false)}
          onIncluido={async () => {
            setIncluindo(false);
            await recarregar();
          }}
        />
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

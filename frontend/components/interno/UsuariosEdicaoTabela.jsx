"use client";

import { useState } from "react";
import { Mail, ShieldPlus, Award } from "lucide-react";
import CabecalhoTabela, { CelulaSelecao, LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela, { BotaoAcaoTabela } from "./BotaoExportarTabela";
import EnviarEmailModal from "./EnviarEmailModal";
import ModalConfirmacao from "./ModalConfirmacao";
import { useToast } from "./ToastProvider";
import { certificadosAdmin } from "@/lib/certificados";
import useTabela from "./useTabela";
import useSelecaoLinhas from "./useSelecaoLinhas";
import { formatarIdentificacao } from "@/lib/identificacao";
import styles from "./ParticipantesPainel.module.scss";

const ROTULO_PAPEL = {
  ADMIN: "Administrador",
  ORGANIZADOR: "Organizador",
  PARTICIPANTE: "Participante",
};

// Papel efetivo mais alto da conta (enum PapelUsuario): ADMIN > ORGANIZADOR.
function papelPrincipal(usuario) {
  if (usuario.papeis.includes("ADMIN")) return "ADMIN";
  if (usuario.papeis.includes("ORGANIZADOR")) return "ORGANIZADOR";
  return "PARTICIPANTE";
}

// "Sim", "Sim (2)" quando é autora principal de mais de um trabalho, "Não".
function textoAutorPrincipal(quantidade) {
  if (!quantidade) return "Não";
  return quantidade === 1 ? "Sim" : `Sim (${quantidade})`;
}

const COLUNAS = [
  { chave: "nome", rotulo: "Nome", valor: (usuario) => usuario.nome },
  { chave: "email", rotulo: "E-mail", valor: (usuario) => usuario.email },
  {
    chave: "cpf",
    rotulo: "CPF / Documento",
    valor: (usuario) => usuario.cpf || usuario.documentoEstrangeiro || null,
    // Aceita busca com ou sem pontuação (e pelo país, no caso de estrangeiro).
    texto: (usuario) =>
      formatarIdentificacao(usuario) ? `${formatarIdentificacao(usuario)} ${usuario.cpf || ""}` : "",
    exportar: (usuario) => formatarIdentificacao(usuario) || "",
  },
  { chave: "instituicao", rotulo: "Instituição", valor: (usuario) => usuario.instituicao || null },
  {
    chave: "papel",
    rotulo: "Papel",
    valor: papelPrincipal,
    filtro: "select",
    opcoes: Object.entries(ROTULO_PAPEL).map(([valor, rotulo]) => ({ valor, rotulo })),
    exportar: (usuario) => ROTULO_PAPEL[papelPrincipal(usuario)],
  },
  {
    chave: "inscritoNaEdicao",
    rotulo: "Inscrito na edição",
    valor: (usuario) => (usuario.inscritoNaEdicao ? "SIM" : "NAO"),
    filtro: "select",
    opcoes: [
      { valor: "SIM", rotulo: "Sim" },
      { valor: "NAO", rotulo: "Não" },
    ],
    exportar: (usuario) => (usuario.inscritoNaEdicao ? "Sim" : "Não"),
  },
  {
    chave: "atividades",
    rotulo: "Atividades",
    valor: (usuario) => usuario.atividades.confirmadas,
  },
  {
    chave: "listaEspera",
    rotulo: "Lista de espera",
    valor: (usuario) => usuario.atividades.listaEspera,
  },
  {
    chave: "submissoes",
    rotulo: "Submissões",
    // Quantidade de submissões da edição em que a conta enviou ou é autora/
    // coautora. Ordena pelo número; o filtro só separa quem tem de quem não tem.
    valor: (usuario) => usuario.submissoes,
    filtro: "select",
    opcoes: [
      { valor: "COM", rotulo: "Com submissão" },
      { valor: "SEM", rotulo: "Sem submissão" },
    ],
    corresponde: (usuario, valor) => (valor === "COM" ? usuario.submissoes > 0 : usuario.submissoes === 0),
  },
  {
    chave: "autorPrincipal",
    rotulo: "Autor principal",
    // Em quantas submissões da edição a conta é a autora principal. Ordena
    // pelo número; o filtro só separa quem é de quem não é.
    valor: (usuario) => usuario.autorPrincipal,
    filtro: "select",
    opcoes: [
      { valor: "SIM", rotulo: "Sim" },
      { valor: "NAO", rotulo: "Não" },
    ],
    corresponde: (usuario, valor) => (valor === "SIM" ? usuario.autorPrincipal > 0 : usuario.autorPrincipal === 0),
    exportar: (usuario) => textoAutorPrincipal(usuario.autorPrincipal),
  },
];

// Aba "Usuários" da tela de Participantes (ADMIN-only): todas as contas da
// base, com a situação de cada uma na edição aberta. Ações: dar acesso à
// gestão — organizador(a) com permissões ou administrador(a), no
// ConcederAcessoModal aberto pelo ParticipantesPainel — e enviar e-mail às
// linhas selecionadas
// (EnviarEmailModal) ou incluí-las na equipe do evento desta edição (quem
// recebe o certificado "Equipe do evento", aba de mesmo nome em Certificados).
export default function UsuariosEdicaoTabela({ usuarios, aoDarAcesso, edicaoId, edicaoNome }) {
  const tabela = useTabela(usuarios, COLUNAS);
  const selecao = useSelecaoLinhas(tabela);
  const [enviandoEmail, setEnviandoEmail] = useState(false);
  const [confirmandoEquipe, setConfirmandoEquipe] = useState(false);
  const [incluindoEquipe, setIncluindoEquipe] = useState(false);
  const { notificar } = useToast();
  // Na ordem da tabela — o primeiro alimenta a pré-visualização.
  const selecionados = tabela.linhasVisiveis.filter((usuario) => selecao.estaSelecionado(usuario.id));

  async function incluirNaEquipe() {
    setIncluindoEquipe(true);
    try {
      const resposta = await certificadosAdmin.importarMembrosEquipe(
        edicaoId,
        selecionados.map((usuario) => usuario.id)
      );
      notificar(resposta.mensagem);
      selecao.limpar();
      setConfirmandoEquipe(false);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setIncluindoEquipe(false);
    }
  }

  if (usuarios.length === 0) {
    return (
      <div className={styles.vazio}>
        <p>Nenhum usuário encontrado.</p>
      </div>
    );
  }

  return (
    <div className={styles.tabelaWrapper}>
      <BotaoExportarTabela tabela={tabela} nomeArquivo="usuarios" nomeAba="Usuários">
        {selecao.quantidade > 0 && (
          <BotaoAcaoTabela onClick={() => setEnviandoEmail(true)}>
            <Mail size={16} strokeWidth={1.5} aria-hidden="true" />
            Enviar e-mail ({selecao.quantidade})
          </BotaoAcaoTabela>
        )}
        {selecao.quantidade > 0 && (
          <BotaoAcaoTabela onClick={() => setConfirmandoEquipe(true)}>
            <Award size={16} strokeWidth={1.5} aria-hidden="true" />
            Adicionar à equipe do evento ({selecao.quantidade})
          </BotaoAcaoTabela>
        )}
      </BotaoExportarTabela>
      <table className={styles.tabela}>
        <CabecalhoTabela
          tabela={tabela}
          idTabela="usuarios-edicao"
          classeAcoes={styles.colunaAcoes}
          selecao={selecao}
        />
        <tbody>
          {tabela.linhasVisiveis.length === 0 && (
            <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 2} />
          )}
          {tabela.linhasVisiveis.map((usuario) => {
            const papel = papelPrincipal(usuario);

            return (
              <tr key={usuario.id}>
                <CelulaSelecao selecao={selecao} id={usuario.id} rotulo={`Selecionar ${usuario.nome}`} />
                <td data-rotulo="Nome">{usuario.nome}</td>
                <td data-rotulo="E-mail">{usuario.email}</td>
                <td data-rotulo="CPF / Documento">{formatarIdentificacao(usuario) || "—"}</td>
                <td data-rotulo="Instituição">{usuario.instituicao || "—"}</td>
                <td data-rotulo="Papel">
                  {papel === "PARTICIPANTE" ? (
                    ROTULO_PAPEL[papel]
                  ) : (
                    <span className={`${styles.tag} ${papel === "ADMIN" ? styles.tagAdmin : ""}`}>
                      {ROTULO_PAPEL[papel]}
                    </span>
                  )}
                </td>
                <td data-rotulo="Inscrito na edição">{usuario.inscritoNaEdicao ? "Sim" : "Não"}</td>
                <td data-rotulo="Atividades">{usuario.atividades.confirmadas}</td>
                <td data-rotulo="Lista de espera">{usuario.atividades.listaEspera}</td>
                <td data-rotulo="Submissões">{usuario.submissoes}</td>
                <td data-rotulo="Autor principal">{textoAutorPrincipal(usuario.autorPrincipal)}</td>
                <td data-rotulo="Ações" className={styles.colunaAcoes}>
                  {papel !== "ADMIN" && (
                    <div className={styles.acoesLinha}>
                      <button
                        type="button"
                        className={styles.botaoIcone}
                        aria-label={`Dar acesso à gestão para ${usuario.nome}`}
                        title={papel === "ORGANIZADOR" ? "Editar acesso à gestão" : "Dar acesso à gestão"}
                        onClick={() => aoDarAcesso(usuario)}
                      >
                        <ShieldPlus size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {confirmandoEquipe && (
        <ModalConfirmacao
          titulo="Adicionar à equipe do evento"
          mensagem={`${
            selecionados.length === 1
              ? `${selecionados[0].nome} entra`
              : `${selecionados.length} pessoas entram`
          } na equipe do evento desta edição (quem recebe o certificado "Equipe do evento"), com o nome da conta. Quem já está na equipe fica como está. A lista fica em Certificados › Equipe do evento.`}
          rotuloConfirmar="Adicionar"
          perigo={false}
          confirmando={incluindoEquipe}
          onConfirmar={incluirNaEquipe}
          onCancelar={() => setConfirmandoEquipe(false)}
        />
      )}
      {enviandoEmail && (
        <EnviarEmailModal
          edicaoId={edicaoId}
          edicaoNome={edicaoNome}
          destinatarios={selecionados.map(({ id, nome, email }) => ({ id, nome, email }))}
          onFechar={() => setEnviandoEmail(false)}
          onEnviado={selecao.limpar}
        />
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Pencil, Trash2, UserPlus, Users } from "lucide-react";
import Botao from "@/components/forms/Botao";
import Modal from "./Modal";
import ModalConfirmacao from "./ModalConfirmacao";
import CampoTexto from "./CampoTexto";
import BuscaUsuario from "./BuscaUsuario";
import ImportarEquipeGestaoModal from "./ImportarEquipeGestaoModal";
import { ROTULOS_SITUACAO_CONTA, situacaoConta } from "./CampoContaOuEmail";
import CabecalhoTabela, { LinhaSemResultado } from "./CabecalhoTabela";
import BotaoExportarTabela from "./BotaoExportarTabela";
import useTabela from "./useTabela";
import { useToast } from "./ToastProvider";
import { certificadosAdmin } from "@/lib/certificados";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./EquipeEventoAba.module.scss";

const opcoesDe = (rotulos) => Object.entries(rotulos).map(([valor, rotulo]) => ({ valor, rotulo }));

const COLUNAS = [
  { chave: "nome", rotulo: "Nome", valor: (m) => m.nome },
  { chave: "email", rotulo: "E-mail", valor: (m) => m.usuario?.email || m.email || null },
  {
    chave: "conta",
    rotulo: "Conta",
    valor: situacaoConta,
    filtro: "select",
    opcoes: opcoesDe(ROTULOS_SITUACAO_CONTA),
    exportar: (m) => ROTULOS_SITUACAO_CONTA[situacaoConta(m)],
  },
  {
    chave: "certificado",
    rotulo: "Certificado",
    valor: (m) => (m._count.certificados > 0 ? "Emitido" : "Não emitido"),
    filtro: "select",
  },
];

// Adicionar começa só pela busca de conta — quem já se cadastrou sai com o
// nome da conta. Nome e e-mail só aparecem para quem não tem conta (ou na
// edição, para corrigir o nome que sai no certificado).
function ModalMembro({ edicaoId, membro, onFechar, onSalvo }) {
  const { notificar } = useToast();
  const [usuario, setUsuario] = useState(membro?.usuario || null);
  const [semConta, setSemConta] = useState(Boolean(membro && !membro.usuario));
  const [nome, setNome] = useState(membro?.nome || "");
  const [email, setEmail] = useState(membro?.usuario ? "" : membro?.email || "");
  const [erros, setErros] = useState({});
  const [salvando, setSalvando] = useState(false);

  const mostraNome = Boolean(membro) || semConta;

  function selecionar(conta) {
    setUsuario(conta);
    setErros({});
    if (conta) {
      setSemConta(false);
      if (!membro) setNome(conta.nome);
    }
  }

  async function salvar(evento) {
    evento.preventDefault();
    const novos = {};
    const nomeFinal = (mostraNome ? nome : usuario?.nome || "").trim();
    if (!usuario && !semConta) novos.usuarioId = "Escolha a conta da pessoa ou cadastre sem conta";
    else if (nomeFinal.length < 2) novos.nome = "Informe o nome";
    if (!usuario && semConta && email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) {
      novos.email = "Informe um e-mail válido";
    }
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    setSalvando(true);
    try {
      const resposta = await certificadosAdmin.salvarMembroEquipe(edicaoId, membro?.id, {
        nome: nomeFinal,
        ...(usuario ? { usuarioId: usuario.id } : { usuarioId: null, email: email.trim() || null }),
      });
      notificar(resposta.mensagem);
      onSalvo();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal titulo={membro ? "Editar membro da equipe" : "Adicionar membro da equipe"} onFechar={onFechar}>
      <form className={styles.formulario} onSubmit={salvar} noValidate>
        {!semConta && (
          <>
            <BuscaUsuario
              id="membro-conta"
              rotulo="Conta da pessoa"
              usuarioSelecionado={usuario}
              onSelecionar={selecionar}
              erro={erros.usuarioId}
            />
            {!usuario && (
              <button type="button" className={estilos.botaoLink} onClick={() => setSemConta(true)}>
                A pessoa não tem conta
              </button>
            )}
          </>
        )}
        {mostraNome && (
          <CampoTexto
            id="membro-nome"
            rotulo="Nome (como sai no certificado)"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            erro={erros.nome}
          />
        )}
        {semConta && (
          <>
            <CampoTexto
              id="membro-email"
              rotulo="E-mail (opcional)"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              erro={erros.email}
            />
            <p className={styles.textoApoio}>
              Sem conta, o certificado pode ser enviado para esse e-mail. Se a pessoa se cadastrar depois com ele, o
              certificado também aparece na área dela.
            </p>
            <button
              type="button"
              className={estilos.botaoLink}
              onClick={() => {
                setSemConta(false);
                setErros({});
              }}
            >
              Buscar uma conta
            </button>
          </>
        )}
        <div className={styles.acoesFormulario}>
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" carregando={salvando}>
            Salvar
          </Botao>
        </div>
      </form>
    </Modal>
  );
}

// Aba "Equipe do evento" de Certificados: quem recebe o certificado de equipe
// (comissões, coordenação…) nesta edição. Independente da dobra "Comissões e
// Programas" da home.
export default function EquipeEventoAba({ edicaoId, equipe, recarregar }) {
  const { notificar } = useToast();
  const tabela = useTabela(equipe, COLUNAS);
  const [editando, setEditando] = useState(null); // null | "novo" | membro
  const [importando, setImportando] = useState(false);
  const [excluindo, setExcluindo] = useState(null);
  const [processando, setProcessando] = useState(false);

  async function excluir() {
    setProcessando(true);
    try {
      const resposta = await certificadosAdmin.excluirMembroEquipe(edicaoId, excluindo.id);
      notificar(resposta.mensagem);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setProcessando(false);
      setExcluindo(null);
    }
  }

  return (
    <>
      <div className={styles.barraAcoes}>
        <p className={styles.textoApoio}>
          Quem recebe o certificado &quot;Equipe do evento&quot;. Depois de incluir, use &quot;Gerar&quot; nesse tipo, na
          aba Emitidos.
        </p>
        <div className={estilos.acoes}>
          <Botao type="button" variante="secundario" onClick={() => setImportando(true)}>
            <Users size={18} strokeWidth={1.5} aria-hidden="true" />
            Importar da equipe de gestão
          </Botao>
          <Botao type="button" onClick={() => setEditando("novo")}>
            <UserPlus size={18} strokeWidth={1.5} aria-hidden="true" />
            Adicionar membro
          </Botao>
        </div>
      </div>

      {equipe.length === 0 ? (
        <div className={styles.vazio}>
          <p>Nenhum membro da equipe cadastrado.</p>
          <p className={styles.vazioApoio}>Adicione as pessoas das comissões e da coordenação uma a uma, ou importe da equipe de gestão.</p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela tabela={tabela} nomeArquivo="equipe-do-evento" nomeAba="Equipe do evento" />
          <table className={styles.tabela}>
            <CabecalhoTabela tabela={tabela} idTabela="equipe-evento" classeAcoes={styles.colunaAcoes} />
            <tbody>
              {tabela.linhasVisiveis.length === 0 && <LinhaSemResultado tabela={tabela} colSpan={COLUNAS.length + 1} />}
              {tabela.linhasVisiveis.map((membro) => (
                <tr key={membro.id}>
                  <td data-rotulo="Nome">{membro.nome}</td>
                  <td data-rotulo="E-mail">{membro.usuario?.email || membro.email || "—"}</td>
                  <td data-rotulo="Conta">{ROTULOS_SITUACAO_CONTA[situacaoConta(membro)]}</td>
                  <td data-rotulo="Certificado">{membro._count.certificados > 0 ? "Emitido" : "Não emitido"}</td>
                  <td data-rotulo="Ações" className={styles.colunaAcoes}>
                    <div className={styles.acoesLinha}>
                      <button
                        type="button"
                        className={styles.botaoIcone}
                        aria-label={`Editar ${membro.nome}`}
                        title="Editar"
                        onClick={() => setEditando(membro)}
                      >
                        <Pencil size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={`${styles.botaoIcone} ${styles.botaoIconePerigo}`}
                        aria-label={`Remover ${membro.nome} da equipe`}
                        title="Remover"
                        onClick={() => setExcluindo(membro)}
                      >
                        <Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <ModalMembro
          edicaoId={edicaoId}
          membro={editando === "novo" ? null : editando}
          onFechar={() => setEditando(null)}
          onSalvo={async () => {
            setEditando(null);
            await recarregar();
          }}
        />
      )}

      {importando && (
        <ImportarEquipeGestaoModal
          edicaoId={edicaoId}
          onFechar={() => setImportando(false)}
          onImportado={async () => {
            setImportando(false);
            await recarregar();
          }}
        />
      )}

      {excluindo && (
        <ModalConfirmacao
          titulo="Remover da equipe"
          mensagem={`Remover ${excluindo.nome} da equipe do evento? Quem já tem certificado emitido precisa ter o certificado revogado antes.`}
          rotuloConfirmar="Remover"
          confirmando={processando}
          onConfirmar={excluir}
          onCancelar={() => setExcluindo(null)}
        />
      )}
    </>
  );
}

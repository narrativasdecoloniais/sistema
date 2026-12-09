"use client";

import { useMemo, useState } from "react";
import { FilePenLine, Pencil, Plus, Trash2, UserPlus, Users } from "lucide-react";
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
function ModalMembro({ edicaoId, categoriaId, membro, onFechar, onSalvo }) {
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
        ...(membro ? {} : { categoriaId }),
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

// Criar e renomear o certificado extra (categoria) da equipe.
function ModalCategoria({ edicaoId, categoria, onFechar, onSalva }) {
  const { notificar } = useToast();
  const [nome, setNome] = useState(categoria?.nome || "");
  const [erro, setErro] = useState(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(evento) {
    evento.preventDefault();
    if (nome.trim().length < 2) {
      setErro("Informe o nome");
      return;
    }
    setSalvando(true);
    try {
      const resposta = categoria
        ? await certificadosAdmin.renomearCategoria(edicaoId, categoria.id, { nome })
        : await certificadosAdmin.criarCategoria(edicaoId, { nome });
      notificar(resposta.mensagem);
      onSalva(resposta.categoria);
    } catch (e) {
      notificar(e.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal titulo={categoria ? "Renomear certificado" : "Novo certificado da equipe"} onFechar={onFechar}>
      <form className={styles.formulario} onSubmit={salvar} noValidate>
        <CampoTexto
          id="categoria-nome"
          rotulo="Nome do certificado"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          erro={erro}
        />
        <p className={styles.textoApoio}>
          Ex.: &quot;Intérprete de Libras&quot;. O nome vira o campo função do certificado e o rótulo na lista de
          certificados. Depois, escreva o modelo na aba Modelos e inclua as pessoas aqui.
        </p>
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
export default function EquipeEventoAba({ edicaoId, equipe, categorias = [], recarregar, aoAbrirModelo }) {
  const { notificar } = useToast();
  // null = equipe padrão; senão o id de uma categoria extra (ex.: "Intérprete de Libras").
  const [categoriaId, setCategoriaId] = useState(null);
  const categoriaAtual = categorias.find((c) => c.id === categoriaId) || null;
  const idAtivo = categoriaAtual ? categoriaAtual.id : null;
  const doGrupo = useMemo(() => equipe.filter((m) => (m.categoriaId || null) === idAtivo), [equipe, idAtivo]);
  const tabela = useTabela(doGrupo, COLUNAS);
  const [editando, setEditando] = useState(null); // null | "novo" | membro
  const [importando, setImportando] = useState(false);
  const [excluindo, setExcluindo] = useState(null);
  const [editandoCategoria, setEditandoCategoria] = useState(null); // null | "nova" | categoria
  const [excluindoCategoria, setExcluindoCategoria] = useState(false);
  const [processando, setProcessando] = useState(false);
  const nomeDaLista = categoriaAtual ? categoriaAtual.nome : "Equipe do evento";

  async function excluirCategoria() {
    setProcessando(true);
    try {
      const resposta = await certificadosAdmin.excluirCategoria(edicaoId, categoriaAtual.id);
      notificar(resposta.mensagem);
      setCategoriaId(null);
      await recarregar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setProcessando(false);
      setExcluindoCategoria(false);
    }
  }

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
      <div className={estilos.seletorListas} role="group" aria-label="Lista de certificado da equipe">
        {[{ id: null, nome: "Equipe do evento" }, ...categorias].map((lista) => (
          <button
            key={lista.id || "padrao"}
            type="button"
            aria-pressed={idAtivo === lista.id}
            className={`${estilos.opcaoLista} ${idAtivo === lista.id ? estilos.opcaoListaAtiva : ""}`}
            onClick={() => setCategoriaId(lista.id)}
          >
            {lista.nome}
          </button>
        ))}
        <button type="button" className={estilos.opcaoNova} onClick={() => setEditandoCategoria("nova")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          Novo certificado
        </button>
      </div>

      <div className={styles.barraAcoes}>
        <p className={styles.textoApoio}>
          Quem recebe o certificado &quot;{nomeDaLista}&quot;. Depois de incluir, use &quot;Gerar&quot; nesse tipo, na
          aba Emitidos.
          {categoriaAtual && " O nome do certificado entra como função de cada pessoa."}
        </p>
        <div className={estilos.acoes}>
          {categoriaAtual && (
            <>
              <Botao type="button" variante="secundario" onClick={() => aoAbrirModelo?.(`EQUIPE_EVENTO:${categoriaAtual.id}`)}>
                <FilePenLine size={18} strokeWidth={1.5} aria-hidden="true" />
                Editar modelo
              </Botao>
              <Botao type="button" variante="secundario" onClick={() => setEditandoCategoria(categoriaAtual)}>
                <Pencil size={18} strokeWidth={1.5} aria-hidden="true" />
                Renomear
              </Botao>
              <Botao type="button" variante="secundario" onClick={() => setExcluindoCategoria(true)}>
                <Trash2 size={18} strokeWidth={1.5} aria-hidden="true" />
                Excluir certificado
              </Botao>
            </>
          )}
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

      {doGrupo.length === 0 ? (
        <div className={styles.vazio}>
          <p>{categoriaAtual ? `Ninguém na lista de ${categoriaAtual.nome} ainda.` : "Nenhum membro da equipe cadastrado."}</p>
          <p className={styles.vazioApoio}>
            {categoriaAtual
              ? "Adicione as pessoas uma a uma ou importe da equipe de gestão."
              : "Adicione as pessoas das comissões e da coordenação uma a uma, ou importe da equipe de gestão."}
          </p>
        </div>
      ) : (
        <div className={styles.tabelaWrapper}>
          <BotaoExportarTabela tabela={tabela} nomeArquivo={`equipe-${nomeDaLista.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} nomeAba={nomeDaLista.slice(0, 30)} />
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
          categoriaId={idAtivo}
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
          categoriaId={idAtivo}
          onFechar={() => setImportando(false)}
          onImportado={async () => {
            setImportando(false);
            await recarregar();
          }}
        />
      )}

      {editandoCategoria && (
        <ModalCategoria
          edicaoId={edicaoId}
          categoria={editandoCategoria === "nova" ? null : editandoCategoria}
          onFechar={() => setEditandoCategoria(null)}
          onSalva={async (categoria) => {
            setEditandoCategoria(null);
            setCategoriaId(categoria.id);
            await recarregar();
          }}
        />
      )}

      {excluindoCategoria && categoriaAtual && (
        <ModalConfirmacao
          titulo="Excluir certificado"
          mensagem={`Excluir o certificado "${categoriaAtual.nome}" e o modelo salvo dele? Só é possível sem pessoas na lista e sem certificados emitidos.`}
          rotuloConfirmar="Excluir"
          confirmando={processando}
          onConfirmar={excluirCategoria}
          onCancelar={() => setExcluindoCategoria(false)}
        />
      )}

      {excluindo && (
        <ModalConfirmacao
          titulo="Remover da equipe"
          mensagem={`Remover ${excluindo.nome} da lista "${nomeDaLista}"? Quem já tem certificado emitido precisa ter o certificado revogado antes.`}
          rotuloConfirmar="Remover"
          confirmando={processando}
          onConfirmar={excluir}
          onCancelar={() => setExcluindo(null)}
        />
      )}
    </>
  );
}

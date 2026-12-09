"use client";

import { useEffect, useMemo, useState } from "react";
import Botao from "@/components/forms/Botao";
import Modal from "./Modal";
import CampoTexto from "./CampoTexto";
import CampoSelecao from "./CampoSelecao";
import CampoCheckbox from "./CampoCheckbox";
import { useToast } from "./ToastProvider";
import { certificadosAdmin } from "@/lib/certificados";
import styles from "./ImportarEquipeGestaoModal.module.scss";

const ROTULOS_PAPEL = { ADMIN: "Administrador(a)", ORGANIZADOR: "Organizador(a)" };

const semAcento = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// "Importar da equipe de gestão" da aba Equipe do evento: administradores e
// organizadores (aba Equipe de Participantes) escolhidos um a um. O papel vale
// para todas as edições, então nada entra sem ser marcado aqui.
export default function ImportarEquipeGestaoModal({ edicaoId, categoriaId = null, onFechar, onImportado }) {
  const { notificar } = useToast();
  const [candidatos, setCandidatos] = useState(null);
  const [erroCarga, setErroCarga] = useState(null);
  const [busca, setBusca] = useState("");
  const [papel, setPapel] = useState("");
  const [marcados, setMarcados] = useState(() => new Set());
  const [importando, setImportando] = useState(false);

  useEffect(() => {
    let ativo = true;
    certificadosAdmin
      .candidatosEquipeGestao(edicaoId, categoriaId)
      .then((dados) => ativo && setCandidatos(dados.candidatos))
      .catch((erro) => ativo && setErroCarga(erro.message));
    return () => {
      ativo = false;
    };
  }, [edicaoId, categoriaId]);

  const visiveis = useMemo(() => {
    if (!candidatos) return [];
    const termo = semAcento(busca.trim());
    return candidatos.filter(
      (c) => (!papel || c.papel === papel) && (!termo || semAcento(`${c.nome} ${c.email}`).includes(termo))
    );
  }, [candidatos, busca, papel]);

  const disponiveisVisiveis = visiveis.filter((c) => !c.naEquipe);
  const todosVisiveisMarcados =
    disponiveisVisiveis.length > 0 && disponiveisVisiveis.every((c) => marcados.has(c.id));
  const jaNaEquipe = candidatos ? candidatos.filter((c) => c.naEquipe).length : 0;

  function alternar(id, marcar) {
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (marcar) novo.add(id);
      else novo.delete(id);
      return novo;
    });
  }

  function alternarVisiveis(marcar) {
    setMarcados((atual) => {
      const novo = new Set(atual);
      disponiveisVisiveis.forEach((c) => (marcar ? novo.add(c.id) : novo.delete(c.id)));
      return novo;
    });
  }

  async function importar() {
    setImportando(true);
    try {
      const resposta = await certificadosAdmin.importarMembrosEquipe(edicaoId, [...marcados], categoriaId);
      notificar(resposta.mensagem);
      onImportado();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setImportando(false);
    }
  }

  return (
    <Modal
      titulo="Importar da equipe de gestão"
      onFechar={onFechar}
      largo
      telaCheiaNoCelular
      rodape={
        <div className={styles.rodape}>
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="button" onClick={importar} carregando={importando} disabled={marcados.size === 0}>
            {marcados.size > 0 ? `Incluir na equipe (${marcados.size})` : "Incluir na equipe"}
          </Botao>
        </div>
      }
    >
      <div className={styles.conteudo}>
        <p className={styles.apoio}>
          Administradores e organizadores com acesso à gestão do site. Esse acesso vale para todas as edições, então
          marque só quem fez parte da equipe desta edição. Entram com o nome da conta.
        </p>

        {erroCarga && <p className={styles.erro}>{erroCarga}</p>}
        {!candidatos && !erroCarga && <p className={styles.apoio}>Carregando...</p>}

        {candidatos && (
          <>
            <div className={styles.filtros}>
              <CampoTexto
                id="importar-equipe-busca"
                rotulo="Buscar"
                value={busca}
                placeholder="Nome ou e-mail"
                onChange={(evento) => setBusca(evento.target.value)}
              />
              <CampoSelecao
                id="importar-equipe-papel"
                rotulo="Acesso"
                value={papel}
                onChange={(evento) => setPapel(evento.target.value)}
              >
                <option value="">Todos</option>
                <option value="ADMIN">Administradores</option>
                <option value="ORGANIZADOR">Organizadores</option>
              </CampoSelecao>
            </div>

            <div className={styles.barra}>
              <CampoCheckbox
                id="importar-equipe-todos"
                rotulo="Marcar todos da lista"
                checked={todosVisiveisMarcados}
                disabled={disponiveisVisiveis.length === 0}
                onChange={alternarVisiveis}
              />
              <span className={styles.contagem}>
                {visiveis.length} {visiveis.length === 1 ? "pessoa" : "pessoas"}
                {jaNaEquipe > 0 ? ` · ${jaNaEquipe} já na equipe` : ""}
              </span>
            </div>

            {visiveis.length === 0 ? (
              <p className={styles.apoio}>Ninguém encontrado com esses filtros.</p>
            ) : (
              <ul className={styles.lista}>
                {visiveis.map((c) => (
                  <li key={c.id} className={c.naEquipe ? styles.itemNaEquipe : styles.item}>
                    <CampoCheckbox
                      id={`importar-equipe-${c.id}`}
                      rotulo={
                        <span className={styles.pessoa}>
                          <span className={styles.nome}>{c.nome}</span>
                          <span className={styles.detalhe}>
                            {c.email} · {ROTULOS_PAPEL[c.papel]}
                            {c.naEquipe ? " · já está na equipe" : ""}
                          </span>
                        </span>
                      }
                      checked={c.naEquipe || marcados.has(c.id)}
                      disabled={c.naEquipe}
                      onChange={(marcar) => alternar(c.id, marcar)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

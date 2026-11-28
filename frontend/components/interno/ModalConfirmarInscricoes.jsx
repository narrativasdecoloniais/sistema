"use client";

import { useMemo, useState } from "react";
import Modal from "./Modal";
import CampoCheckbox from "./CampoCheckbox";
import Botao from "@/components/forms/Botao";
import Alerta from "@/components/forms/Alerta";
import { apiClient } from "@/lib/apiClient";
import { useToast } from "./ToastProvider";
import styles from "./ModalAcaoInscricoes.module.scss";

function plural(n, singular, pluralTexto) {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}

// Confirma em lote as inscrições selecionadas que estão em lista de espera.
// As contas abaixo são só para o texto e para saber se precisa perguntar
// sobre o limite de vagas — o servidor refaz tudo antes de gravar.
export default function ModalConfirmarInscricoes({
  edicaoId,
  todas,
  selecionadas,
  atividades,
  onCancelar,
  onConcluir,
}) {
  const { notificar } = useToast();
  const [limite, setLimite] = useState(""); // "ignorar" | "respeitar"
  const [avisarPorEmail, setAvisarPorEmail] = useState(true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const resumo = useMemo(() => {
    const naEspera = selecionadas.filter((inscricao) => inscricao.status === "LISTA_ESPERA");
    const porAtividade = new Map();
    for (const inscricao of naEspera) {
      const atual = porAtividade.get(inscricao.atividade.id) || 0;
      porAtividade.set(inscricao.atividade.id, atual + 1);
    }

    let excedente = 0;
    const atividadesCheias = [];
    for (const [atividadeId, escolhidas] of porAtividade) {
      const atividade = atividades.find((item) => item.id === atividadeId);
      if (!atividade || atividade.semLimiteVagas) continue;
      const confirmadas = todas.filter(
        (item) => item.atividade.id === atividadeId && item.status === "CONFIRMADA"
      ).length;
      const vagasLivres = Math.max(0, (atividade.vagas ?? 0) - confirmadas);
      const sobra = Math.max(0, escolhidas - vagasLivres);
      if (sobra > 0) {
        excedente += sobra;
        atividadesCheias.push(atividade.nome);
      }
    }

    return {
      naEspera: naEspera.length,
      jaConfirmadas: selecionadas.length - naEspera.length,
      excedente,
      atividadesCheias,
    };
  }, [selecionadas, todas, atividades]);

  const precisaDecidirLimite = resumo.excedente > 0;
  const podeConfirmar = resumo.naEspera > 0 && (!precisaDecidirLimite || limite);

  async function confirmar() {
    setErro("");
    setEnviando(true);
    try {
      const resultado = await apiClient.post(
        `/edicoes/${edicaoId}/inscricoes-atividades/confirmacao-em-lote`,
        {
          ids: selecionadas.map((inscricao) => inscricao.id),
          ...(precisaDecidirLimite ? { ignorarLimite: limite === "ignorar" } : {}),
          avisarPorEmail,
        }
      );
      const partes = [
        plural(resultado.promovidas.length, "inscrição confirmada", "inscrições confirmadas"),
      ];
      if (resultado.naoCouberam > 0) {
        partes.push(`${resultado.naoCouberam} sem vaga, ainda na lista de espera`);
      }
      notificar(`${partes.join(" · ")}.`);
      onConcluir(resultado);
    } catch (e) {
      setErro(e.message);
      notificar(e.message, "erro");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Confirmar inscrições selecionadas" onFechar={onCancelar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          {resumo.naEspera === 0 ? (
            "Nenhuma das inscrições selecionadas está em lista de espera."
          ) : (
            <>
              <strong>{plural(resumo.naEspera, "inscrição sai", "inscrições saem")} da lista de espera</strong>{" "}
              e {resumo.naEspera === 1 ? "passa" : "passam"} a confirmada
              {resumo.naEspera === 1 ? "" : "s"}. A ordem da fila não é usada aqui: confirma exatamente quem
              você selecionou.
            </>
          )}
        </p>

        {resumo.jaConfirmadas > 0 && (
          <ul className={styles.avisos}>
            <li>
              {plural(resumo.jaConfirmadas, "inscrição já está confirmada", "inscrições já estão confirmadas")}{" "}
              e {resumo.jaConfirmadas === 1 ? "fica" : "ficam"} como {resumo.jaConfirmadas === 1 ? "está" : "estão"}.
            </li>
          </ul>
        )}

        {precisaDecidirLimite && (
          <fieldset className={styles.decisao}>
            <legend className={styles.legenda}>
              {plural(resumo.excedente, "inscrição passa", "inscrições passam")} das vagas livres
              {resumo.atividadesCheias.length > 0 ? ` de ${resumo.atividadesCheias.join(", ")}` : ""}. O que
              fazer?
            </legend>
            <label className={styles.opcao}>
              <input
                type="radio"
                name="limite-confirmacao"
                checked={limite === "ignorar"}
                onChange={() => setLimite("ignorar")}
              />
              <span>Ignorar o limite — todas as selecionadas ficam confirmadas</span>
            </label>
            <label className={styles.opcao}>
              <input
                type="radio"
                name="limite-confirmacao"
                checked={limite === "respeitar"}
                onChange={() => setLimite("respeitar")}
              />
              <span>Respeitar o limite — confirma só quem cabe; o resto continua na lista de espera</span>
            </label>
          </fieldset>
        )}

        {resumo.naEspera > 0 && (
          <CampoCheckbox
            id="confirmar-avisar"
            rotulo="Avisar por e-mail quem for confirmado"
            checked={avisarPorEmail}
            onChange={setAvisarPorEmail}
          />
        )}

        <div className={styles.acoes}>
          <Botao type="button" variante="secundario" onClick={onCancelar}>
            Cancelar
          </Botao>
          <Botao type="button" carregando={enviando} disabled={!podeConfirmar} onClick={confirmar}>
            Confirmar {resumo.naEspera > 0 ? plural(resumo.naEspera, "inscrição", "inscrições") : ""}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

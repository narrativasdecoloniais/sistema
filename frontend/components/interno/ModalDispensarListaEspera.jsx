"use client";

import { useMemo, useState } from "react";
import Modal from "./Modal";
import CampoArea from "./CampoArea";
import CampoCheckbox from "./CampoCheckbox";
import Botao from "@/components/forms/Botao";
import Alerta from "@/components/forms/Alerta";
import { apiClient } from "@/lib/apiClient";
import { useToast } from "./ToastProvider";
import styles from "./ModalAcaoInscricoes.module.scss";

const LIMITE_OBSERVACAO = 500;

function plural(n, singular, pluralTexto) {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}

// Dispensa da lista de espera: apaga as inscrições selecionadas (todas em lista
// de espera) e convida cada pessoa por e-mail a escolher outra atividade com
// vaga. As contas abaixo são só para o texto — o servidor refaz tudo antes de
// gravar e recusa qualquer id que não esteja em lista de espera.
export default function ModalDispensarListaEspera({
  edicaoId,
  selecionadas,
  atividades,
  onCancelar,
  onConcluir,
}) {
  const { notificar } = useToast();
  const [observacao, setObservacao] = useState("");
  const [avisarPorEmail, setAvisarPorEmail] = useState(true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const resumo = useMemo(() => {
    const naEspera = selecionadas.filter((inscricao) => inscricao.status === "LISTA_ESPERA");
    const nomesAtividades = [...new Set(naEspera.map((inscricao) => inscricao.atividade.nome))];
    return {
      naEspera: naEspera.length,
      confirmadas: selecionadas.length - naEspera.length,
      comPresenca: selecionadas.filter((inscricao) => inscricao.presencaEm).length,
      nomesAtividades,
    };
  }, [selecionadas]);

  // Só para a organização saber se o convite do e-mail faz sentido: a contagem
  // sai do que a página já carregou, e não entra no e-mail.
  const atividadesComVaga = useMemo(
    () =>
      atividades.filter(
        (atividade) =>
          atividade.exigeInscricao &&
          (atividade.semLimiteVagas ||
            (atividade.vagas ?? 0) > (atividade.inscritos?.confirmadas ?? 0))
      ).length,
    [atividades]
  );

  const bloqueado = resumo.confirmadas > 0 || resumo.comPresenca > 0;
  const podeDispensar = resumo.naEspera > 0 && !bloqueado;

  async function confirmar() {
    setErro("");
    setEnviando(true);
    try {
      const ids = selecionadas.map((inscricao) => inscricao.id);
      const observacaoLimpa = observacao.trim();
      const resultado = await apiClient.post(
        `/edicoes/${edicaoId}/inscricoes-atividades/dispensa-em-lote`,
        {
          ids,
          avisarPorEmail,
          ...(observacaoLimpa ? { observacao: observacaoLimpa } : {}),
        }
      );
      const partes = [
        `${plural(resultado.excluidas, "inscrição dispensada", "inscrições dispensadas")} da lista de espera`,
      ];
      if (resultado.emailsEmFila > 0) {
        partes.push(`${plural(resultado.emailsEmFila, "e-mail", "e-mails")} na fila`);
      }
      notificar(`${partes.join(" · ")}.`);
      onConcluir({ ids, ...resultado });
    } catch (e) {
      setErro(e.message);
      notificar(e.message, "erro");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Dispensar da lista de espera" onFechar={onCancelar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          {resumo.naEspera === 0 ? (
            "Nenhuma das inscrições selecionadas está em lista de espera."
          ) : (
            <>
              <strong>
                {plural(resumo.naEspera, "inscrição sai", "inscrições saem")} da lista de espera
              </strong>{" "}
              de {resumo.nomesAtividades.length === 1 ? "" : `${resumo.nomesAtividades.length} atividades: `}
              {resumo.nomesAtividades.join(", ")}. A inscrição no evento continua valendo — sai só a
              inscrição nessas atividades.
            </>
          )}
        </p>

        {(bloqueado || resumo.naEspera > 0) && (
          <ul className={styles.avisos}>
            {resumo.confirmadas > 0 && (
              <li>
                {plural(resumo.confirmadas, "inscrição selecionada está", "inscrições selecionadas estão")}{" "}
                confirmada{resumo.confirmadas === 1 ? "" : "s"}: use a exclusão em lote para elas, que
                libera a vaga e promove a fila.
              </li>
            )}
            {resumo.comPresenca > 0 && (
              <li>
                {plural(resumo.comPresenca, "inscrição selecionada já tem", "inscrições selecionadas já têm")}{" "}
                presença registrada e não pode{resumo.comPresenca === 1 ? "" : "m"} ser dispensada
                {resumo.comPresenca === 1 ? "" : "s"}.
              </li>
            )}
            {!bloqueado && (
              <li>
                {atividadesComVaga === 0
                  ? "Nenhuma atividade da edição está com vaga agora — o e-mail convida a escolher outra, mas pode não haver opção."
                  : `${plural(atividadesComVaga, "atividade ainda está", "atividades ainda estão")} com vaga nesta edição.`}
              </li>
            )}
            {!bloqueado && <li>Essa ação não pode ser desfeita.</li>}
          </ul>
        )}

        {podeDispensar && (
          <>
            <CampoCheckbox
              id="dispensa-avisar"
              rotulo="Avisar por e-mail quem for dispensado, convidando a escolher outra atividade"
              checked={avisarPorEmail}
              onChange={setAvisarPorEmail}
            />

            {avisarPorEmail && (
              <div>
                <CampoArea
                  id="dispensa-observacao"
                  rotulo="Observação para o e-mail (opcional)"
                  linhas={4}
                  value={observacao}
                  maxLength={LIMITE_OBSERVACAO}
                  onChange={(evento) => setObservacao(evento.target.value)}
                  placeholder="Ex.: as vagas desta oficina esgotaram e não haverá nova turma."
                />
                <p className={styles.apoio}>
                  Entra em destaque no e-mail, só neste envio. {observacao.length}/
                  {LIMITE_OBSERVACAO} caracteres.
                </p>
              </div>
            )}
          </>
        )}

        <div className={styles.acoes}>
          <Botao type="button" variante="secundario" onClick={onCancelar}>
            Cancelar
          </Botao>
          <Botao type="button" carregando={enviando} disabled={!podeDispensar} onClick={confirmar}>
            Dispensar {resumo.naEspera > 0 ? plural(resumo.naEspera, "inscrição", "inscrições") : ""}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

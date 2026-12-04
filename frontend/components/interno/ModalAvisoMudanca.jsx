"use client";

import { useState } from "react";
import Modal from "./Modal";
import CampoArea from "./CampoArea";
import Botao from "@/components/forms/Botao";
import Alerta from "@/components/forms/Alerta";
import { apiClient } from "@/lib/apiClient";
import { useToast } from "./ToastProvider";
import styles from "./ModalAcaoInscricoes.module.scss";

function plural(n, singular, pluralTexto) {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}

// Datas "ingênuas" (horário de Brasília gravado como UTC).
const formatador = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function horario(atividade) {
  return `${formatador.format(new Date(atividade.inicioAtividade))} até ${formatador.format(
    new Date(atividade.fimAtividade)
  )}`;
}

export default function ModalAvisoMudanca({ edicaoId, anterior, nova, resumo, onFechar }) {
  const { notificar } = useToast();
  const [observacao, setObservacao] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const total = resumo.confirmadas + resumo.emEspera;

  async function enviar() {
    setErro("");
    setEnviando(true);
    try {
      const { resultado } = await apiClient.post(`/edicoes/${edicaoId}/atividades/${nova.id}/aviso-mudanca`, {
        anterior: {
          inicioAtividade: anterior.inicioAtividade,
          fimAtividade: anterior.fimAtividade,
          local: anterior.local || null,
        },
        observacao: observacao.trim() || undefined,
      });
      notificar(`Aviso a caminho de ${plural(resultado.emailsEmFila, "pessoa", "pessoas")}.`);
      onFechar();
    } catch (e) {
      setErro(e.message);
      notificar(e.message, "erro");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Avisar os inscritos da mudança?" onFechar={onFechar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          <strong>{nova.nome}</strong> foi salva com mudança de horário ou local.
        </p>
        <ul className={styles.avisos}>
          <li>
            Antes: {horario(anterior)} · {anterior.local || "sem local"}
          </li>
          <li>
            Agora: <strong>{horario(nova)} · {nova.local || "sem local"}</strong>
          </li>
          <li>
            Recebem o aviso: {plural(resumo.confirmadas, "confirmada", "confirmadas")}
            {resumo.emEspera > 0 && ` e ${resumo.emEspera} na lista de espera`}.
          </li>
          {resumo.comConflito > 0 && (
            <li>
              <strong>{plural(resumo.comConflito, "pessoa tem", "pessoas têm")} outra atividade nesse horário</strong>;
              o e-mail diz qual é e pede para escolher. Ninguém é desinscrito.
            </li>
          )}
        </ul>

        <CampoArea
          id="aviso-mudanca-observacao"
          rotulo="Observação no e-mail (opcional)"
          linhas={3}
          maxLength={500}
          value={observacao}
          onChange={(evento) => setObservacao(evento.target.value)}
        />

        <p className={styles.apoio}>Se fechar sem enviar, este aviso automático não fica pendente.</p>

        <div className={styles.acoes}>
          <Botao type="button" variante="secundario" onClick={onFechar}>
            Não avisar
          </Botao>
          <Botao type="button" carregando={enviando} onClick={enviar}>
            Avisar {plural(total, "pessoa", "pessoas")}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

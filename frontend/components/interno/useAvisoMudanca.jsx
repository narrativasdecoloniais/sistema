"use client";

import { useState } from "react";
import ModalAvisoMudanca from "./ModalAvisoMudanca";
import { apiClient } from "@/lib/apiClient";
import { useToast } from "./ToastProvider";

function mudouHorarioOuLocal(anterior, nova) {
  return (
    new Date(anterior.inicioAtividade).getTime() !== new Date(nova.inicioAtividade).getTime() ||
    new Date(anterior.fimAtividade).getTime() !== new Date(nova.fimAtividade).getTime() ||
    (anterior.local || "").trim() !== (nova.local || "").trim()
  );
}

// Depois de salvar uma atividade: se horário ou local mudaram e há inscritos,
// pergunta à organização se quer avisá-los. Nunca envia sozinho.
export default function useAvisoMudanca(edicaoId) {
  const { notificar } = useToast();
  const [mudanca, setMudanca] = useState(null);

  async function verificar(anterior, nova) {
    if (!anterior || !mudouHorarioOuLocal(anterior, nova)) return;
    try {
      const { resumo } = await apiClient.get(`/edicoes/${edicaoId}/atividades/${nova.id}/aviso-mudanca`);
      if (resumo.confirmadas + resumo.emEspera > 0) setMudanca({ anterior, nova, resumo });
    } catch {
      notificar("A atividade foi salva, mas não foi possível verificar os inscritos para avisar.", "erro");
    }
  }

  const modal = mudanca && (
    <ModalAvisoMudanca edicaoId={edicaoId} {...mudanca} onFechar={() => setMudanca(null)} />
  );

  return { verificar, modal, aberto: Boolean(mudanca) };
}

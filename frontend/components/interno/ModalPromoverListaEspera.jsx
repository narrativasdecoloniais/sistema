"use client";

import { useState } from "react";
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

// Aparece depois que a organização aumenta as vagas (ou tira o limite) de uma
// atividade com lista de espera: a promoção nunca é automática, sempre passa
// por aqui.
export default function ModalPromoverListaEspera({
  edicaoId,
  atividade,
  listaEspera,
  onCancelar,
  onConcluir,
}) {
  const { notificar } = useToast();
  const [avisarPorEmail, setAvisarPorEmail] = useState(true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const { cabem, emEspera, vagasLivres, semLimiteVagas } = listaEspera;

  async function confirmar() {
    setErro("");
    setEnviando(true);
    try {
      const { resultado } = await apiClient.post(
        `/edicoes/${edicaoId}/atividades/${atividade.id}/lista-espera/promover`,
        { avisarPorEmail }
      );
      notificar(
        resultado.total > 0
          ? `${plural(resultado.total, "pessoa saiu", "pessoas saíram")} da lista de espera.`
          : "Nenhuma inscrição foi alterada."
      );
      onConcluir(resultado);
    } catch (e) {
      setErro(e.message);
      notificar(e.message, "erro");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Chamar a lista de espera" onFechar={onCancelar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          <strong>{atividade.nome}</strong> tem {plural(emEspera, "pessoa", "pessoas")} na lista de espera
          e {semLimiteVagas ? "passou a não ter limite de vagas" : `agora tem ${plural(vagasLivres, "vaga livre", "vagas livres")}`}.
        </p>

        <ul className={styles.avisos}>
          <li>
            <strong>{plural(cabem, "pessoa será confirmada", "pessoas serão confirmadas")}</strong>, na ordem
            de inscrição.
          </li>
          {emEspera > cabem && (
            <li>{plural(emEspera - cabem, "pessoa continua", "pessoas continuam")} na lista de espera.</li>
          )}
          <li>Sem chamar agora, as vagas ficam abertas para quem se inscrever depois.</li>
        </ul>

        <CampoCheckbox
          id="promover-avisar"
          rotulo="Avisar por e-mail quem for confirmado"
          checked={avisarPorEmail}
          onChange={setAvisarPorEmail}
        />

        <div className={styles.acoes}>
          <Botao type="button" variante="secundario" onClick={onCancelar}>
            Agora não
          </Botao>
          <Botao type="button" carregando={enviando} onClick={confirmar}>
            Chamar {plural(cabem, "pessoa", "pessoas")}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

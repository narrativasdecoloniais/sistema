"use client";

import { useEffect, useState } from "react";
import Modal from "./Modal";
import CampoSelecao from "./CampoSelecao";
import CampoCheckbox from "./CampoCheckbox";
import Botao from "@/components/forms/Botao";
import Alerta from "@/components/forms/Alerta";
import { apiClient } from "@/lib/apiClient";
import { useToast } from "./ToastProvider";
import styles from "./ModalTransferirInscritos.module.scss";

function plural(n, singular, pluralTexto) {
  return `${n} ${n === 1 ? singular : pluralTexto}`;
}

// Leva os inscritos de uma atividade para outra (ex.: sessões unificadas).
// Com `excluirOrigem`, a atividade de origem é excluída na mesma operação —
// é o caminho da exclusão de atividade que tem inscritos.
export default function ModalTransferirInscritos({
  edicaoId,
  atividade,
  atividades,
  excluirOrigem = false,
  onCancelar,
  onConcluir,
}) {
  const { notificar } = useToast();
  const [destinoId, setDestinoId] = useState("");
  const [previa, setPrevia] = useState(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [limite, setLimite] = useState(""); // "ignorar" | "espera"
  const [avisarPorEmail, setAvisarPorEmail] = useState(true);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const opcoes = atividades.filter((item) => item.id !== atividade.id && item.exigeInscricao);

  useEffect(() => {
    setPrevia(null);
    setLimite("");
    setErro("");
    if (!destinoId) return undefined;

    let cancelado = false;
    setCarregandoPrevia(true);
    apiClient
      .post(`/edicoes/${edicaoId}/atividades/${atividade.id}/transferir-inscritos/previa`, { destinoId })
      .then((resposta) => {
        if (!cancelado) setPrevia(resposta.previa);
      })
      .catch((e) => {
        if (!cancelado) setErro(e.message);
      })
      .finally(() => {
        if (!cancelado) setCarregandoPrevia(false);
      });
    return () => {
      cancelado = true;
    };
  }, [destinoId, edicaoId, atividade.id]);

  const precisaDecidirLimite = Boolean(previa && previa.excedente > 0);
  const podeConfirmar = Boolean(previa) && (!precisaDecidirLimite || limite) && !carregandoPrevia;

  async function confirmar() {
    setErro("");
    setEnviando(true);
    try {
      const { resultado } = await apiClient.post(
        `/edicoes/${edicaoId}/atividades/${atividade.id}/transferir-inscritos`,
        {
          destinoId,
          ...(precisaDecidirLimite ? { ignorarLimite: limite === "ignorar" } : {}),
          avisarPorEmail: previa.total > previa.jaNoDestino ? avisarPorEmail : false,
          excluirOrigem,
        }
      );
      const partes = [`${plural(resultado.transferidas, "inscrição transferida", "inscrições transferidas")}`];
      if (resultado.listaEspera > 0) partes.push(`${resultado.listaEspera} na lista de espera`);
      if (resultado.origemExcluida) partes.push("atividade excluída");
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
    <Modal titulo={excluirOrigem ? "Excluir atividade com inscritos" : "Transferir inscritos"} onFechar={onCancelar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          {excluirOrigem ? (
            <>
              <strong>{atividade.nome}</strong> tem inscritos. Escolha a atividade que vai recebê-los; depois
              a atividade é excluída.
            </>
          ) : (
            <>
              Leva todos os inscritos de <strong>{atividade.nome}</strong> (confirmados e lista de espera)
              para outra atividade.
            </>
          )}
        </p>

        <CampoSelecao
          id="transferir-destino"
          rotulo="Atividade de destino"
          value={destinoId}
          onChange={(evento) => setDestinoId(evento.target.value)}
        >
          <option value="">Selecione…</option>
          {opcoes.map((item) => (
            <option key={item.id} value={item.id}>
              {item.nome}
            </option>
          ))}
        </CampoSelecao>

        {carregandoPrevia && <p className={styles.texto}>Calculando…</p>}

        {previa && (
          <div className={styles.previa}>
            <p className={styles.texto}>
              {previa.total === 0 ? (
                "Esta atividade não tem inscritos."
              ) : (
                <>
                  <strong>{plural(previa.total - previa.jaNoDestino, "inscrição será movida", "inscrições serão movidas")}</strong>{" "}
                  ({previa.confirmadasAMover} confirmadas, {previa.listaEsperaAMover} em lista de espera). Quem
                  estava na lista de espera continua nela.
                </>
              )}
            </p>
            <ul className={styles.avisos}>
              {previa.jaNoDestino > 0 && (
                <li>
                  {plural(previa.jaNoDestino, "pessoa já está", "pessoas já estão")} inscrita(s) no destino —
                  só sai da origem.
                </li>
              )}
              {previa.comConflito > 0 && (
                <li>
                  {plural(previa.comConflito, "pessoa tem", "pessoas têm")} outra atividade no mesmo horário do
                  destino. Elas serão transferidas mesmo assim.
                </li>
              )}
              {previa.comPresenca > 0 && (
                <li>
                  {plural(previa.comPresenca, "presença registrada acompanha", "presenças registradas acompanham")}{" "}
                  a inscrição.
                </li>
              )}
              {!previa.destinoSemLimite && (
                <li>
                  O destino tem {previa.vagasDestino} vagas, {previa.vagasLivres} livres agora.
                </li>
              )}
            </ul>

            {precisaDecidirLimite && (
              <fieldset className={styles.decisao}>
                <legend className={styles.legenda}>
                  {plural(previa.confirmadasAMover, "confirmado", "confirmados")} passam as{" "}
                  {previa.vagasLivres} vagas livres do destino (excedente de {previa.excedente}). O que fazer?
                </legend>
                <label className={styles.opcao}>
                  <input
                    type="radio"
                    name="limite"
                    checked={limite === "ignorar"}
                    onChange={() => setLimite("ignorar")}
                  />
                  <span>Ignorar o limite — todos ficam confirmados</span>
                </label>
                <label className={styles.opcao}>
                  <input
                    type="radio"
                    name="limite"
                    checked={limite === "espera"}
                    onChange={() => setLimite("espera")}
                  />
                  <span>Respeitar o limite — o excedente (os últimos da fila) vai para a lista de espera</span>
                </label>
              </fieldset>
            )}

            {previa.total - previa.jaNoDestino > 0 && (
              <CampoCheckbox
                id="transferir-avisar"
                rotulo="Avisar as pessoas transferidas por e-mail"
                checked={avisarPorEmail}
                onChange={setAvisarPorEmail}
              />
            )}
          </div>
        )}

        <div className={styles.acoes}>
          <Botao type="button" variante="secundario" onClick={onCancelar}>
            Cancelar
          </Botao>
          <Botao
            type="button"
            variante={excluirOrigem ? "perigo" : "primario"}
            carregando={enviando}
            disabled={!podeConfirmar}
            onClick={confirmar}
          >
            {excluirOrigem ? "Transferir e excluir" : "Transferir"}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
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
// Com `inscricaoIds`, a transferência é parcial: só as inscrições escolhidas
// saem da origem (dividir uma turma cheia em duas no mesmo horário).
export default function ModalTransferirInscritos({
  edicaoId,
  atividade,
  atividades,
  excluirOrigem = false,
  inscricaoIds = null,
  onCancelar,
  onConcluir,
}) {
  const { notificar } = useToast();
  const [destinoId, setDestinoId] = useState("");
  const [previa, setPrevia] = useState(null);
  const [carregandoPrevia, setCarregandoPrevia] = useState(false);
  const [limite, setLimite] = useState(""); // "ignorar" | "espera"
  const [avisarPorEmail, setAvisarPorEmail] = useState(true);
  const [promoverListaEspera, setPromoverListaEspera] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const opcoes = atividades.filter((item) => item.id !== atividade.id && item.exigeInscricao);

  // Os ids vêm da seleção da tabela e mudam de identidade a cada render do
  // painel; a chave de texto mantém a prévia estável.
  const chaveIds = Array.isArray(inscricaoIds) && inscricaoIds.length > 0 ? inscricaoIds.join(",") : "";
  const idsSelecionados = useMemo(() => (chaveIds ? chaveIds.split(",") : null), [chaveIds]);
  const parcial = Boolean(idsSelecionados);

  useEffect(() => {
    setPrevia(null);
    setLimite("");
    setErro("");
    if (!destinoId) return undefined;

    let cancelado = false;
    setCarregandoPrevia(true);
    apiClient
      .post(`/edicoes/${edicaoId}/atividades/${atividade.id}/transferir-inscritos/previa`, {
        destinoId,
        ...(idsSelecionados ? { inscricaoIds: idsSelecionados } : {}),
      })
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
  }, [destinoId, edicaoId, atividade.id, idsSelecionados]);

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
          ...(idsSelecionados ? { inscricaoIds: idsSelecionados } : {}),
          ...(precisaDecidirLimite ? { ignorarLimite: limite === "ignorar" } : {}),
          avisarPorEmail: previa.total > previa.jaNoDestino ? avisarPorEmail : false,
          ...(parcial ? { promoverListaEspera: promoverListaEspera && previa.promoveriaNaOrigem > 0 } : {}),
          excluirOrigem,
        }
      );
      const partes = [`${plural(resultado.transferidas, "inscrição transferida", "inscrições transferidas")}`];
      if (resultado.listaEspera > 0) partes.push(`${resultado.listaEspera} na lista de espera`);
      if (resultado.jaEsperavamChamados > 0) {
        partes.push(
          `${plural(resultado.jaEsperavamChamados, "pessoa chamada", "pessoas chamadas")} da lista de espera de ${previa.destino.nome}`
        );
      }
      if (resultado.promovidas?.length > 0) {
        partes.push(
          `${plural(resultado.promovidas.length, "pessoa saiu", "pessoas saíram")} da lista de espera de ${atividade.nome}`
        );
      }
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

  const titulo = excluirOrigem
    ? "Excluir atividade com inscritos"
    : parcial
      ? "Transferir inscrições selecionadas"
      : "Transferir inscritos";

  return (
    <Modal titulo={titulo} onFechar={onCancelar}>
      <div className={styles.corpo}>
        <Alerta>{erro}</Alerta>

        <p className={styles.texto}>
          {excluirOrigem ? (
            <>
              <strong>{atividade.nome}</strong> tem inscritos. Escolha a atividade que vai recebê-los; depois
              a atividade é excluída.
            </>
          ) : parcial ? (
            <>
              Leva {plural(idsSelecionados.length, "inscrição selecionada", "inscrições selecionadas")} de{" "}
              <strong>{atividade.nome}</strong> para outra atividade. Quem não foi selecionado continua onde
              está.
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
                  ({previa.confirmadasAMover} confirmadas e {previa.listaEsperaAMover} em lista de espera hoje).
                  No destino, as vagas são distribuídas por ordem de inscrição: primeiro quem já estava
                  confirmado, depois a lista de espera.
                </>
              )}
            </p>
            <ul className={styles.avisos}>
              {previa.esperaViraConfirmada > 0 && (
                <li>
                  {plural(previa.esperaViraConfirmada, "pessoa que está", "pessoas que estão")} em lista de
                  espera {previa.esperaViraConfirmada === 1 ? "será confirmada" : "serão confirmadas"} no
                  destino, porque há vaga.
                </li>
              )}
              {previa.listaEsperaAMover - previa.esperaViraConfirmada > 0 && (
                <li>
                  {plural(previa.listaEsperaAMover - previa.esperaViraConfirmada, "pessoa continua", "pessoas continuam")}{" "}
                  em lista de espera no destino.
                </li>
              )}
              {previa.jaEsperavamChamados > 0 && (
                <li>
                  {plural(previa.jaEsperavamChamados, "pessoa que já esperava", "pessoas que já esperavam")} em{" "}
                  {previa.destino.nome} {previa.jaEsperavamChamados === 1 ? "também será chamada" : "também serão chamadas"},
                  por ordem de inscrição.
                </li>
              )}
              {parcial && (
                <li>
                  Continuam em {atividade.nome}: {plural(previa.restamNaOrigem, "inscrição", "inscrições")} (
                  {previa.confirmadasNaOrigem} confirmadas, {previa.esperaNaOrigem} em lista de espera).
                </li>
              )}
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

            {parcial && previa.promoveriaNaOrigem > 0 && (
              <div className={styles.promocao}>
                <CampoCheckbox
                  id="transferir-promover"
                  rotulo={`Chamar a lista de espera de ${atividade.nome} para as vagas liberadas (até ${plural(previa.promoveriaNaOrigem, "pessoa", "pessoas")})`}
                  checked={promoverListaEspera}
                  onChange={setPromoverListaEspera}
                />
                <p className={styles.apoio}>
                  Sem marcar, as vagas ficam abertas e ninguém muda de status. Quem for chamado passa a
                  confirmado e recebe o aviso de saída da lista de espera, junto com a opção de e-mail
                  abaixo.
                </p>
              </div>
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
            {excluirOrigem ? "Transferir e excluir" : parcial ? "Transferir selecionadas" : "Transferir"}
          </Botao>
        </div>
      </div>
    </Modal>
  );
}

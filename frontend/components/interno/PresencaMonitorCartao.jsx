"use client";

import { useCallback, useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import Botao from "@/components/forms/Botao";
import { useToast } from "./ToastProvider";
import {
  buscarMinhaPresencaMonitoria,
  registrarEntradaMonitoria,
  formatarDiaPresenca,
  horaBrasiliaDe,
} from "@/lib/monitoria";
import styles from "./MonitoriaParticipantePainel.module.scss";

// Lê a posição do aparelho; a distância até o local é calculada no servidor.
function lerPosicao() {
  return new Promise((resolver, rejeitar) => {
    if (!navigator.geolocation) {
      rejeitar(new Error("Este navegador não permite ler a localização."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolver({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, precisaoM: pos.coords.accuracy }),
      (erro) =>
        rejeitar(
          new Error(
            erro.code === 1
              ? "Permita o acesso à localização no navegador para registrar a entrada."
              : "Não foi possível ler a sua localização. Vá para um local aberto e tente de novo."
          )
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });
}

// Registro de entrada do monitor selecionado: até 2 por dia, só dentro do
// raio definido pela coordenação.
export default function PresencaMonitorCartao({ edicaoId }) {
  const { notificar } = useToast();
  const [estado, setEstado] = useState(null);
  const [registrando, setRegistrando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setEstado(await buscarMinhaPresencaMonitoria(edicaoId));
    } catch {
      setEstado(null);
    }
  }, [edicaoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function registrar() {
    setRegistrando(true);
    try {
      const posicao = await lerPosicao();
      const resposta = await registrarEntradaMonitoria(edicaoId, posicao);
      notificar(resposta.mensagem);
      setEstado(resposta.estado);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setRegistrando(false);
    }
  }

  // Vindo do card do Início: o cartão já está no topo; o botão ganha foco.
  useEffect(() => {
    const veioDoInicio = new URLSearchParams(window.location.search).get("foco") === "presenca";
    if (veioDoInicio && estado?.aberta) document.getElementById("botao-registrar-entrada")?.focus();
  }, [estado]);

  if (!estado?.configurada) return null;

  const diasAnteriores = estado.dias.filter((d) => d.dia !== estado.hoje);

  return (
    <section className={styles.cartao} aria-labelledby="presenca-monitoria">
      <div className={styles.cartaoCabecalho}>
        <h2 id="presenca-monitoria" className={styles.subtitulo}>
          Presença
        </h2>
        {estado.aberta && (
          <span className={styles.tag}>
            {estado.registrosHoje.length} de {estado.maximoPorDia} entradas hoje
          </span>
        )}
      </div>
      <p className={styles.apoio}>
        Registre sua entrada quando chegar ao local do evento (até {estado.maximoPorDia} por dia). O registro só vale
        a até {estado.raioM} m do local, e a coordenação confere cada dia depois.
      </p>
      {estado.registrosHoje.length > 0 && (
        <ul className={styles.apoio}>
          {estado.registrosHoje.map((e, i) => (
            <li key={e.id}>
              {i + 1}ª entrada às {horaBrasiliaDe(e.registradoEm)}
            </li>
          ))}
        </ul>
      )}
      {!estado.aberta && estado.mensagem && <p className={styles.apoio}>{estado.mensagem}</p>}
      {estado.aberta && (
        <div className={styles.acoes}>
          <Botao id="botao-registrar-entrada" type="button" carregando={registrando} disabled={estado.restantes === 0} onClick={registrar}>
            <MapPin size={18} strokeWidth={1.5} aria-hidden="true" />
            {estado.restantes === 0 ? "Entradas de hoje registradas" : "Registrar entrada"}
          </Botao>
        </div>
      )}
      {diasAnteriores.length > 0 && (
        <p className={styles.apoio}>
          Dias anteriores:{" "}
          {diasAnteriores
            .map((d) => `${formatarDiaPresenca(d.dia)} (${d.entradas.map((e) => horaBrasiliaDe(e.registradoEm)).join(" e ")})`)
            .join("; ")}
          .
        </p>
      )}
    </section>
  );
}

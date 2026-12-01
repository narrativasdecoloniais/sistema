"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./ModalConfirmacaoPublico.module.scss";

const SELETOR_FOCAVEIS = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Confirmação de ação na pele pública — o ModalConfirmacao de
// components/interno usa ícones do Lucide e os tokens internos, proibidos
// aqui (DESIGN.md). Mesma mecânica acessível de ModalResumoTrabalho.jsx:
// portal, focus trap, ESC e clique no fundo fecham, scroll travado, foco
// devolvido.
export default function ModalConfirmacaoPublico({
  titulo,
  mensagem,
  rotuloConfirmar = "Confirmar",
  rotuloCancelar = "Voltar",
  carregando = false,
  aoConfirmar,
  aoFechar,
}) {
  const painelRef = useRef(null);
  const idTitulo = useId();

  useEffect(() => {
    const elementoAnterior = document.activeElement;
    document.body.style.overflow = "hidden";
    painelRef.current?.querySelector(SELETOR_FOCAVEIS)?.focus();

    function aoPressionarTecla(evento) {
      if (evento.key === "Escape") {
        aoFechar();
        return;
      }
      if (evento.key === "Tab" && painelRef.current) {
        const focaveis = painelRef.current.querySelectorAll(SELETOR_FOCAVEIS);
        if (focaveis.length === 0) return;
        const primeiro = focaveis[0];
        const ultimo = focaveis[focaveis.length - 1];
        if (evento.shiftKey && document.activeElement === primeiro) {
          evento.preventDefault();
          ultimo.focus();
        } else if (!evento.shiftKey && document.activeElement === ultimo) {
          evento.preventDefault();
          primeiro.focus();
        }
      }
    }

    document.addEventListener("keydown", aoPressionarTecla);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", aoPressionarTecla);
      elementoAnterior?.focus?.();
    };
  }, [aoFechar]);

  return createPortal(
    <div
      className={styles.fundo}
      onClick={(evento) => {
        if (evento.target === evento.currentTarget) aoFechar();
      }}
    >
      <div className={styles.painel} role="dialog" aria-modal="true" aria-labelledby={idTitulo} ref={painelRef}>
        <h2 id={idTitulo} className={styles.titulo}>
          {titulo}
        </h2>
        {mensagem && <p className={styles.mensagem}>{mensagem}</p>}
        <div className={styles.acoes}>
          <button type="button" className={styles.secundario} onClick={aoFechar} disabled={carregando}>
            {rotuloCancelar}
          </button>
          <button type="button" className={styles.primario} onClick={aoConfirmar} disabled={carregando}>
            {carregando ? "Aguarde…" : rotuloConfirmar}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

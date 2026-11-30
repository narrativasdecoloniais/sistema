"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { filtrarPorPermissao, montarGrupos } from "./menuEdicao";
import styles from "./NavegacaoEdicao.module.scss";

export default function NavegacaoEdicao({ idEdicaoAtual, usuario }) {
  const pathname = usePathname();
  const base = `/admin/edicoes/${idEdicaoAtual}`;
  const grupos = filtrarPorPermissao(montarGrupos(base), usuario);
  // Set (não um boolean único) porque agora há mais de um item com
  // subitens (Submissões, Página do evento) — cada um abre/fecha
  // independente. Aberto por padrão quando a rota atual já está dentro dele.
  const [abertos, setAbertos] = useState(() => {
    const iniciais = new Set();
    for (const grupo of grupos) {
      for (const item of grupo.itens) {
        if (item.subitens?.some((sub) => pathname.startsWith(sub.href))) {
          iniciais.add(item.rotulo);
        }
      }
    }
    return iniciais;
  });

  function alternarAberto(rotulo) {
    setAbertos((atual) => {
      const novo = new Set(atual);
      if (novo.has(rotulo)) novo.delete(rotulo);
      else novo.add(rotulo);
      return novo;
    });
  }

  return (
    <>
      {grupos.map((grupo) => (
        <div key={grupo.titulo} className={styles.grupo}>
          <div className={styles.rotuloGrupo}>{grupo.titulo}</div>
          {grupo.itens.map((item) =>
            item.subitens ? (
              <div key={item.rotulo}>
                <button
                  type="button"
                  className={styles.item}
                  aria-expanded={abertos.has(item.rotulo)}
                  onClick={() => alternarAberto(item.rotulo)}
                >
                  <item.Icone size={18} strokeWidth={1.5} aria-hidden="true" />
                  <span className={styles.rotulo}>{item.rotulo}</span>
                  <ChevronDown
                    size={16}
                    strokeWidth={1.5}
                    aria-hidden="true"
                    className={`${styles.seta} ${abertos.has(item.rotulo) ? styles.setaAberta : ""}`}
                  />
                </button>
                {abertos.has(item.rotulo) && (
                  <div className={styles.subitens}>
                    {item.subitens.map((sub) => (
                      <Link
                        key={sub.href}
                        href={sub.href}
                        className={`${styles.item} ${styles.subitem} ${
                          pathname === sub.href ? styles.ativo : ""
                        }`}
                      >
                        <sub.Icone size={16} strokeWidth={1.5} aria-hidden="true" />
                        <span className={styles.rotulo}>{sub.rotulo}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                className={`${styles.item} ${pathname === item.href ? styles.ativo : ""}`}
              >
                <item.Icone size={18} strokeWidth={1.5} aria-hidden="true" />
                <span className={styles.rotulo}>{item.rotulo}</span>
              </Link>
            )
          )}
        </div>
      ))}
    </>
  );
}

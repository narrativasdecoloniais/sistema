"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import CampoSelecao from "./CampoSelecao";
import styles from "./SimulacaoPrevia.module.scss";

// Grupos de simulação (backend: simulacoesDaEdicao em certificados.service.js)
// cujos marcadores aparecem no texto do modelo.
export function gruposVisiveis(grupos, texto) {
  const usados = new Set([...String(texto || "").matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]));
  return (grupos || []).filter((grupo) => grupo.marcadores.some((chave) => usados.has(chave)));
}

// Valores de exemplo trocados pelos escolhidos na simulação.
export function valoresSimulados(grupos, escolhas) {
  return Object.assign(
    {},
    ...grupos.map((grupo) => grupo.opcoes[escolhas[grupo.chave]]?.valores).filter(Boolean)
  );
}

function indiceMaisLongo(grupo) {
  let melhor = 0;
  grupo.opcoes.forEach((opcao, indice) => {
    const tamanho = Object.values(opcao.valores).join(" ").length;
    const atual = Object.values(grupo.opcoes[melhor].valores).join(" ").length;
    if (tamanho > atual) melhor = indice;
  });
  return melhor;
}

// "Simular com dados reais": o gestor troca, só na prévia, os marcadores de
// lista fechada (atividade, modalidade, área, função) por um valor real da
// edição, pra ver como o texto fica — inclusive com o valor mais longo.
export default function SimulacaoPrevia({ tipo, grupos, escolhas, aoEscolher }) {
  if (grupos.length === 0) return null;

  function passo(grupo, direcao) {
    const atual = escolhas[grupo.chave];
    const total = grupo.opcoes.length;
    const proximo = atual == null ? (direcao > 0 ? 0 : total - 1) : (atual + direcao + total) % total;
    aoEscolher(grupo.chave, proximo);
  }

  return (
    <section className={styles.simulacao} aria-labelledby={`simulacao-${tipo}`}>
      <div>
        <h3 id={`simulacao-${tipo}`} className={styles.titulo}>
          Simular com dados da edição
        </h3>
        <p className={styles.descricao}>
          Troque os campos dinâmicos da prévia por um valor real para conferir o texto. Não altera o modelo.
        </p>
      </div>
      {grupos.map((grupo) => {
        const indice = escolhas[grupo.chave];
        return (
          <div key={grupo.chave} className={styles.grupo}>
            <div className={styles.linha}>
              <CampoSelecao
                id={`simulacao-${tipo}-${grupo.chave}`}
                rotulo={`${grupo.rotulo} (${grupo.opcoes.length})`}
                value={indice == null ? "" : String(indice)}
                onChange={(evento) =>
                  aoEscolher(grupo.chave, evento.target.value === "" ? null : Number(evento.target.value))
                }
              >
                <option value="">Valor de exemplo</option>
                {grupo.opcoes.map((opcao, i) => (
                  <option key={i} value={i}>
                    {opcao.rotulo}
                  </option>
                ))}
              </CampoSelecao>
              <div className={styles.setas}>
                <button
                  type="button"
                  className={styles.botaoIcone}
                  onClick={() => passo(grupo, -1)}
                  aria-label={`${grupo.rotulo}: anterior`}
                  title="Anterior"
                >
                  <ChevronLeft size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={styles.botaoIcone}
                  onClick={() => passo(grupo, 1)}
                  aria-label={`${grupo.rotulo}: próximo`}
                  title="Próximo"
                >
                  <ChevronRight size={18} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className={styles.atalhos}>
              {indice != null && <span>{`${indice + 1} de ${grupo.opcoes.length}`}</span>}
              {grupo.opcoes.length > 1 && (
                <button type="button" className={styles.link} onClick={() => aoEscolher(grupo.chave, indiceMaisLongo(grupo))}>
                  Testar o mais longo
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}

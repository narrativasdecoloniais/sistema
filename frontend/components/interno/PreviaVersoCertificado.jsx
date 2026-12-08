"use client";

import CampoSelecao from "./CampoSelecao";
import styles from "./PreviaVersoCertificado.module.scss";

// Prévia aproximada do verso do certificado de participação (cartões com as
// atividades). Mesma geometria do PDF (desenharVerso em
// backend/src/services/pdfCertificado.service.js), em cqw; a quebra em
// páginas lá depende da medida real do texto, então aqui a grade mostra no
// máximo 3 linhas e avisa o que passaria para a página seguinte.

const PT_POR_MM = 72 / 25.4;

const FAMILIAS = {
  ARCHIVO: "var(--font-archivo), Archivo, sans-serif",
  TIMES: '"Times New Roman", Times, serif',
  HELVETICA: "Helvetica, Arial, sans-serif",
};

const LINHAS_POR_PAGINA = 3;

function colunasPara(n) {
  if (n <= 1) return 1;
  if (n <= 4) return 2;
  if (n <= 9) return 3;
  return 4;
}

function meta(atividade) {
  const data = String(atividade.dataAtividade || "").replace(/^em\s+/, "");
  return [data, atividade.cargaHoraria ? `${atividade.cargaHoraria} h` : ""].filter(Boolean).join(" · ");
}

export default function PreviaVersoCertificado({
  modelo,
  valores,
  atividades,
  pagina,
  quantidade,
  opcoesQuantidade = [],
  aoMudarQuantidade,
  idQuantidade = "quantidade-verso",
  tituloPadrao = "Atividades realizadas",
}) {
  const cqwDeMm = (mm) => `${(mm / pagina.largura) * 100}cqw`;
  const cqwDePt = (pt) => `${(pt / (pagina.largura * PT_POR_MM)) * 100}cqw`;
  const colunas = colunasPara(atividades.length);
  const naPagina = atividades.slice(0, colunas * LINHAS_POR_PAGINA);
  const restantes = atividades.length - naPagina.length;
  const total = atividades.reduce((soma, a) => soma + (Number(a.cargaHoraria) || 0), 0);
  const corDestaque = modelo.corDestaqueVerso || modelo.corTexto;
  const larguraArea = pagina.largura - modelo.margemVersoHorizontal * 2;
  const larguraCartao = Math.min((larguraArea - 4 * (colunas - 1)) / colunas, 110);

  return (
    <section className={styles.previa} aria-labelledby={`${idQuantidade}-titulo`}>
      <div className={styles.cabecalhoPrevia}>
        <h3 id={`${idQuantidade}-titulo`} className={styles.tituloPrevia}>
          Verso
        </h3>
        {aoMudarQuantidade && (
          <div className={styles.quantidade}>
            <CampoSelecao
              id={idQuantidade}
              rotulo="Atividades na prévia"
              value={String(quantidade)}
              onChange={(evento) => aoMudarQuantidade(Number(evento.target.value))}
            >
              {opcoesQuantidade.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </CampoSelecao>
          </div>
        )}
      </div>
      <div className={styles.moldura}>
        <div
          className={styles.pagina}
          style={{
            aspectRatio: `${pagina.largura} / ${pagina.altura}`,
            fontFamily: FAMILIAS[modelo.fonte],
            color: modelo.corTexto,
            "--cor-destaque": corDestaque,
          }}
          aria-label="Prévia do verso"
          role="img"
        >
          {modelo.imagemFundoVerso && <img src={modelo.imagemFundoVerso} alt="" className={styles.fundo} />}
          <div
            className={styles.area}
            style={{
              top: cqwDeMm(modelo.margemVersoVertical),
              bottom: cqwDeMm(modelo.margemVersoVertical),
              left: cqwDeMm(modelo.margemVersoHorizontal),
              right: cqwDeMm(modelo.margemVersoHorizontal),
            }}
          >
            <div className={styles.cabecalho}>
              <p className={styles.titulo} style={{ fontSize: cqwDePt(20) }}>
                {modelo.tituloVerso?.trim() || tituloPadrao}
              </p>
              <p className={styles.subtitulo} style={{ fontSize: cqwDePt(9.5), marginTop: cqwDeMm(2) }}>
                {[valores.nome, valores.edicao].filter(Boolean).join(" — ")}
              </p>
              <span
                className={styles.filete}
                style={{
                  width: cqwDeMm(18),
                  height: cqwDePt(0.8),
                  marginTop: cqwDeMm(3),
                }}
              />
            </div>

            <div
              className={styles.grade}
              style={{
                gridTemplateColumns: `repeat(${colunas}, ${cqwDeMm(larguraCartao)})`,
                gap: cqwDeMm(4),
                marginBlock: `${cqwDeMm(7)} ${cqwDeMm(5)}`,
              }}
            >
              {naPagina.map((atividade, i) => (
                <div
                  key={i}
                  className={styles.cartao}
                  style={{
                    padding: cqwDeMm(4.5),
                    borderRadius: cqwDeMm(2.5),
                    gap: cqwDeMm(1.5),
                  }}
                >
                  {atividade.tipoAtividade && (
                    <span className={styles.tipo} style={{ fontSize: cqwDePt(7) }}>
                      {atividade.tipoAtividade}
                    </span>
                  )}
                  <span className={styles.nome} style={{ fontSize: cqwDePt(10.5) }}>
                    {atividade.atividade}
                  </span>
                  {meta(atividade) && (
                    <span className={styles.meta} style={{ fontSize: cqwDePt(8), marginTop: cqwDeMm(0.5) }}>
                      {meta(atividade)}
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className={styles.rodape} style={{ fontSize: cqwDePt(7.5) }}>
              <span>
                {atividades.length} {atividades.length === 1 ? "atividade" : "atividades"}
                {total ? ` · ${total} horas` : ""}
              </span>
              <span>Código de validação {valores.codigo}</span>
            </div>
          </div>
        </div>
        {restantes > 0 && (
          <p className={styles.aviso}>
            + {restantes} {restantes === 1 ? "atividade segue" : "atividades seguem"} em outra página do verso (veja no
            PDF).
          </p>
        )}
      </div>
    </section>
  );
}

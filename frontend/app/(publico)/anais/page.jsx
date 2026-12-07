import Link from "next/link";
import Divisor from "@/components/graficos/Divisor";
import ConteudoRichText from "@/components/ConteudoRichText";
import { buscarPeriodicoAnais } from "@/lib/anaisServidor";
import { formatarTamanhoArquivo, linhaIdentificadores, URL_SITE } from "@/lib/anais";
import { paraNumeroRomano } from "@/lib/romanos";
import styles from "./anais.module.scss";

// Página do periódico "Anais do Narrativas": o recurso contínuo registrado no
// ISSN. Uma URL só, sem número de edição, com a apresentação do título e o
// link para cada edição — as do sistema e os volumes anteriores (só PDF).
// O PDF de cada edição só aparece na página da própria edição.

const TITULO_PADRAO = "Anais do Narrativas Interculturais, Decoloniais e Antirracistas em Educação";

export async function generateMetadata() {
  const { periodico } = await buscarPeriodicoAnais();
  const titulo = periodico?.titulo || TITULO_PADRAO;
  return {
    title: `${titulo} — Narrativas`,
    description: `${titulo}${periodico?.issn ? ` (ISSN ${periodico.issn})` : ""}: todas as edições, publicadas pelo GPDES/UnB.`,
    alternates: { canonical: "/anais" },
  };
}

function jsonLd(periodico, itens) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Periodical",
    name: periodico?.titulo || TITULO_PADRAO,
    alternativeHeadline: periodico?.subtitulo || undefined,
    issn: periodico?.issn || undefined,
    url: `${URL_SITE}/anais`,
    inLanguage: "pt-BR",
    publisher: periodico?.editora ? { "@type": "Organization", name: periodico.editora } : undefined,
    hasPart: itens.map((item) => ({
      "@type": "PublicationVolume",
      volumeNumber: String(item.numero),
      name: item.titulo,
      url: `${URL_SITE}/anais/${item.slug}`,
    })),
  }).replace(/</g, "\\u003c");
}

// Edições do sistema e volumes anteriores numa lista só, da mais recente.
function montarItens(edicoes, volumesAnteriores) {
  const doSistema = edicoes.map((edicao) => ({
    chave: `e-${edicao.slug}`,
    numero: edicao.numero,
    slug: edicao.slug,
    titulo: edicao.anais.titulo,
    subtitulo: edicao.anais.subtitulo,
    ano: edicao.dataInicio ? new Date(edicao.dataInicio).getUTCFullYear() : null,
    meta: [
      `${edicao.totalArtigos} ${edicao.totalArtigos === 1 ? "trabalho" : "trabalhos"}`,
      linhaIdentificadores(edicao.anais),
    ],
  }));
  const anteriores = volumesAnteriores.map((volume) => ({
    chave: `v-${volume.slug}`,
    numero: volume.numeroEdicao,
    slug: volume.slug,
    titulo: volume.titulo,
    subtitulo: volume.subtitulo,
    ano: volume.anoEvento,
    meta: [
      volume.anoPublicacao && `Publicado em ${volume.anoPublicacao}`,
      volume.isbn && `ISBN ${volume.isbn}`,
      `PDF${volume.pdfTamanho ? `, ${formatarTamanhoArquivo(volume.pdfTamanho)}` : ""}`,
    ],
  }));
  return [...doSistema, ...anteriores].sort((a, b) => b.numero - a.numero);
}

export default async function PaginaAnais() {
  const { periodico, edicoes, volumesAnteriores } = await buscarPeriodicoAnais();
  const itens = montarItens(edicoes, volumesAnteriores);
  const ficha = [
    periodico?.issn && { rotulo: "ISSN", valor: periodico.issn },
    periodico?.editora && { rotulo: "Editora", valor: periodico.editora },
    periodico?.localPublicacao && { rotulo: "Local", valor: periodico.localPublicacao },
    periodico?.periodicidade && { rotulo: "Periodicidade", valor: periodico.periodicidade },
  ].filter(Boolean);

  return (
    <article className={styles.pagina}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(periodico, itens) }} />

      <header className={styles.cabecalho}>
        <span className={styles.eyebrow}>Publicações</span>
        <h1 className={`${styles.titulo} stencil`}>Anais</h1>
        <p className={styles.tituloAnais}>{periodico?.titulo || TITULO_PADRAO}</p>
        {periodico?.subtitulo && <p className={styles.subtitulo}>{periodico.subtitulo}</p>}
        {ficha.length > 0 && (
          <dl className={styles.ficha}>
            {ficha.map((linha) => (
              <div key={linha.rotulo}>
                <dt>{linha.rotulo}</dt>
                <dd>{linha.valor}</dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      {periodico?.apresentacao && (
        <section className={styles.secaoTexto} aria-labelledby="anais-apresentacao">
          <h2 id="anais-apresentacao" className={styles.rotuloSecao}>
            Apresentação
          </h2>
          <ConteudoRichText
            html={periodico.apresentacao}
            tipo="edital"
            className={styles.textoRico}
            sanitizadoNoServidor
          />
        </section>
      )}

      <Divisor className={styles.divisor} />

      <section className={styles.secaoTexto} aria-labelledby="anais-edicoes">
        <h2 id="anais-edicoes" className={styles.rotuloSecao}>
          Edições
        </h2>
        {itens.length === 0 ? (
          <p className={styles.aviso}>Nenhuma edição dos Anais foi publicada ainda. Volte em breve.</p>
        ) : (
          <ul className={styles.listaEdicoes}>
            {itens.map((item) => (
              <li key={item.chave}>
                <Link href={`/anais/${item.slug}`} className={styles.cartaoEdicao}>
                  <span className={styles.cartaoEyebrow}>
                    {[`${paraNumeroRomano(item.numero)} edição`, item.ano].filter(Boolean).join(" · ")}
                  </span>
                  <span className={styles.cartaoTitulo}>{item.titulo}</span>
                  {item.subtitulo && <span className={styles.cartaoSubtitulo}>{item.subtitulo}</span>}
                  <span className={styles.cartaoMeta}>{item.meta.filter(Boolean).join(" · ")}</span>
                  <span className={styles.cartaoAcao}>Acessar esta edição →</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}

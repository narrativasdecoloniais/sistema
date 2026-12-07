import Link from "next/link";
import Divisor from "@/components/graficos/Divisor";
import ConteudoRichText from "@/components/ConteudoRichText";
import { formatarTamanhoArquivo, LICENCAS_ANAIS, URL_SITE, urlPdfAnais } from "@/lib/anais";
import { paraNumeroRomano } from "@/lib/romanos";
import styles from "@/app/(publico)/anais/anais.module.scss";

// Página de um volume dos Anais publicado antes do sistema (só existe em
// PDF): dados da publicação, apresentação e o download — o CBISSN pede uma
// página por edição, não o PDF solto. Usada por /anais/[edicao].

export function dadosEstruturadosVolume(volume) {
  return {
    "@context": "https://schema.org",
    "@type": "PublicationVolume",
    volumeNumber: String(volume.numeroEdicao),
    name: volume.titulo,
    alternativeHeadline: volume.subtitulo || undefined,
    url: `${URL_SITE}/anais/${volume.slug}`,
    isbn: volume.isbn || undefined,
    inLanguage: "pt-BR",
    datePublished: volume.anoPublicacao ? String(volume.anoPublicacao) : undefined,
    publisher: volume.editora ? { "@type": "Organization", name: volume.editora } : undefined,
    editor: volume.organizadores?.length ? volume.organizadores.map((nome) => ({ "@type": "Person", name: nome })) : undefined,
    license: LICENCAS_ANAIS[volume.licenca]?.url || undefined,
    isPartOf: { "@type": "Periodical", url: `${URL_SITE}/anais` },
  };
}

export default function VolumeAnteriorAnais({ volume }) {
  const licenca = LICENCAS_ANAIS[volume.licenca];
  const rotuloEdicao = `${paraNumeroRomano(volume.numeroEdicao)} edição`;
  const tamanho = formatarTamanhoArquivo(volume.pdfTamanho);

  return (
    <article className={styles.pagina}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(dadosEstruturadosVolume(volume)).replace(/</g, "\\u003c") }}
      />

      <nav aria-label="Trilha" className={styles.trilha}>
        <ol>
          <li>
            <Link href="/anais">Anais</Link>
          </li>
          <li aria-current="page">{rotuloEdicao}</li>
        </ol>
      </nav>

      <header className={styles.cabecalho}>
        <span className={styles.eyebrow}>{[rotuloEdicao, volume.anoEvento].filter(Boolean).join(" · ")}</span>
        <h1 className={`${styles.titulo} stencil`}>Anais</h1>
        <p className={styles.tituloAnais}>{volume.titulo}</p>
        {volume.subtitulo && <p className={styles.subtitulo}>{volume.subtitulo}</p>}
        <dl className={styles.ficha}>
          {volume.organizadores?.length > 0 && (
            <div>
              <dt>Organização</dt>
              <dd>{volume.organizadores.join(", ")}</dd>
            </div>
          )}
          {(volume.editora || volume.localPublicacao || volume.anoPublicacao) && (
            <div>
              <dt>Publicação</dt>
              <dd>{[volume.localPublicacao, volume.editora, volume.anoPublicacao].filter(Boolean).join(" · ")}</dd>
            </div>
          )}
          {volume.isbn && (
            <div>
              <dt>ISBN</dt>
              <dd>{volume.isbn}</dd>
            </div>
          )}
          {licenca && (
            <div>
              <dt>Licença</dt>
              <dd>
                {licenca.url ? (
                  <a href={licenca.url} target="_blank" rel="noopener noreferrer license">
                    {licenca.sigla}
                  </a>
                ) : (
                  licenca.sigla
                )}
              </dd>
            </div>
          )}
        </dl>
        <a href={urlPdfAnais(volume.slug)} className={styles.botaoPrimario}>
          Baixar os Anais (PDF{tamanho ? `, ${tamanho}` : ""})
        </a>
      </header>

      {volume.apresentacao && (
        <>
          <Divisor className={styles.divisor} />
          <section className={styles.secaoTexto} aria-labelledby="volume-apresentacao">
            <h2 id="volume-apresentacao" className={styles.rotuloSecao}>
              Apresentação
            </h2>
            <ConteudoRichText html={volume.apresentacao} tipo="edital" className={styles.textoRico} sanitizadoNoServidor />
          </section>
        </>
      )}
    </article>
  );
}

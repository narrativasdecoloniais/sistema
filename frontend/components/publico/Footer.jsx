import Link from "next/link";
import MarcaRodape from "@/components/graficos/MarcaRodape";
import { listarEdicoesAnteriores } from "@/lib/publico";
import { buscarPeriodicoAnais } from "@/lib/anaisServidor";
import { paraNumeroRomano } from "@/lib/romanos";
import styles from "./Footer.module.scss";

const ANCORAS = [
  { href: "/#submissao", rotulo: "Submissão" },
  { href: "/programacao", rotulo: "Programação" },
  // A página do periódico (todas as edições) — a URL registrada no ISSN.
  { href: "/anais", rotulo: "Anais" },
  { href: "/validar-certificado", rotulo: "Validar certificado" },
];

export default async function Footer({ edicao }) {
  const [edicoesDoSistema, { volumesAnteriores }] = await Promise.all([
    listarEdicoesAnteriores(),
    buscarPeriodicoAnais(),
  ]);
  // Edições anteriores ao sistema (III, IV) só existem como volume dos Anais
  // em PDF: entram aqui com link para a página do volume. Se a mesma edição
  // também existir no sistema, vale a do sistema.
  const numerosNoSistema = new Set(edicoesDoSistema.map((edicao) => edicao.numero));
  const edicoesAnteriores = [
    ...edicoesDoSistema.map((edicao) => ({
      chave: edicao.id,
      numero: edicao.numero,
      rotulo: `${paraNumeroRomano(edicao.numero)} edição — ${edicao.nome}`,
      href: edicao.slug ? `/edicoes/${edicao.slug}` : null,
    })),
    ...volumesAnteriores
      .filter((volume) => !numerosNoSistema.has(volume.numeroEdicao))
      .map((volume) => ({
        chave: `volume-${volume.slug}`,
        numero: volume.numeroEdicao,
        rotulo: `${paraNumeroRomano(volume.numeroEdicao)} edição — Anais${volume.anoEvento ? ` (${volume.anoEvento})` : ""}`,
        href: `/anais/${volume.slug}`,
      })),
  ].sort((a, b) => b.numero - a.numero);

  return (
    <footer className={styles.footer}>
      <div className={styles.colunas}>
        <nav aria-label="Links do rodapé" className={styles.coluna}>
          <h2 className={styles.tituloColuna}>Navegação</h2>
          <ul className={styles.lista}>
            {ANCORAS.map((ancora) => (
              <li key={ancora.href}>
                <Link href={ancora.href}>{ancora.rotulo}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className={styles.coluna}>
          <h2 className={styles.tituloColuna}>Edições anteriores</h2>
          {edicoesAnteriores.length === 0 ? (
            <p className={styles.emBreve}>Em breve</p>
          ) : (
            <ul className={styles.lista}>
              {edicoesAnteriores.map((item) =>
                item.href ? (
                  <li key={item.chave}>
                    <Link href={item.href}>{item.rotulo}</Link>
                  </li>
                ) : (
                  <li key={item.chave} className={styles.semLink}>
                    {item.rotulo}
                  </li>
                ),
              )}
            </ul>
          )}
        </div>

        <div className={styles.coluna}>
          <h2 className={styles.tituloColuna}>Institucional</h2>
          <p className={styles.emBreve}>Política de privacidade — em breve</p>
          {edicao?.emailContato ? (
            <a
              href={`mailto:${edicao.emailContato}`}
              className={styles.contatoLink}
            >
              {edicao.emailContato}
            </a>
          ) : (
            <p className={styles.emBreve}>Contato — em breve</p>
          )}
        </div>
      </div>

      <div className={styles.linhaCreditos}>
        <MarcaRodape tamanho={22} />
        <p className={styles.creditos}>
          Grupo de Pesquisa Educação, Saberes e Decolonialidades — GPDES/UnB
        </p>
        <MarcaRodape tamanho={22} />
      </div>
    </footer>
  );
}

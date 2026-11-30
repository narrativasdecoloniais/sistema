import Link from "next/link";
import { notFound } from "next/navigation";
import { obterUsuarioAtual } from "@/lib/auth";
import { buscarEdicaoPorId } from "@/lib/edicoes";
import { paraNumeroRomano } from "@/lib/romanos";
import { filtrarPorPermissao, montarGrupos } from "@/components/interno/menuEdicao";
import styles from "./page.module.scss";

function formatarData(valor) {
  return new Date(valor).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

// Cada item do menu vira um cartão. Os que têm subitens (Página do evento,
// Submissões) entram achatados, com o pai como sobretítulo: sem isso haveria
// dois cartões "Apresentação" e dois "Comissões e Programas", um de cada ramo.
function cartoesDoGrupo(grupo, base) {
  return grupo.itens
    .flatMap((item) =>
      item.subitens
        ? item.subitens.map((sub) => ({ ...sub, acima: item.rotulo }))
        : [{ ...item, acima: null }]
    )
    .filter((item) => item.href !== base);
}

// Home do painel da edição: antes era só o nome da edição e a frase "use o
// menu ao lado" — inútil no desktop e vazia no celular, onde o menu está atrás
// do botão de navegação. Agora lista as mesmas telas do menu (mesma fonte,
// `menuEdicao.js`, então as permissões e os itens nunca divergem).
export default async function PaginaInicioEdicao({ params }) {
  const [edicao, usuario] = await Promise.all([buscarEdicaoPorId(params.id), obterUsuarioAtual()]);
  if (!edicao) notFound();

  const base = `/admin/edicoes/${params.id}`;
  const grupos = filtrarPorPermissao(montarGrupos(base), usuario)
    .map((grupo) => ({ ...grupo, cartoes: cartoesDoGrupo(grupo, base) }))
    .filter((grupo) => grupo.cartoes.length > 0);

  return (
    <div className={styles.pagina}>
      <header className={styles.topo}>
        <h1 className={styles.titulo}>
          {paraNumeroRomano(edicao.numero)} — {edicao.nome}
        </h1>
        {edicao.dataInicio && edicao.dataFim && (
          <p className={styles.periodo}>
            {formatarData(edicao.dataInicio)} a {formatarData(edicao.dataFim)}
          </p>
        )}
      </header>

      {grupos.map((grupo) => (
        <section key={grupo.titulo} className={styles.grupo}>
          <h2 className={styles.tituloGrupo}>{grupo.titulo}</h2>
          <div className={styles.grade}>
            {grupo.cartoes.map((item) => (
              <Link key={item.href} href={item.href} className={styles.cartao}>
                <item.Icone size={20} strokeWidth={1.5} aria-hidden="true" />
                <span className={styles.cartaoTexto}>
                  {item.acima && <span className={styles.acima}>{item.acima}</span>}
                  <span className={styles.rotulo}>{item.rotulo}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

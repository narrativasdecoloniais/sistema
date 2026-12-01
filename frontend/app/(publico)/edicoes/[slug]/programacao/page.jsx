import { notFound } from "next/navigation";
import DefinirEdicaoExibida from "@/components/publico/DefinirEdicaoExibida";
import ProgramacaoCompleta from "@/components/publico/ProgramacaoCompleta";
import { obterUsuarioAtual } from "@/lib/auth";
import {
  buscarEdicaoAtual,
  buscarEdicaoPorSlug,
  listarAtividadesPorEdicaoSlug,
  montarPropsNavegacao,
} from "@/lib/publico";

export async function generateMetadata({ params }) {
  const edicao = await buscarEdicaoPorSlug(params.slug);
  return { title: edicao ? `Programação — ${edicao.nome}` : "Edição não encontrada" };
}

// Mesma página, para qualquer edição pelo slug (inclusive as passadas, que
// servem de memória do evento). Inscrição só aparece se for a edição atual.
export default async function PaginaProgramacaoDaEdicao({ params }) {
  const [edicao, edicaoAtual, usuario] = await Promise.all([
    buscarEdicaoPorSlug(params.slug),
    buscarEdicaoAtual(),
    obterUsuarioAtual(),
  ]);
  if (!edicao) notFound();

  const atividades = await listarAtividadesPorEdicaoSlug(params.slug);

  return (
    <>
      <DefinirEdicaoExibida numero={edicao.numero} navegacao={montarPropsNavegacao(edicao)} />
      <ProgramacaoCompleta
        edicao={edicao}
        atividades={atividades}
        temEdicaoAtual={edicao.id === edicaoAtual?.id}
        logado={Boolean(usuario)}
      />
    </>
  );
}

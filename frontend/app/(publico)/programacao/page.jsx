import { notFound } from "next/navigation";
import ProgramacaoCompleta from "@/components/publico/ProgramacaoCompleta";
import { obterUsuarioAtual } from "@/lib/auth";
import { buscarEdicaoAtual, listarAtividadesPublicas } from "@/lib/publico";

export async function generateMetadata() {
  const edicao = await buscarEdicaoAtual();
  return {
    title: edicao ? `Programação — ${edicao.nome}` : "Programação — Narrativas",
    description: "Programação completa do evento, com dia, horário e local de cada atividade.",
  };
}

// Programação completa da edição atual. A mesma página serve ao visitante e
// a quem está logado — com sessão, ela também mostra em quais atividades a
// pessoa está inscrita (ver ProgramacaoCompleta.jsx).
export default async function PaginaProgramacao() {
  const [edicao, atividades, usuario] = await Promise.all([
    buscarEdicaoAtual(),
    listarAtividadesPublicas(),
    obterUsuarioAtual(),
  ]);
  if (!edicao) notFound();

  return (
    <ProgramacaoCompleta
      edicao={edicao}
      atividades={atividades}
      temEdicaoAtual
      logado={Boolean(usuario)}
    />
  );
}

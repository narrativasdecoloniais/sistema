#!/usr/bin/env node
// Troca o autor principal de uma submissão: quem era principal passa a
// coautor(a) e a autoria indicada vira a principal (Submissao.usuarioId
// acompanha, é ele que dá direito à correção e à carta de aceite).
//
// Por padrão só mostra o que seria feito (prévia). Com --aplicar, grava.
//
// Uso:
//   node src/scripts/trocarAutorPrincipal.js "<trecho do título>" "<trecho do nome do novo principal>" [--aplicar]
// Exemplo:
//   node src/scripts/trocarAutorPrincipal.js "abrindo portas e libertando vozes" "railane"

require("../config/env");
const prisma = require("../config/prisma");
const { prazoCorrecaoAberto, formatarPrazoCorrecao } = require("../utils/prazoCorrecao");

async function main() {
  const args = process.argv.slice(2);
  const aplicar = args.includes("--aplicar");
  const [trechoTitulo, trechoNome] = args.filter((arg) => arg !== "--aplicar");

  if (!trechoTitulo || !trechoNome) {
    console.error('Uso: node src/scripts/trocarAutorPrincipal.js "<trecho do título>" "<trecho do nome>" [--aplicar]');
    process.exitCode = 1;
    return;
  }

  const submissoes = await prisma.submissao.findMany({
    where: { titulo: { contains: trechoTitulo, mode: "insensitive" } },
    include: {
      autores: { orderBy: { ordem: "asc" } },
      edicao: { select: { nome: true, prazoCorrecaoSubmissao: true } },
    },
  });
  if (submissoes.length !== 1) {
    console.error(`Esperava 1 submissão com esse trecho de título, encontrei ${submissoes.length}.`);
    submissoes.forEach((s) => console.error(` - ${s.id}  ${s.titulo}`));
    process.exitCode = 1;
    return;
  }
  const submissao = submissoes[0];

  const candidatos = submissao.autores.filter((autor) =>
    autor.nome.toLowerCase().includes(trechoNome.toLowerCase())
  );
  if (candidatos.length !== 1) {
    console.error(`Esperava 1 autor(a) com esse trecho de nome, encontrei ${candidatos.length}.`);
    submissao.autores.forEach((a) => console.error(` - ${a.nome} <${a.email}>`));
    process.exitCode = 1;
    return;
  }
  const novo = candidatos[0];
  const atual = submissao.autores.find((autor) => autor.principal);

  console.log(`Submissão: ${submissao.titulo}`);
  console.log(`  id ${submissao.id} — ${submissao.edicao.nome} — decisão ${submissao.decisaoFinal}, correção ${submissao.statusCorrecao}`);
  console.log("Autores:");
  submissao.autores.forEach((a) =>
    console.log(`  [${a.ordem}] ${a.nome} <${a.email}> ${a.principal ? "(principal)" : ""} conta: ${a.usuarioId || "SEM CONTA"}`)
  );

  if (novo.principal) {
    console.log(`\n${novo.nome} já é a autora principal. Nada a fazer.`);
    return;
  }
  if (!novo.usuarioId) {
    console.error(`\n${novo.nome} ainda não tem conta ligada a esta autoria (${novo.email}). Ela precisa se cadastrar com esse e-mail (ou ser vinculada em Submissões › Coautores) antes da troca.`);
    process.exitCode = 1;
    return;
  }

  const prazo = submissao.edicao.prazoCorrecaoSubmissao;
  console.log(
    `\nPrazo de correção da edição: ${prazo ? formatarPrazoCorrecao(prazo) : "não definido"} — ${prazoCorrecaoAberto(prazo) ? "aberto" : "ENCERRADO (ela só consegue corrigir se a organização reabrir o prazo em Submissões › Resultado)"}`
  );
  console.log(`\nTroca: ${atual ? atual.nome : "(sem principal)"} → ${novo.nome}`);

  if (!aplicar) {
    console.log("\nPrévia apenas. Rode de novo com --aplicar para gravar.");
    return;
  }

  await prisma.$transaction([
    ...(atual
      ? [prisma.submissaoAutor.update({ where: { id: atual.id }, data: { principal: false, ordem: novo.ordem } })]
      : []),
    prisma.submissaoAutor.update({ where: { id: novo.id }, data: { principal: true, ordem: atual ? atual.ordem : 0 } }),
    prisma.submissao.update({ where: { id: submissao.id }, data: { usuarioId: novo.usuarioId } }),
  ]);
  console.log("Troca gravada.");
}

main()
  .catch((erro) => {
    console.error("Erro ao trocar autor principal:", erro.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

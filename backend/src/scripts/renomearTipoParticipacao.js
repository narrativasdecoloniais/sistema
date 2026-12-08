#!/usr/bin/env node
// Troca um tipo de participação (catálogo global TipoParticipacao) por outro
// nome em todas as atividades de todas as edições — ex. "Poeta" →
// "Expositora/Expositor".
//
// - Se ainda não existe tipo com o nome novo, o tipo antigo é só renomeado.
// - Se já existe, as pessoas das atividades passam para o tipo existente e o
//   antigo é excluído.
// Nos dois casos, os certificados de atuação já emitidos dessas pessoas têm
// a função ({{funcao}}, snapshot em Certificado.dados) atualizada na mesma
// transação — o código de validação não muda —, então não é preciso clicar
// em "Gerar" de novo.
//
// Nomes comparados sem diferenciar maiúsculas. Sem --aplicar só mostra o que
// faria (o backend/.env aponta para produção).
//
// Uso:
//   node src/scripts/renomearTipoParticipacao.js --de "Poeta" --para "Expositora/Expositor"
//   node src/scripts/renomearTipoParticipacao.js --de "Poeta" --para "Expositora/Expositor" --aplicar

require("../config/env");
const prisma = require("../config/prisma");

function argumento(nome) {
  const indice = process.argv.indexOf(`--${nome}`);
  return indice >= 0 ? process.argv[indice + 1] : undefined;
}

const DE = argumento("de")?.trim();
const PARA = argumento("para")?.trim();
const APLICAR = process.argv.includes("--aplicar");

function buscarTipo(nome) {
  return prisma.tipoParticipacao.findFirst({ where: { nome: { equals: nome, mode: "insensitive" } } });
}

async function main() {
  if (!DE || !PARA) {
    console.error('Uso: node src/scripts/renomearTipoParticipacao.js --de "Poeta" --para "Expositora/Expositor" [--aplicar]');
    process.exitCode = 1;
    return;
  }

  const origem = await buscarTipo(DE);
  if (!origem) {
    console.error(`Nenhum tipo de participação chamado "${DE}".`);
    process.exitCode = 1;
    return;
  }
  const destinoExistente = await buscarTipo(PARA);
  if (destinoExistente?.id === origem.id && origem.nome === PARA) {
    console.log(`O tipo já se chama "${PARA}". Nada a fazer.`);
    return;
  }
  // Mesmo tipo com outra caixa ("poeta" → "Poeta") é só renomear.
  const juntar = destinoExistente && destinoExistente.id !== origem.id;
  // Juntando, vale o nome que o tipo existente já tem.
  const nomeFinal = juntar ? destinoExistente.nome : PARA;

  const pessoas = await prisma.atividadePessoa.findMany({
    where: { tipoParticipacaoId: origem.id },
    select: {
      id: true,
      nome: true,
      atividade: { select: { nome: true, edicao: { select: { numero: true } } } },
    },
    orderBy: [{ atividade: { edicao: { numero: "asc" } } }, { atividade: { nome: "asc" } }],
  });
  const certificados = await prisma.certificado.findMany({
    where: { tipo: "ATUACAO_ATIVIDADE", atividadePessoaId: { in: pessoas.map((p) => p.id) } },
    select: { id: true, dados: true, revogadoEm: true },
  });
  const certificadosParaAtualizar = certificados.filter((c) => c.dados?.funcao !== nomeFinal);

  console.log(`Tipo de origem: "${origem.nome}"`);
  console.log(
    juntar
      ? `Já existe o tipo "${destinoExistente.nome}": as pessoas passam para ele e "${origem.nome}" é excluído.`
      : `O tipo será renomeado para "${PARA}".`
  );
  console.log(`\nPessoas em atividades com esse tipo: ${pessoas.length}`);
  for (const p of pessoas) {
    console.log(`  - Edição ${p.atividade.edicao?.numero ?? "?"} · ${p.atividade.nome} · ${p.nome}`);
  }
  const revogados = certificadosParaAtualizar.filter((c) => c.revogadoEm).length;
  console.log(
    `\nCertificados de atuação com a função atualizada: ${certificadosParaAtualizar.length}` +
      (revogados ? ` (${revogados} revogado(s), atualizados também)` : "")
  );

  if (!APLICAR) {
    console.log("\nPrévia: nada foi gravado. Rode de novo com --aplicar para gravar.");
    return;
  }

  await prisma.$transaction(async (tx) => {
    if (juntar) {
      await tx.atividadePessoa.updateMany({
        where: { tipoParticipacaoId: origem.id },
        data: { tipoParticipacaoId: destinoExistente.id },
      });
      await tx.tipoParticipacao.delete({ where: { id: origem.id } });
    } else {
      await tx.tipoParticipacao.update({ where: { id: origem.id }, data: { nome: PARA } });
    }
    for (const c of certificadosParaAtualizar) {
      await tx.certificado.update({ where: { id: c.id }, data: { dados: { ...c.dados, funcao: nomeFinal } } });
    }
  });

  console.log("\nAplicado.");
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

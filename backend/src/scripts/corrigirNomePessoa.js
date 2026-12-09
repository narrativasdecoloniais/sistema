#!/usr/bin/env node
// Corrige o nome de uma pessoa em todo lugar onde ele foi gravado: conta
// (Usuario), pessoas das atividades (AtividadePessoa), autorias
// (SubmissaoAutor), equipe do evento (MembroEquipe) e o texto já copiado nos
// certificados (Certificado.dados — o nome da pessoa e listas como
// {{autores}} nos certificados e cartas de aceite dos coautores). O código de
// validação dos certificados não muda, então não é preciso clicar em "Gerar".
//
// Os nomes antigos (--de, pode repetir) são comparados por inteiro, sem
// diferenciar maiúsculas; dentro dos certificados, só como palavra inteira.
// O histórico de e-mails já enviados (EnvioEmailDestinatario) fica como está.
// O PDF/Word dos Anais é arquivo gerado: gere de novo depois.
//
// Sem --aplicar só mostra o que faria (o backend/.env aponta para produção).
//
// Uso:
//   node src/scripts/corrigirNomePessoa.js --de "Rosi Lima" --de "Rosirene Lima" --para "Rosirene Martins Lima"
//   node src/scripts/corrigirNomePessoa.js --de "Rosi Lima" --de "Rosirene Lima" --para "Rosirene Martins Lima" --aplicar

require("../config/env");
const prisma = require("../config/prisma");

function argumentos(nome) {
  const valores = [];
  process.argv.forEach((valor, i) => {
    if (valor === `--${nome}` && process.argv[i + 1]) valores.push(process.argv[i + 1].trim());
  });
  return valores.filter(Boolean);
}

const DE = argumentos("de");
const PARA = argumentos("para")[0];
const APLICAR = process.argv.includes("--aplicar");

const escaparRegex = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Palavra inteira: não troca "Rosi Lima" dentro de "Rosi Limaverde".
const REGEX = new RegExp(`(?<![\\p{L}\\p{N}])(?:${DE.map(escaparRegex).join("|")})(?![\\p{L}\\p{N}])`, "giu");

const nomeIgual = { in: DE, mode: "insensitive" };

// Troca em todo texto do JSON (nome, autores, coautores...).
function trocarNoJson(valor) {
  if (typeof valor === "string") return valor.replace(REGEX, PARA);
  if (Array.isArray(valor)) return valor.map(trocarNoJson);
  if (valor && typeof valor === "object") {
    return Object.fromEntries(Object.entries(valor).map(([chave, v]) => [chave, trocarNoJson(v)]));
  }
  return valor;
}

async function main() {
  if (DE.length === 0 || !PARA) {
    console.error('Uso: node src/scripts/corrigirNomePessoa.js --de "Nome antigo" [--de "Outro"] --para "Nome correto" [--aplicar]');
    process.exitCode = 1;
    return;
  }

  const [usuarios, pessoas, autorias, membros] = await Promise.all([
    prisma.usuario.findMany({ where: { nome: nomeIgual }, select: { id: true, nome: true, email: true } }),
    prisma.atividadePessoa.findMany({
      where: { nome: nomeIgual },
      select: { id: true, nome: true, atividade: { select: { nome: true } } },
    }),
    prisma.submissaoAutor.findMany({
      where: { nome: nomeIgual },
      select: { id: true, nome: true, email: true, submissao: { select: { titulo: true } } },
    }),
    prisma.membroEquipe.findMany({ where: { nome: nomeIgual }, select: { id: true, nome: true, email: true } }),
  ]);

  // Filtro amplo no banco, conferência exata (palavra inteira) aqui.
  const candidatos = await prisma.$queryRawUnsafe(
    `SELECT id, tipo, dados FROM certificados WHERE ${DE.map((_, i) => `dados::text ILIKE $${i + 1}`).join(" OR ")}`,
    ...DE.map((nome) => `%${nome}%`)
  );
  const certificados = candidatos
    .map((c) => ({ ...c, novos: trocarNoJson(c.dados) }))
    .filter((c) => JSON.stringify(c.novos) !== JSON.stringify(c.dados));

  console.log(`Trocar ${DE.map((n) => `"${n}"`).join(", ")} por "${PARA}"\n`);
  console.log(`Contas: ${usuarios.length}`);
  usuarios.forEach((u) => console.log(`  - ${u.nome} <${u.email}>`));
  console.log(`Pessoas em atividades: ${pessoas.length}`);
  pessoas.forEach((p) => console.log(`  - ${p.nome} · ${p.atividade.nome}`));
  console.log(`Autorias: ${autorias.length}`);
  autorias.forEach((a) => console.log(`  - ${a.nome} <${a.email || "sem e-mail"}> · ${a.submissao.titulo}`));
  console.log(`Equipe do evento: ${membros.length}`);
  membros.forEach((m) => console.log(`  - ${m.nome} <${m.email || "sem e-mail"}>`));
  console.log(`Certificados com o texto atualizado: ${certificados.length}`);
  certificados.forEach((c) => console.log(`  - ${c.tipo} · ${c.dados?.nome || ""} (${c.id})`));

  if (!APLICAR) {
    console.log("\nPrévia: nada foi gravado. Rode de novo com --aplicar para gravar.");
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.usuario.updateMany({ where: { id: { in: usuarios.map((u) => u.id) } }, data: { nome: PARA } });
    await tx.atividadePessoa.updateMany({ where: { id: { in: pessoas.map((p) => p.id) } }, data: { nome: PARA } });
    await tx.submissaoAutor.updateMany({ where: { id: { in: autorias.map((a) => a.id) } }, data: { nome: PARA } });
    await tx.membroEquipe.updateMany({ where: { id: { in: membros.map((m) => m.id) } }, data: { nome: PARA } });
    for (const c of certificados) {
      await tx.certificado.update({ where: { id: c.id }, data: { dados: c.novos } });
    }
  });

  console.log("\nAplicado. Se os Anais já tinham PDF/Word gerado, gere de novo.");
}

main()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

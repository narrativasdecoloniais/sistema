const prisma = require("../config/prisma");
const sincronizarLista = require("../utils/sincronizarLista");
const storageService = require("./storage.service");
const ErroHttp = require("../utils/erroHttp");
const sanitizarDescricaoAtividade = require("../utils/sanitizarDescricaoAtividade");
const processarImagensEmbutidas = require("../utils/processarImagensEmbutidas");
const { buscarPorEmail } = require("./usuarios.service");

const INCLUDE_PADRAO = {
  tipoAtividade: true,
  pessoas: { orderBy: { ordem: "asc" }, include: { tipoParticipacao: true } },
  areaSubmissao: {
    select: { id: true, titulo: true, modalidadeSubmissao: { select: { nome: true } } },
  },
};

// `indice` reflete a posição da pessoa no array recebido do admin (já na
// ordem final, definida pelo gestor) — nunca um valor de ordem vindo do
// cliente, pra não confiar em algo que o front poderia forjar.
async function camposPessoa(pessoa, indice) {
  const campos = {
    nome: pessoa.nome,
    descricao: pessoa.descricao ?? null,
    breveDescricao: pessoa.breveDescricao ?? null,
    tipoParticipacaoId: pessoa.tipoParticipacaoId,
    ordem: indice,
    ...(await camposContaPorEmail(pessoa.email)),
  };

  if (pessoa.imagem === null) {
    campos.imagem = null;
  } else if (pessoa.imagem && pessoa.imagem.startsWith("data:image/")) {
    campos.imagem = await storageService.salvarImagemPublica(pessoa.imagem, "atividade-pessoas");
  }

  return campos;
}

// E-mail de convidado de atividade / membro da equipe (certificados): a conta
// com esse e-mail, se existir, fica ligada; sem conta, fica só o e-mail e a
// ligação acontece quando a pessoa se cadastrar (usuarios.service.js).
// undefined = não mexe; null/"" = sem e-mail e sem conta.
async function camposContaPorEmail(email) {
  if (email === undefined) return {};
  if (!email) return { email: null, usuarioId: null };
  const conta = await buscarPorEmail(email);
  const valida = conta && conta.ativo && !conta.anonimizadoEm;
  return { email: valida ? conta.email.toLowerCase() : email, usuarioId: valida ? conta.id : null };
}

// Resposta das rotas públicas: sem o segredo do QR de presença nem o e-mail/
// conta dos convidados (só existem pro admin e pros certificados). A
// descrição é sanitizada de novo na leitura porque a página pública a
// renderiza já no servidor (ConteudoRichText sanitizadoNoServidor) — e assim
// as descrições antigas, em texto puro, também chegam como HTML.
function paraPublico(atividade) {
  if (!atividade) return atividade;
  const { tokenPresenca, ...resto } = atividade;
  return {
    ...resto,
    descricao: sanitizarDescricaoAtividade(resto.descricao),
    pessoas: (resto.pessoas || []).map(({ email, usuarioId, ...pessoa }) => pessoa),
  };
}

async function removerImagemPessoa(pessoa) {
  await storageService.removerImagemPublica(pessoa.imagem);
}

// exigeInscricao/semLimiteVagas/vagas se condicionam entre si — sem
// inscrição não faz sentido ter limite de vagas, e com limite ligado o
// número de vagas não se aplica. Normalizado aqui pra nunca gravar uma
// combinação inconsistente, independente do que o cliente mandou.
function normalizarInscricao(dados) {
  const exigeInscricao = dados.exigeInscricao !== false;
  const semLimiteVagas = exigeInscricao && Boolean(dados.semLimiteVagas);

  return {
    exigeInscricao,
    semLimiteVagas,
    vagas: exigeInscricao && !semLimiteVagas ? dados.vagas : null,
  };
}

// Só a listagem do admin traz a contagem de inscritos (`inscritos`), numa
// única groupBy por atividade+status — fica fora de INCLUDE_PADRAO porque as
// demais respostas (criar/editar/duplicar) não mudam inscrições e o painel
// preserva a contagem que já tinha.
async function listarAtividades(edicaoId) {
  const atividades = await prisma.atividade.findMany({
    where: { edicaoId },
    include: INCLUDE_PADRAO,
    orderBy: { createdAt: "asc" },
  });

  const contagens = await prisma.inscricaoAtividade.groupBy({
    by: ["atividadeId", "status"],
    where: { atividadeId: { in: atividades.map((atividade) => atividade.id) } },
    _count: { _all: true },
  });

  const inscritosPorAtividade = new Map();
  for (const linha of contagens) {
    const atual = inscritosPorAtividade.get(linha.atividadeId) || { confirmadas: 0, listaEspera: 0 };
    if (linha.status === "CONFIRMADA") atual.confirmadas = linha._count._all;
    else atual.listaEspera = linha._count._all;
    inscritosPorAtividade.set(linha.atividadeId, atual);
  }

  return atividades.map((atividade) => ({
    ...atividade,
    inscritos: inscritosPorAtividade.get(atividade.id) || { confirmadas: 0, listaEspera: 0 },
  }));
}

async function buscarPorId(edicaoId, id) {
  return prisma.atividade.findFirst({
    where: { id, edicaoId },
    include: INCLUDE_PADRAO,
  });
}

// Só a busca pública por slug precisa da edição-mãe — pra herdar os campos
// de faixa lateral (cor/imagem/largura, sempre definidos uma única vez na
// Edicao) e a aparência compartilhada por todas as páginas de atividade
// (corFundoAtividades/etc., ver comentário em schema.prisma). Fica de fora
// de INCLUDE_PADRAO pra não engordar as consultas do admin
// (listarAtividades/buscarPorId), que não precisam desses campos.
async function buscarPorSlug(edicaoId, slug) {
  return prisma.atividade.findFirst({
    where: { edicaoId, slug },
    include: {
      ...INCLUDE_PADRAO,
      edicao: {
        select: {
          faixaHeroTipoDesktop: true,
          corFaixaHeroDesktop: true,
          imagemFaixaHeroDesktop: true,
          larguraFaixaHeroDesktop: true,
          faixaHeroTipoMobile: true,
          corFaixaHeroMobile: true,
          imagemFaixaHeroMobile: true,
          larguraFaixaHeroMobile: true,
          corFundoAtividades: true,
          opacidadeFundoAtividades: true,
          corTextoAtividades: true,
          corBuzioAtividades: true,
          mostrarFaixaAtividades: true,
        },
      },
    },
  });
}

// Duas atividades na mesma edição podem ter o mesmo nome (ex. oficina
// repetida em outro horário) — o slug não pode travar esse cadastro, então
// desambigua com sufixo numérico (-2, -3...) em vez de deixar o Postgres
// rejeitar por violar @@unique([edicaoId, slug]).
async function gerarSlugUnico(edicaoId, slugBase) {
  const existentes = await prisma.atividade.findMany({
    where: { edicaoId, slug: { startsWith: slugBase } },
    select: { slug: true },
  });
  const slugs = new Set(existentes.map((atividade) => atividade.slug));

  if (!slugs.has(slugBase)) return slugBase;

  let contador = 2;
  while (slugs.has(`${slugBase}-${contador}`)) {
    contador += 1;
  }
  return `${slugBase}-${contador}`;
}

// Descrição em rich text: sanitizada e com as imagens novas (data URI)
// enviadas ao GCS. Ausente (undefined) não mexe no valor gravado; vazia vira null.
async function normalizarDescricao(descricao) {
  if (descricao === undefined) return {};
  const html = sanitizarDescricaoAtividade(descricao);
  return { descricao: html && (await processarImagensEmbutidas(html, "atividades-descricao")) };
}

// Destaque vazio vira null; ausente (undefined) não mexe no valor gravado.
// destaqueLocais sem duplicatas; ausente mantém o gravado (ou o padrão: todos).
function normalizarDestaque(dados) {
  return {
    ...(dados.destaque === undefined ? {} : { destaque: dados.destaque || null }),
    ...(dados.destaqueLocais === undefined ? {} : { destaqueLocais: [...new Set(dados.destaqueLocais)] }),
  };
}

async function criarAtividade(edicaoId, dados) {
  const { pessoas, slug, ...camposAtividade } = dados;
  const pessoasCriadas =
    pessoas && pessoas.length > 0
      ? await Promise.all(pessoas.map((pessoa, indice) => camposPessoa(pessoa, indice)))
      : undefined;

  return prisma.atividade.create({
    data: {
      ...camposAtividade,
      slug: await gerarSlugUnico(edicaoId, slug),
      ...normalizarInscricao(dados),
      ...normalizarDestaque(dados),
      ...(await normalizarDescricao(dados.descricao)),
      edicaoId,
      pessoas: pessoasCriadas ? { create: pessoasCriadas } : undefined,
    },
    include: INCLUDE_PADRAO,
  });
}

async function atualizarAtividade(id, dados) {
  const { pessoas, ...camposAtividade } = dados;

  const operacoes = pessoas
    ? await sincronizarLista(prisma.atividadePessoa, "atividadeId", id, pessoas, camposPessoa, removerImagemPessoa)
    : [];

  const descricao = await normalizarDescricao(dados.descricao);

  if (operacoes.length > 0) {
    await prisma.$transaction(operacoes);
  }

  return prisma.atividade.update({
    where: { id },
    data: { ...camposAtividade, ...normalizarInscricao(dados), ...normalizarDestaque(dados), ...descricao },
    include: INCLUDE_PADRAO,
  });
}

async function atualizarHorario(id, { inicioAtividade, fimAtividade }) {
  return prisma.atividade.update({
    where: { id },
    data: { inicioAtividade, fimAtividade },
    include: INCLUDE_PADRAO,
  });
}

// Duplica uma atividade existente (incluindo as pessoas envolvidas, com as
// mesmas fotos já hospedadas no storage — nada é reenviado) pra outro
// dia/horário, sempre na mesma edição. `original` já vem carregado pelo
// controller (buscarPorId), então essa função só monta o create — nunca
// recebe dados de formulário, então não precisa (nem pode) passar pelo
// atividadeSchema/atividadePessoaSchema.
async function duplicarAtividade(edicaoId, original, { inicioAtividade, fimAtividade }) {
  const pessoasCriadas = original.pessoas.map((pessoa) => ({
    nome: pessoa.nome,
    imagem: pessoa.imagem,
    descricao: pessoa.descricao,
    breveDescricao: pessoa.breveDescricao,
    tipoParticipacaoId: pessoa.tipoParticipacaoId,
    ordem: pessoa.ordem,
    email: pessoa.email,
    usuarioId: pessoa.usuarioId,
  }));

  return prisma.atividade.create({
    data: {
      edicaoId,
      tipoAtividadeId: original.tipoAtividadeId,
      nome: original.nome,
      slug: await gerarSlugUnico(edicaoId, original.slug),
      descricao: original.descricao,
      cargaHoraria: original.cargaHoraria,
      local: original.local,
      destaque: original.destaque,
      destaqueLocais: original.destaqueLocais,
      exigeInscricao: original.exigeInscricao,
      semLimiteVagas: original.semLimiteVagas,
      vagas: original.vagas,
      inicioAtividade,
      fimAtividade,
      atividadeContinua: original.atividadeContinua,
      paraConvidados: original.paraConvidados,
      paraCriancasConvidadas: original.paraCriancasConvidadas,
      ordem: original.ordem,
      areaSubmissaoId: original.areaSubmissaoId,
      pessoas: pessoasCriadas.length > 0 ? { create: pessoasCriadas } : undefined,
    },
    include: INCLUDE_PADRAO,
  });
}

// `ignorarInscricoes`: a transferência de inscritos já moveu (ou removeu) todas
// as inscrições dentro da mesma transação, então a checagem não se aplica.
async function validarExclusao(db, id, { ignorarInscricoes = false } = {}) {
  if (!ignorarInscricoes) {
    const totalInscricoes = await db.inscricaoAtividade.count({ where: { atividadeId: id } });
    if (totalInscricoes > 0) {
      throw new ErroHttp(409, "Não é possível excluir uma atividade com inscrições.");
    }
  }

  const totalTrabalhos = await db.submissao.count({ where: { atividadeApresentacaoId: id } });
  if (totalTrabalhos > 0) {
    throw new ErroHttp(409, "Não é possível excluir uma atividade com trabalhos vinculados à apresentação.");
  }

  const atividade = await db.atividade.findUnique({ where: { id }, select: { areaSubmissaoId: true } });
  if (atividade?.areaSubmissaoId) {
    throw new ErroHttp(409, "Não é possível excluir uma atividade vinculada a uma área temática de submissão.");
  }
}

async function excluirAtividade(id) {
  await validarExclusao(prisma, id);
  await prisma.atividade.delete({ where: { id } });
}

module.exports = {
  camposContaPorEmail,
  paraPublico,
  listarAtividades,
  buscarPorId,
  buscarPorSlug,
  criarAtividade,
  atualizarAtividade,
  atualizarHorario,
  duplicarAtividade,
  validarExclusao,
  excluirAtividade,
};

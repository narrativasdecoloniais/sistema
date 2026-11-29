const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const inscricoesService = require("./inscricoes.service");
const promocaoListaEspera = require("./promocaoListaEspera.service");
const emailDispensaListaEspera = require("./emailDispensaListaEspera.service");

const CAMPOS_USUARIO = {
  id: true,
  nome: true,
  email: true,
  cpf: true,
  documentoEstrangeiro: true,
  pais: true,
};

const INCLUDE_PADRAO = {
  usuario: { select: CAMPOS_USUARIO },
  atividade: {
    select: { id: true, nome: true, edicaoId: true, tipoAtividade: { select: { id: true, nome: true } } },
  },
};

async function listarPorEdicao(edicaoId, { atividadeId } = {}) {
  return prisma.inscricaoAtividade.findMany({
    where: {
      atividade: { edicaoId },
      ...(atividadeId ? { atividadeId } : {}),
    },
    include: INCLUDE_PADRAO,
    orderBy: { createdAt: "asc" },
  });
}

async function buscarPorId(id) {
  return prisma.inscricaoAtividade.findUnique({ where: { id }, include: INCLUDE_PADRAO });
}

async function criar({ usuarioId, atividadeId, status }) {
  const atividade = await prisma.atividade.findUnique({ where: { id: atividadeId } });
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  if (!atividade.exigeInscricao) {
    throw new ErroHttp(409, "Esta atividade não exige inscrição.");
  }

  const jaExiste = await prisma.inscricaoAtividade.findUnique({
    where: { usuarioId_atividadeId: { usuarioId, atividadeId } },
  });
  if (jaExiste) throw new ErroHttp(409, "Esta pessoa já está inscrita nesta atividade.");

  const [, inscricaoAtividade] = await prisma.$transaction([
    prisma.inscricaoEdicao.upsert({
      where: { usuarioId_edicaoId: { usuarioId, edicaoId: atividade.edicaoId } },
      update: {},
      create: { usuarioId, edicaoId: atividade.edicaoId },
    }),
    prisma.inscricaoAtividade.create({
      data: { usuarioId, atividadeId, status },
      include: INCLUDE_PADRAO,
    }),
  ]);

  return inscricaoAtividade;
}

async function atualizarStatus(id, status) {
  const anterior = await prisma.inscricaoAtividade.findUnique({ where: { id }, select: { status: true } });
  const inscricao = await prisma.inscricaoAtividade.update({
    where: { id },
    data: { status },
    include: INCLUDE_PADRAO,
  });
  // Sair da lista de espera é notícia para a pessoa — mesmo aviso das
  // promoções automáticas. O caminho contrário não dispara nada.
  if (anterior?.status === "LISTA_ESPERA" && status === "CONFIRMADA") {
    promocaoListaEspera.avisar([id]);
  }
  return inscricao;
}

// Confirma em lote as selecionadas que estão em lista de espera (tudo ou nada
// numa transação). Promove exatamente quem a organização escolheu, não os
// primeiros da fila: é uma ação manual e explícita. Quando as escolhidas
// passam das vagas livres, `ignorarLimite` é obrigatório — como na
// transferência de inscritos.
async function confirmarEmLote(edicaoId, ids, { ignorarLimite, avisarPorEmail = true }) {
  const inscricoes = await prisma.inscricaoAtividade.findMany({
    where: { id: { in: ids }, atividade: { edicaoId } },
    include: { atividade: true },
    orderBy: { createdAt: "asc" },
  });
  if (inscricoes.length !== ids.length) {
    throw new ErroHttp(404, "Uma ou mais inscrições não foram encontradas nesta edição.");
  }

  const naEspera = inscricoes.filter((inscricao) => inscricao.status === "LISTA_ESPERA");
  const jaConfirmadas = inscricoes.length - naEspera.length;
  if (naEspera.length === 0) {
    return { promovidas: [], jaConfirmadas, naoCouberam: 0, emailsEmFila: 0 };
  }

  const porAtividade = new Map();
  for (const inscricao of naEspera) {
    const grupo = porAtividade.get(inscricao.atividadeId) || { atividade: inscricao.atividade, escolhidas: [] };
    grupo.escolhidas.push(inscricao);
    porAtividade.set(inscricao.atividadeId, grupo);
  }

  if (ignorarLimite !== true) {
    let excedente = 0;
    for (const { atividade, escolhidas } of porAtividade.values()) {
      if (atividade.semLimiteVagas) continue;
      const confirmadas = await prisma.inscricaoAtividade.count({
        where: { atividadeId: atividade.id, status: "CONFIRMADA" },
      });
      excedente += Math.max(0, escolhidas.length - Math.max(0, atividade.vagas - confirmadas));
    }
    if (excedente > 0 && typeof ignorarLimite !== "boolean") {
      throw new ErroHttp(
        400,
        "Não há vagas livres para todas as inscrições selecionadas. Informe se o limite de vagas deve ser ignorado."
      );
    }
  }

  const promovidas = await prisma.$transaction(
    async (tx) => {
      const confirmadasAgora = [];
      for (const { atividade, escolhidas } of porAtividade.values()) {
        let limite = escolhidas.length;
        if (!atividade.semLimiteVagas && ignorarLimite !== true) {
          const confirmadas = await tx.inscricaoAtividade.count({
            where: { atividadeId: atividade.id, status: "CONFIRMADA" },
          });
          limite = Math.min(limite, Math.max(0, atividade.vagas - confirmadas));
        }
        const alvo = escolhidas.slice(0, limite).map((inscricao) => inscricao.id);
        if (alvo.length > 0) {
          await tx.inscricaoAtividade.updateMany({ where: { id: { in: alvo } }, data: { status: "CONFIRMADA" } });
          confirmadasAgora.push(...alvo);
        }
      }
      return confirmadasAgora;
    },
    { timeout: 60000 }
  );

  if (avisarPorEmail) promocaoListaEspera.avisar(promovidas);

  return {
    promovidas,
    jaConfirmadas,
    naoCouberam: naEspera.length - promovidas.length,
    emailsEmFila: avisarPorEmail ? promovidas.length : 0,
  };
}

// Promove automaticamente o próximo da lista de espera, mesmo comportamento
// do cancelamento self-service — ver promoverAoCancelar em inscricoes.service.js.
async function excluir(id) {
  await inscricoesService.cancelarInscricaoAtividadeComPromocao(id);
}

// Só aceita ids que pertencem à edição informada — qualquer id de fora (ou
// inexistente) derruba o lote inteiro, em vez de excluir parte silenciosamente.
async function excluirEmLote(edicaoId, ids) {
  const encontradas = await prisma.inscricaoAtividade.count({
    where: { id: { in: ids }, atividade: { edicaoId } },
  });
  if (encontradas !== ids.length) {
    throw new ErroHttp(404, "Uma ou mais inscrições não foram encontradas nesta edição.");
  }
  return inscricoesService.cancelarInscricoesAtividadeComPromocao(ids);
}

// Dispensa da lista de espera: apaga as inscrições selecionadas e convida cada
// pessoa, por e-mail, a escolher outra atividade com vaga. Serve para destravar
// uma fila que não vai andar — a atividade não abrirá vaga e quem espera não
// procura outra. Só aceita inscrições em LISTA_ESPERA: dispensar uma confirmada
// seria exclusão com outro nome (e liberaria vaga, promovendo a fila), então é a
// exclusão em lote que faz isso. A inscrição geral na edição não é tocada.
async function dispensarListaEsperaEmLote(edicaoId, ids, { avisarPorEmail = true, observacao } = {}) {
  const inscricoes = await prisma.inscricaoAtividade.findMany({
    where: { id: { in: ids }, atividade: { edicaoId } },
    include: {
      usuario: { select: { nome: true, email: true } },
      atividade: {
        select: { id: true, nome: true, local: true, inicioAtividade: true, fimAtividade: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });
  if (inscricoes.length !== ids.length) {
    throw new ErroHttp(404, "Uma ou mais inscrições não foram encontradas nesta edição.");
  }

  const confirmadas = inscricoes.filter((inscricao) => inscricao.status !== "LISTA_ESPERA").length;
  if (confirmadas > 0) {
    throw new ErroHttp(
      409,
      "Só inscrições em lista de espera podem ser dispensadas. Para excluir uma inscrição " +
        "confirmada, use a exclusão em lote."
    );
  }

  // Presença registrada é comprovante (base do certificado de presença) — a
  // equipe valida a presença de quem está na espera sem mudar o status.
  const comPresenca = inscricoes.filter((inscricao) => inscricao.presencaEm).length;
  if (comPresenca > 0) {
    const quantas =
      comPresenca === 1
        ? "Uma das inscrições selecionadas já tem presença"
        : `${comPresenca} das inscrições selecionadas já têm presença`;
    throw new ErroHttp(409, `${quantas} registrada e não pode ser dispensada.`);
  }

  // Instantâneo antes de apagar: depois do commit não há como recarregar os
  // dados do e-mail pelos ids.
  const paraAvisar = inscricoes.map((inscricao) => ({
    nome: inscricao.usuario.nome,
    email: inscricao.usuario.email,
    edicaoId,
    atividade: inscricao.atividade,
    observacao,
  }));

  // Reusa o cancelamento em lote (tudo ou nada numa transação). Como todas estão
  // em lista de espera, nenhuma vaga é liberada e nada é promovido.
  const { excluidas } = await inscricoesService.cancelarInscricoesAtividadeComPromocao(ids);

  if (avisarPorEmail) emailDispensaListaEspera.avisar(paraAvisar);

  return { excluidas, emailsEmFila: avisarPorEmail ? paraAvisar.length : 0 };
}

module.exports = {
  listarPorEdicao,
  buscarPorId,
  criar,
  atualizarStatus,
  excluir,
  excluirEmLote,
  confirmarEmLote,
  dispensarListaEsperaEmLote,
};

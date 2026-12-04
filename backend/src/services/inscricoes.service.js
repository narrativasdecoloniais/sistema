const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const promocaoListaEspera = require("./promocaoListaEspera.service");

async function buscarInscricaoEdicao(usuarioId, edicaoId) {
  return prisma.inscricaoEdicao.findUnique({
    where: { usuarioId_edicaoId: { usuarioId, edicaoId } },
  });
}

async function buscarInscricaoCompleta(edicaoId, usuarioId) {
  const [inscricaoEdicao, inscricoesAtividade] = await Promise.all([
    buscarInscricaoEdicao(usuarioId, edicaoId),
    prisma.inscricaoAtividade.findMany({
      where: { usuarioId, atividade: { edicaoId } },
      include: {
        atividade: {
          select: { id: true, nome: true, inicioAtividade: true, fimAtividade: true, local: true, destaque: true, destaqueLocais: true },
        },
      },
      orderBy: { atividade: { inicioAtividade: "asc" } },
    }),
  ]);

  return { inscricaoEdicao, inscricoesAtividade };
}

async function listarAtividadesParaInscricao(edicaoId, usuarioId) {
  const atividades = await prisma.atividade.findMany({
    where: { edicaoId, exigeInscricao: true },
    include: { tipoAtividade: true },
    orderBy: { createdAt: "asc" },
  });

  if (atividades.length === 0) return [];

  const atividadeIds = atividades.map((atividade) => atividade.id);

  const [contagens, inscricoesDoUsuario] = await Promise.all([
    prisma.inscricaoAtividade.groupBy({
      by: ["atividadeId"],
      where: { atividadeId: { in: atividadeIds }, status: "CONFIRMADA" },
      _count: { _all: true },
    }),
    prisma.inscricaoAtividade.findMany({
      where: { usuarioId, atividadeId: { in: atividadeIds } },
    }),
  ]);

  const ocupadasPorAtividade = new Map(
    contagens.map((linha) => [linha.atividadeId, linha._count._all])
  );
  const statusPorAtividade = new Map(
    inscricoesDoUsuario.map((inscricao) => [inscricao.atividadeId, inscricao.status])
  );

  return atividades.map((atividade) => {
    const vagasOcupadas = ocupadasPorAtividade.get(atividade.id) || 0;
    const vagasRestantes = atividade.semLimiteVagas
      ? null
      : Math.max(0, atividade.vagas - vagasOcupadas);
    const lotada = !atividade.semLimiteVagas && vagasRestantes === 0;

    return {
      ...atividade,
      vagasOcupadas,
      vagasRestantes,
      lotada,
      statusInscricaoAtual: statusPorAtividade.get(atividade.id) || null,
    };
  });
}

async function buscarEstadoInscricao(edicaoId, usuarioId) {
  const jaInscrito = await buscarInscricaoEdicao(usuarioId, edicaoId);
  if (jaInscrito) {
    const [inscricaoAtual, atividadesComStatus] = await Promise.all([
      buscarInscricaoCompleta(edicaoId, usuarioId),
      listarAtividadesParaInscricao(edicaoId, usuarioId),
    ]);
    const atividades = atividadesComStatus.filter((atividade) => !atividade.statusInscricaoAtual);
    return { jaInscritoNaEdicao: true, inscricaoAtual, atividades };
  }

  const atividades = await listarAtividadesParaInscricao(edicaoId, usuarioId);
  return { jaInscritoNaEdicao: false, atividades };
}

// Sobreposição parcial conta como conflito; um horário que termina exatamente
// quando o outro começa não conta (toque de ponta-a-ponta é permitido).
// Mesma lógica espelhada em frontend/lib/inscricao.js#haSobreposicao (só
// para feedback imediato no client) — manter sincronizado se mudar; esta
// função aqui é a autoridade real.
function haSobreposicao(a, b) {
  return a.inicioAtividade < b.fimAtividade && b.inicioAtividade < a.fimAtividade;
}

// `jaInscritas` não são comparadas entre si: se a organização mudou o horário de
// uma delas e criou um conflito, isso não impede a pessoa de escolher outras.
function validarSemConflitos(novas, jaInscritas = []) {
  const atividades = [...novas, ...jaInscritas];
  for (let i = 0; i < novas.length; i += 1) {
    for (let j = i + 1; j < atividades.length; j += 1) {
      if (haSobreposicao(atividades[i], atividades[j])) {
        throw new ErroHttp(
          409,
          `As atividades "${atividades[i].nome}" e "${atividades[j].nome}" têm horários conflitantes.`
        );
      }
    }
  }
}

// `adaptacao` ({ precisaAdaptacao, adaptacoesNecessarias }) só é gravada ao
// criar a inscrição geral — alterar depois é atualizarAdaptacao.
async function finalizarInscricao({ usuarioId, edicaoId, atividadeIds, adaptacao }) {
  const jaEstavaInscrito = Boolean(await buscarInscricaoEdicao(usuarioId, edicaoId));

  const atividadesSelecionadas =
    atividadeIds.length > 0
      ? await prisma.atividade.findMany({
          where: { id: { in: atividadeIds }, edicaoId, exigeInscricao: true },
        })
      : [];

  if (atividadesSelecionadas.length !== atividadeIds.length) {
    throw new ErroHttp(400, "Uma ou mais atividades selecionadas são inválidas.");
  }

  if (jaEstavaInscrito && atividadesSelecionadas.length > 0) {
    const inscricoesExistentes = await prisma.inscricaoAtividade.findMany({
      where: { usuarioId, atividadeId: { in: atividadeIds } },
      include: { atividade: { select: { nome: true } } },
    });
    if (inscricoesExistentes.length > 0) {
      throw new ErroHttp(
        409,
        `Você já está inscrito(a) na atividade "${inscricoesExistentes[0].atividade.nome}".`
      );
    }
  }

  let atividadesJaInscritas = [];
  if (jaEstavaInscrito) {
    const inscricoesAnteriores = await prisma.inscricaoAtividade.findMany({
      where: { usuarioId, atividade: { edicaoId } },
      include: { atividade: true },
    });
    atividadesJaInscritas = inscricoesAnteriores.map((inscricao) => inscricao.atividade);
  }

  validarSemConflitos(atividadesSelecionadas, atividadesJaInscritas);

  const idsCriadosAgora = await prisma.$transaction(async (tx) => {
    await tx.inscricaoEdicao.upsert({
      where: { usuarioId_edicaoId: { usuarioId, edicaoId } },
      update: {},
      create: { usuarioId, edicaoId, ...(adaptacao || {}) },
    });

    const criados = [];
    for (const atividade of atividadesSelecionadas) {
      const status = await statusParaNovaInscricao(tx, atividade);

      const inscricaoAtividade = await tx.inscricaoAtividade.create({
        data: { usuarioId, atividadeId: atividade.id, status },
      });
      criados.push(inscricaoAtividade.id);
    }

    return criados;
  });

  const { inscricaoEdicao, inscricoesAtividade } = await buscarInscricaoCompleta(edicaoId, usuarioId);
  return { inscricaoEdicao, inscricoesAtividade, novas: idsCriadosAgora, jaEstavaInscrito };
}

// Vaga livre → CONFIRMADA; lotada → LISTA_ESPERA. Chamado dentro da
// transação que cria a inscrição (também pelo credenciamento).
async function statusParaNovaInscricao(tx, atividade) {
  if (atividade.semLimiteVagas) return "CONFIRMADA";
  const confirmadas = await tx.inscricaoAtividade.count({
    where: { atividadeId: atividade.id, status: "CONFIRMADA" },
  });
  return confirmadas < atividade.vagas ? "CONFIRMADA" : "LISTA_ESPERA";
}

// Remove a inscrição em atividade e, se ela estava CONFIRMADA, promove
// automaticamente a mais antiga da lista de espera (se houver) — reaproveitado
// tanto pelo cancelamento self-service (público e da área do participante)
// quanto pelo admin, para que o comportamento nunca fique assimétrico.
async function promoverAoCancelar(tx, inscricaoAtividadeId) {
  const inscricao = await tx.inscricaoAtividade.findUnique({ where: { id: inscricaoAtividadeId } });
  if (!inscricao) throw new ErroHttp(404, "Inscrição em atividade não encontrada.");

  await tx.inscricaoAtividade.delete({ where: { id: inscricaoAtividadeId } });

  let promovida = null;
  if (inscricao.status === "CONFIRMADA") {
    const proxima = await tx.inscricaoAtividade.findFirst({
      where: { atividadeId: inscricao.atividadeId, status: "LISTA_ESPERA" },
      orderBy: { createdAt: "asc" },
    });
    if (proxima) {
      promovida = await tx.inscricaoAtividade.update({
        where: { id: proxima.id },
        data: { status: "CONFIRMADA" },
      });
    }
  }

  return { removida: inscricao, promovida };
}

async function cancelarInscricaoAtividadeComPromocao(inscricaoAtividadeId) {
  const resultado = await prisma.$transaction((tx) => promoverAoCancelar(tx, inscricaoAtividadeId));
  // Quem é chamado da fila precisa saber: o aviso sai depois do commit.
  if (resultado.promovida) promocaoListaEspera.avisar([resultado.promovida.id]);
  return resultado;
}

// Exclusão em lote do admin: tudo ou nada numa transação, promovendo a lista
// de espera como no cancelamento individual. As de lista de espera saem
// primeiro pra não promover alguém que também está sendo excluído. Devolve os
// ids promovidos, pro painel atualizar o status sem recarregar a lista inteira.
async function cancelarInscricoesAtividadeComPromocao(ids) {
  const resultado = await prisma.$transaction(
    async (tx) => {
      const inscricoes = await tx.inscricaoAtividade.findMany({
        where: { id: { in: ids } },
        select: { id: true, status: true },
      });
      const emOrdem = [...inscricoes].sort(
        (a, b) => (a.status === "LISTA_ESPERA" ? 0 : 1) - (b.status === "LISTA_ESPERA" ? 0 : 1)
      );

      const promovidas = [];
      for (const inscricao of emOrdem) {
        const { promovida } = await promoverAoCancelar(tx, inscricao.id);
        if (promovida) promovidas.push(promovida.id);
      }
      return { excluidas: inscricoes.length, promovidas };
    },
    { timeout: 60000 }
  );
  promocaoListaEspera.avisar(resultado.promovidas);
  return resultado;
}

// Cancela a inscrição geral do usuário numa edição e todas as inscrições em
// atividades dela, promovendo a lista de espera de cada atividade cancelada.
async function cancelarInscricaoEdicaoComPromocao(usuarioId, edicaoId) {
  const promovidas = [];
  await prisma.$transaction(async (tx) => {
    const inscricoesAtividade = await tx.inscricaoAtividade.findMany({
      where: { usuarioId, atividade: { edicaoId } },
    });

    for (const inscricao of inscricoesAtividade) {
      const { promovida } = await promoverAoCancelar(tx, inscricao.id);
      if (promovida) promovidas.push(promovida.id);
    }

    await tx.inscricaoEdicao.delete({ where: { usuarioId_edicaoId: { usuarioId, edicaoId } } });
  });
  promocaoListaEspera.avisar(promovidas);
}

async function cancelarInscricaoAtividade(usuarioId, inscricaoAtividadeId) {
  const inscricaoAtividade = await prisma.inscricaoAtividade.findUnique({
    where: { id: inscricaoAtividadeId },
  });

  if (!inscricaoAtividade || inscricaoAtividade.usuarioId !== usuarioId) {
    throw new ErroHttp(404, "Inscrição em atividade não encontrada.");
  }
  // Presença registrada é comprovante (base do certificado) — só a equipe desfaz.
  if (inscricaoAtividade.presencaEm) {
    throw new ErroHttp(409, "Sua presença nesta atividade já foi registrada. Para cancelar, fale com a equipe do evento.");
  }

  await cancelarInscricaoAtividadeComPromocao(inscricaoAtividadeId);
}

module.exports = {
  statusParaNovaInscricao,
  promoverAoCancelar,
  buscarInscricaoEdicao,
  buscarInscricaoCompleta,
  buscarEstadoInscricao,
  listarAtividadesParaInscricao,
  haSobreposicao,
  validarSemConflitos,
  finalizarInscricao,
  cancelarInscricaoAtividade,
  cancelarInscricaoAtividadeComPromocao,
  cancelarInscricoesAtividadeComPromocao,
  cancelarInscricaoEdicaoComPromocao,
};

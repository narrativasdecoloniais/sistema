const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const atividadesService = require("./atividades.service");
const emailService = require("./email.service");
const emailTransferenciaInscricao = require("./emailTransferenciaInscricao.service");
const { haSobreposicao } = require("./inscricoes.service");
const promocaoListaEspera = require("./promocaoListaEspera.service");

const INTERVALO_EMAIL_MS = 600;
const ordemStatus = (inscricao) => (inscricao.status === "CONFIRMADA" ? 0 : 1);

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// `inscricaoIds` presente = transferência parcial: só as inscrições escolhidas
// saem da origem (caso típico: dividir uma turma cheia em duas no mesmo
// horário). Ausente = todos os inscritos da atividade.
async function carregar(db, edicaoId, origemId, destinoId, inscricaoIds) {
  if (origemId === destinoId) throw new ErroHttp(400, "Escolha uma atividade de destino diferente da origem.");

  const [origem, destino] = await Promise.all([
    db.atividade.findFirst({ where: { id: origemId, edicaoId } }),
    db.atividade.findFirst({ where: { id: destinoId, edicaoId } }),
  ]);
  if (!origem) throw new ErroHttp(404, "Atividade não encontrada.");
  if (!destino) throw new ErroHttp(404, "Atividade de destino não encontrada nesta edição.");
  if (!destino.exigeInscricao) throw new ErroHttp(409, "A atividade de destino não exige inscrição.");

  const todas = await db.inscricaoAtividade.findMany({
    where: { atividadeId: origemId },
    include: { usuario: { select: { id: true, nome: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });

  // Só aceita ids que estão nesta atividade — qualquer id de fora (ou
  // inexistente) derruba a operação inteira, em vez de mover parte em silêncio.
  let inscricoes = todas;
  if (inscricaoIds) {
    const escolhidas = new Set(inscricaoIds);
    inscricoes = todas.filter((inscricao) => escolhidas.has(inscricao.id));
    if (inscricoes.length !== escolhidas.size) {
      throw new ErroHttp(404, "Uma ou mais inscrições selecionadas não estão nesta atividade.");
    }
  }

  const usuarioIds = inscricoes.map((inscricao) => inscricao.usuarioId);

  const [noDestino, confirmadasDestino, esperaDestino, outras] = await Promise.all([
    db.inscricaoAtividade.findMany({
      where: { atividadeId: destinoId, usuarioId: { in: usuarioIds } },
      select: { usuarioId: true, presencaEm: true },
    }),
    db.inscricaoAtividade.count({ where: { atividadeId: destinoId, status: "CONFIRMADA" } }),
    db.inscricaoAtividade.findMany({
      where: { atividadeId: destinoId, status: "LISTA_ESPERA" },
      select: { id: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    db.inscricaoAtividade.findMany({
      where: { usuarioId: { in: usuarioIds }, atividadeId: { notIn: [origemId, destinoId] }, atividade: { edicaoId } },
      select: { usuarioId: true, atividade: { select: { inicioAtividade: true, fimAtividade: true } } },
    }),
  ]);

  return {
    origem,
    destino,
    inscricoes,
    todas,
    parcial: Boolean(inscricaoIds),
    noDestino,
    confirmadasDestino,
    esperaDestino,
    outras,
  };
}

function resumir({ origem, destino, inscricoes, todas, parcial, noDestino, confirmadasDestino, esperaDestino, outras }) {
  const usuariosNoDestino = new Set(noDestino.map((item) => item.usuarioId));
  const aMover = inscricoes.filter((inscricao) => !usuariosNoDestino.has(inscricao.usuarioId));
  const confirmadasAMover = aMover.filter((inscricao) => inscricao.status === "CONFIRMADA").length;

  const vagasLivres = destino.semLimiteVagas ? null : Math.max(0, destino.vagas - confirmadasDestino);
  const excedente = vagasLivres === null ? 0 : Math.max(0, confirmadasAMover - vagasLivres);

  // Fila do destino depois da mudança: quem chega em lista de espera mais quem
  // já esperava lá, por ordem de inscrição. As vagas que sobrarem depois dos
  // confirmados são preenchidas nessa ordem.
  const vagasAposConfirmadas = vagasLivres === null ? null : Math.max(0, vagasLivres - confirmadasAMover);
  const fila = [
    ...aMover
      .filter((inscricao) => inscricao.status === "LISTA_ESPERA")
      .map((inscricao) => ({ createdAt: inscricao.createdAt, transferida: true })),
    ...esperaDestino.map((inscricao) => ({ createdAt: inscricao.createdAt, transferida: false })),
  ].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const quantosChamados =
    vagasAposConfirmadas === null ? fila.length : Math.min(vagasAposConfirmadas, fila.length);
  const chamados = fila.slice(0, quantosChamados);
  const esperaViraConfirmada = chamados.filter((item) => item.transferida).length;

  const comConflito = new Set(
    outras.filter((outra) => haSobreposicao(outra.atividade, destino)).map((outra) => outra.usuarioId)
  );

  // O que fica na origem depois da transferência e quantos da lista de espera
  // dela caberiam nas vagas liberadas (só acontece com `promoverListaEspera`).
  const saindo = new Set(inscricoes.map((inscricao) => inscricao.id));
  const restantes = todas.filter((inscricao) => !saindo.has(inscricao.id));
  const confirmadasNaOrigem = restantes.filter((inscricao) => inscricao.status === "CONFIRMADA").length;
  const esperaNaOrigem = restantes.length - confirmadasNaOrigem;
  const vagasLivresOrigem = origem.semLimiteVagas ? null : Math.max(0, origem.vagas - confirmadasNaOrigem);
  const promoveriaNaOrigem = vagasLivresOrigem === null ? 0 : Math.min(vagasLivresOrigem, esperaNaOrigem);

  return {
    parcial,
    total: inscricoes.length,
    totalOrigem: todas.length,
    aMover,
    confirmadasAMover,
    listaEsperaAMover: aMover.length - confirmadasAMover,
    jaNoDestino: inscricoes.length - aMover.length,
    comPresenca: inscricoes.filter((inscricao) => inscricao.presencaEm).length,
    comConflito: inscricoes.filter((inscricao) => comConflito.has(inscricao.usuarioId)).length,
    destinoSemLimite: destino.semLimiteVagas,
    vagasDestino: destino.semLimiteVagas ? null : destino.vagas,
    vagasLivres,
    excedente,
    esperaNoDestino: esperaDestino.length,
    esperaViraConfirmada,
    jaEsperavamChamados: quantosChamados - esperaViraConfirmada,
    restamNaOrigem: restantes.length,
    confirmadasNaOrigem,
    esperaNaOrigem,
    promoveriaNaOrigem,
  };
}

async function previa(edicaoId, origemId, destinoId, inscricaoIds) {
  const dados = await carregar(prisma, edicaoId, origemId, destinoId, inscricaoIds);
  const { aMover, ...resumo } = resumir(dados);
  return {
    origem: { id: dados.origem.id, nome: dados.origem.nome },
    destino: { id: dados.destino.id, nome: dados.destino.nome },
    ...resumo,
  };
}

// Leva as inscrições da origem para o destino numa única transação (tudo ou
// nada) e, opcionalmente, exclui a origem. Preserva a ordem da fila
// (createdAt) e a presença já registrada. Quem já está no destino só sai da
// origem. Se o total de confirmados passa das vagas, `ignorarLimite`
// (obrigatório nesse caso) decide: true mantém todos confirmados; false manda
// o excedente — os últimos da fila — para a lista de espera.
// Com `inscricaoIds`, move só essas inscrições (dividir turma); nesse caso
// `promoverListaEspera` decide se a lista de espera da origem é chamada para
// as vagas que ficaram livres.
async function transferir(
  edicaoId,
  origemId,
  destinoId,
  { inscricaoIds, ignorarLimite, avisarPorEmail = true, excluirOrigem = false, promoverListaEspera = false }
) {
  if (inscricaoIds && excluirOrigem) {
    throw new ErroHttp(400, "A transferência parcial não exclui a atividade de origem.");
  }

  const dados = await carregar(prisma, edicaoId, origemId, destinoId, inscricaoIds);
  const resumo = resumir(dados);

  if (resumo.excedente > 0 && typeof ignorarLimite !== "boolean") {
    throw new ErroHttp(400, "Informe se o limite de vagas do destino deve ser ignorado.");
  }
  if (excluirOrigem) await atividadesService.validarExclusao(prisma, origemId, { ignorarInscricoes: true });

  const { origem, destino } = dados;
  const presencaPorUsuarioNoDestino = new Map(dados.noDestino.map((item) => [item.usuarioId, item.presencaEm]));

  const resultado = await prisma.$transaction(
    async (tx) => {
      let confirmadasDestino = await tx.inscricaoAtividade.count({
        where: { atividadeId: destinoId, status: "CONFIRMADA" },
      });
      const movidas = [];
      const removidas = [];

      // Confirmadas primeiro (fila por createdAt) — o excedente, se não
      // ignorar o limite, cai nas últimas.
      const emOrdem = [...dados.inscricoes].sort((a, b) => ordemStatus(a) - ordemStatus(b));
      for (const inscricao of emOrdem) {
        if (presencaPorUsuarioNoDestino.has(inscricao.usuarioId)) {
          // Já inscrito no destino: só sai da origem, levando a presença se o
          // destino ainda não tinha.
          if (inscricao.presencaEm && !presencaPorUsuarioNoDestino.get(inscricao.usuarioId)) {
            await tx.inscricaoAtividade.update({
              where: { usuarioId_atividadeId: { usuarioId: inscricao.usuarioId, atividadeId: destinoId } },
              data: {
                presencaEm: inscricao.presencaEm,
                presencaOrigem: inscricao.presencaOrigem,
                presencaRegistradaPorId: inscricao.presencaRegistradaPorId,
              },
            });
          }
          await tx.inscricaoAtividade.delete({ where: { id: inscricao.id } });
          removidas.push(inscricao.id);
          continue;
        }

        let status = "LISTA_ESPERA";
        if (inscricao.status === "CONFIRMADA") {
          const cabe = destino.semLimiteVagas || ignorarLimite === true || confirmadasDestino < destino.vagas;
          if (cabe) {
            status = "CONFIRMADA";
            confirmadasDestino += 1;
          }
        }
        await tx.inscricaoAtividade.update({ where: { id: inscricao.id }, data: { atividadeId: destinoId, status } });
        movidas.push({ id: inscricao.id, usuario: inscricao.usuario, status });
      }

      // Refaz a fila do destino: as vagas que sobrarem depois dos confirmados
      // são preenchidas por ordem de inscrição, juntando quem acabou de chegar
      // em lista de espera com quem já esperava lá. Sem isso, abrir uma turma
      // nova para atender a lista de espera deixaria essas pessoas esperando de
      // novo, com a sala vazia.
      const promovidasNoDestino = await promocaoListaEspera.promoverNaAtividade(tx, destino);
      const chamadosNoDestino = new Set(promovidasNoDestino);
      for (const movida of movidas) {
        if (chamadosNoDestino.has(movida.id)) movida.status = "CONFIRMADA";
      }

      // Só na parcial: quem saiu liberou vaga na origem. Sem limite de vagas
      // não há vaga a liberar, então a lista de espera de lá (que só existe se
      // a organização colocou alguém nela à mão) fica como está.
      const promovidas =
        promoverListaEspera && dados.parcial && !origem.semLimiteVagas
          ? await promocaoListaEspera.promoverNaAtividade(tx, origem)
          : [];

      if (excluirOrigem) {
        await atividadesService.validarExclusao(tx, origemId);
        await tx.atividade.delete({ where: { id: origemId } });
      }

      return { movidas, removidas, promovidas, promovidasNoDestino };
    },
    { timeout: 120000 }
  );

  if (avisarPorEmail && resultado.movidas.length > 0) {
    enviarAvisos({ edicaoId, origem, destino, movidas: resultado.movidas, origemExcluida: excluirOrigem });
  }
  // Quem foi transferido já é avisado pelo e-mail de transferência, que leva o
  // status final. O aviso de promoção vai para quem não entrou na mudança: a
  // lista de espera chamada na origem e quem já esperava no destino.
  const idsMovidas = new Set(resultado.movidas.map((movida) => movida.id));
  const chamadosNoDestino = resultado.promovidasNoDestino.filter((id) => !idsMovidas.has(id));
  const promovidosAvisados = [...resultado.promovidas, ...chamadosNoDestino];
  if (avisarPorEmail) promocaoListaEspera.avisar(promovidosAvisados);

  return {
    transferidas: resultado.movidas.length,
    confirmadas: resultado.movidas.filter((item) => item.status === "CONFIRMADA").length,
    listaEspera: resultado.movidas.filter((item) => item.status === "LISTA_ESPERA").length,
    jaNoDestino: resultado.removidas.length,
    // Transferidos que chegaram em espera e foram confirmados pela fila refeita.
    esperaViraConfirmada: resultado.promovidasNoDestino.filter((id) => idsMovidas.has(id)).length,
    // Quem já esperava no destino e foi chamado junto.
    jaEsperavamChamados: chamadosNoDestino.length,
    movidas: resultado.movidas.map(({ id, status }) => ({ id, status })),
    removidas: resultado.removidas,
    promovidas: resultado.promovidas,
    destino: { id: destino.id, nome: destino.nome },
    origemExcluida: excluirOrigem,
    emailsEmFila: avisarPorEmail ? resultado.movidas.length + promovidosAvisados.length : 0,
  };
}

// Em segundo plano, sequencial (~600 ms entre envios, por causa do limite do
// Resend). Falha de um e-mail não desfaz a transferência: fica no log.
function enviarAvisos({ edicaoId, origem, destino, movidas, origemExcluida }) {
  (async () => {
    for (const { usuario, status } of movidas) {
      try {
        const { assunto, html } = emailTransferenciaInscricao.renderizar({
          nome: usuario.nome,
          edicaoId,
          origem,
          destino,
          status,
          origemExcluida,
        });
        await emailService.enviarEmail({ para: usuario.email, assunto, html });
      } catch (erro) {
        console.error(`Falha ao avisar ${usuario.id} da transferência de inscrição:`, erro.message);
      }
      await esperar(INTERVALO_EMAIL_MS);
    }
  })();
}

module.exports = { previa, transferir };

const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const atividadesService = require("./atividades.service");
const emailService = require("./email.service");
const emailTransferenciaInscricao = require("./emailTransferenciaInscricao.service");
const { haSobreposicao } = require("./inscricoes.service");

const INTERVALO_EMAIL_MS = 600;
const ordemStatus = (inscricao) => (inscricao.status === "CONFIRMADA" ? 0 : 1);

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function carregar(db, edicaoId, origemId, destinoId) {
  if (origemId === destinoId) throw new ErroHttp(400, "Escolha uma atividade de destino diferente da origem.");

  const [origem, destino] = await Promise.all([
    db.atividade.findFirst({ where: { id: origemId, edicaoId } }),
    db.atividade.findFirst({ where: { id: destinoId, edicaoId } }),
  ]);
  if (!origem) throw new ErroHttp(404, "Atividade não encontrada.");
  if (!destino) throw new ErroHttp(404, "Atividade de destino não encontrada nesta edição.");
  if (!destino.exigeInscricao) throw new ErroHttp(409, "A atividade de destino não exige inscrição.");

  const inscricoes = await db.inscricaoAtividade.findMany({
    where: { atividadeId: origemId },
    include: { usuario: { select: { id: true, nome: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  const usuarioIds = inscricoes.map((inscricao) => inscricao.usuarioId);

  const [noDestino, confirmadasDestino, outras] = await Promise.all([
    db.inscricaoAtividade.findMany({
      where: { atividadeId: destinoId, usuarioId: { in: usuarioIds } },
      select: { usuarioId: true, presencaEm: true },
    }),
    db.inscricaoAtividade.count({ where: { atividadeId: destinoId, status: "CONFIRMADA" } }),
    db.inscricaoAtividade.findMany({
      where: { usuarioId: { in: usuarioIds }, atividadeId: { notIn: [origemId, destinoId] }, atividade: { edicaoId } },
      select: { usuarioId: true, atividade: { select: { inicioAtividade: true, fimAtividade: true } } },
    }),
  ]);

  return { origem, destino, inscricoes, noDestino, confirmadasDestino, outras };
}

function resumir({ destino, inscricoes, noDestino, confirmadasDestino, outras }) {
  const usuariosNoDestino = new Set(noDestino.map((item) => item.usuarioId));
  const aMover = inscricoes.filter((inscricao) => !usuariosNoDestino.has(inscricao.usuarioId));
  const confirmadasAMover = aMover.filter((inscricao) => inscricao.status === "CONFIRMADA").length;

  const vagasLivres = destino.semLimiteVagas ? null : Math.max(0, destino.vagas - confirmadasDestino);
  const excedente = vagasLivres === null ? 0 : Math.max(0, confirmadasAMover - vagasLivres);

  const comConflito = new Set(
    outras.filter((outra) => haSobreposicao(outra.atividade, destino)).map((outra) => outra.usuarioId)
  );

  return {
    total: inscricoes.length,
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
  };
}

async function previa(edicaoId, origemId, destinoId) {
  const dados = await carregar(prisma, edicaoId, origemId, destinoId);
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
async function transferir(edicaoId, origemId, destinoId, { ignorarLimite, avisarPorEmail = true, excluirOrigem = false }) {
  const dados = await carregar(prisma, edicaoId, origemId, destinoId);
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
      let jaNoDestino = 0;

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
          jaNoDestino += 1;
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
        movidas.push({ usuario: inscricao.usuario, status });
      }

      if (excluirOrigem) {
        await atividadesService.validarExclusao(tx, origemId);
        await tx.atividade.delete({ where: { id: origemId } });
      }

      return { movidas, jaNoDestino };
    },
    { timeout: 120000 }
  );

  if (avisarPorEmail && resultado.movidas.length > 0) {
    enviarAvisos({ edicaoId, origem, destino, movidas: resultado.movidas, origemExcluida: excluirOrigem });
  }

  return {
    transferidas: resultado.movidas.length,
    confirmadas: resultado.movidas.filter((item) => item.status === "CONFIRMADA").length,
    listaEspera: resultado.movidas.filter((item) => item.status === "LISTA_ESPERA").length,
    jaNoDestino: resultado.jaNoDestino,
    origemExcluida: excluirOrigem,
    emailsEmFila: avisarPorEmail ? resultado.movidas.length : 0,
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

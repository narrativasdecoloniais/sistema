const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const emailService = require("./email.service");
const emailMudanca = require("./emailMudancaAtividade.service");
const { haSobreposicao } = require("./inscricoes.service");

const INTERVALO_EMAIL_MS = 600;

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Inscritos da atividade (confirmados e lista de espera), cada um com as outras
// inscrições dele que coincidem com o horário atual dela.
async function carregar(edicaoId, atividadeId) {
  const atividade = await prisma.atividade.findFirst({ where: { id: atividadeId, edicaoId } });
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");

  const inscricoes = await prisma.inscricaoAtividade.findMany({
    where: { atividadeId },
    include: { usuario: { select: { id: true, nome: true, email: true } } },
  });

  const outras = await prisma.inscricaoAtividade.findMany({
    where: {
      usuarioId: { in: inscricoes.map((inscricao) => inscricao.usuarioId) },
      atividadeId: { not: atividadeId },
      atividade: { edicaoId },
    },
    include: { atividade: { select: { nome: true, local: true, inicioAtividade: true, fimAtividade: true } } },
  });

  const destinatarios = inscricoes.map((inscricao) => ({
    ...inscricao,
    conflitos: outras.filter(
      (outra) => outra.usuarioId === inscricao.usuarioId && haSobreposicao(atividade, outra.atividade)
    ),
  }));

  return { atividade, destinatarios };
}

async function resumo(edicaoId, atividadeId) {
  const { destinatarios } = await carregar(edicaoId, atividadeId);
  return {
    confirmadas: destinatarios.filter((item) => item.status === "CONFIRMADA").length,
    emEspera: destinatarios.filter((item) => item.status === "LISTA_ESPERA").length,
    comConflito: destinatarios.filter((item) => item.conflitos.length > 0).length,
  };
}

// Envia em segundo plano, sequencialmente (limite do Resend). A fila vive só em
// memória: o que faltar num restart se perde.
async function enviar(edicaoId, atividadeId, { anterior, observacao }) {
  const { atividade, destinatarios } = await carregar(edicaoId, atividadeId);
  const mudou = emailMudanca.oQueMudou(anterior, atividade);
  if (!mudou.horario && !mudou.local) {
    throw new ErroHttp(400, "O horário e o local desta atividade não mudaram.");
  }

  (async () => {
    for (const destinatario of destinatarios) {
      try {
        const { assunto, html } = emailMudanca.renderizar({
          nome: destinatario.usuario.nome,
          status: destinatario.status,
          edicaoId,
          atividade,
          anterior,
          conflitos: destinatario.conflitos,
          observacao,
        });
        await emailService.enviarEmail({ para: destinatario.usuario.email, assunto, html });
      } catch (erro) {
        console.error(`Falha ao avisar ${destinatario.usuario.id} da mudança na atividade:`, erro.message);
      }
      await esperar(INTERVALO_EMAIL_MS);
    }
  })();

  return { emailsEmFila: destinatarios.length };
}

module.exports = { resumo, enviar };

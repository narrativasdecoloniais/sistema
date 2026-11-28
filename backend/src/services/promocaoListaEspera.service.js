const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const emailService = require("./email.service");
const emailPromocao = require("./emailPromocaoListaEspera.service");

const INTERVALO_EMAIL_MS = 600;

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Quantas pessoas da lista de espera cabem nas vagas livres agora.
async function resumo(db, atividade) {
  const [confirmadas, emEspera] = await Promise.all([
    db.inscricaoAtividade.count({ where: { atividadeId: atividade.id, status: "CONFIRMADA" } }),
    db.inscricaoAtividade.count({ where: { atividadeId: atividade.id, status: "LISTA_ESPERA" } }),
  ]);
  const vagasLivres = atividade.semLimiteVagas ? null : Math.max(0, atividade.vagas - confirmadas);
  const cabem = vagasLivres === null ? emEspera : Math.min(vagasLivres, emEspera);
  return {
    semLimiteVagas: atividade.semLimiteVagas,
    vagas: atividade.semLimiteVagas ? null : atividade.vagas,
    confirmadas,
    emEspera,
    vagasLivres,
    cabem,
  };
}

async function resumoDaAtividade(edicaoId, atividadeId) {
  const atividade = await prisma.atividade.findFirst({ where: { id: atividadeId, edicaoId } });
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  if (!atividade.exigeInscricao) {
    return { semLimiteVagas: false, vagas: null, confirmadas: 0, emEspera: 0, vagasLivres: 0, cabem: 0 };
  }
  return { atividade: { id: atividade.id, nome: atividade.nome }, ...(await resumo(prisma, atividade)) };
}

// Promove os primeiros da fila (ordem de inscrição) até o limite de vagas, ou
// até `quantidade`, o que for menor. Roda dentro da transação de quem chamou.
// `ignorarLimite` confirma todos os escolhidos mesmo sem vaga.
async function promoverNaAtividade(tx, atividade, { quantidade, ignorarLimite = false } = {}) {
  let teto;
  if (ignorarLimite) {
    teto = quantidade ?? Number.MAX_SAFE_INTEGER;
  } else {
    const { cabem } = await resumo(tx, atividade);
    teto = quantidade === undefined ? cabem : Math.min(cabem, quantidade);
  }
  if (teto <= 0) return [];

  const proximas = await tx.inscricaoAtividade.findMany({
    where: { atividadeId: atividade.id, status: "LISTA_ESPERA" },
    orderBy: { createdAt: "asc" },
    take: teto,
    select: { id: true },
  });
  if (proximas.length === 0) return [];

  const ids = proximas.map((proxima) => proxima.id);
  await tx.inscricaoAtividade.updateMany({ where: { id: { in: ids } }, data: { status: "CONFIRMADA" } });
  return ids;
}

// Promoção pedida pela organização ao abrir vagas numa atividade.
async function promoverDaAtividade(edicaoId, atividadeId, { quantidade, avisarPorEmail = true }) {
  const atividade = await prisma.atividade.findFirst({ where: { id: atividadeId, edicaoId } });
  if (!atividade) throw new ErroHttp(404, "Atividade não encontrada.");
  if (!atividade.exigeInscricao) throw new ErroHttp(409, "Esta atividade não exige inscrição.");

  const promovidas = await prisma.$transaction((tx) => promoverNaAtividade(tx, atividade, { quantidade }));
  if (avisarPorEmail) avisar(promovidas);

  return { promovidas, total: promovidas.length, emailsEmFila: avisarPorEmail ? promovidas.length : 0 };
}

// Avisa, em segundo plano e sequencialmente (~600 ms entre envios, por causa
// do limite do Resend), quem acabou de sair da lista de espera. Falha de
// e-mail nunca desfaz a promoção: fica no log. Chamar sempre DEPOIS do commit.
function avisar(ids) {
  if (!ids || ids.length === 0) return;
  (async () => {
    let inscricoes = [];
    try {
      inscricoes = await prisma.inscricaoAtividade.findMany({
        where: { id: { in: ids }, status: "CONFIRMADA" },
        include: {
          usuario: { select: { id: true, nome: true, email: true } },
          atividade: {
            select: { nome: true, local: true, inicioAtividade: true, fimAtividade: true, edicaoId: true },
          },
        },
      });
    } catch (erro) {
      console.error("Falha ao carregar promoções da lista de espera para aviso:", erro.message);
      return;
    }

    for (const inscricao of inscricoes) {
      try {
        const { assunto, html } = emailPromocao.renderizar({
          nome: inscricao.usuario.nome,
          edicaoId: inscricao.atividade.edicaoId,
          atividade: inscricao.atividade,
        });
        await emailService.enviarEmail({ para: inscricao.usuario.email, assunto, html });
      } catch (erro) {
        console.error(`Falha ao avisar ${inscricao.usuario.id} da saída da lista de espera:`, erro.message);
      }
      await esperar(INTERVALO_EMAIL_MS);
    }
  })();
}

module.exports = { resumo, resumoDaAtividade, promoverNaAtividade, promoverDaAtividade, avisar };

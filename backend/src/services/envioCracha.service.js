const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const { qrPngBuffer } = require("../utils/qrPng");
const emailService = require("./email.service");
const emailCrachaService = require("./emailCracha.service");
const agendaParticipanteService = require("./agendaParticipante.service");
const credenciamentoService = require("./credenciamento.service");

// Envio em massa do crachá virtual (QR code) + agenda do participante, pedido
// pela organização na tela de Credenciamento. Pensado para a véspera do evento:
// o QR vai como imagem inline (cid), então funciona offline no celular de quem
// está na fila de credenciamento.
//
// A fila é o próprio banco — "solicitado e ainda sem enviadoEm" —, então ela
// sobrevive a um restart e "Retomar" continua de onde parou. Um envio por
// edição ao mesmo tempo (lock em memória; processo único no Railway).
//
// Atenção: esta fila não conhece as outras (e-mails em massa, resultado,
// apresentação). Rodando junto, as três podem levar o Resend a 429 — aí o laço
// pausa e o resto fica pendente para "Retomar".
const INTERVALO_ENVIO_MS = 600;
const enviosEmAndamento = new Set();

const CAMPOS_USUARIO = {
  id: true,
  nome: true,
  email: true,
  cpf: true,
  documentoEstrangeiro: true,
  pais: true,
  tokenCracha: true,
};

// Conta anonimizada ou desativada não recebe nada.
const FILTRO_CONTA_VALIDA = { ativo: true, anonimizadoEm: null };

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function buscarEdicao(edicaoId) {
  const edicao = await prisma.edicao.findUnique({ where: { id: edicaoId } });
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
  return edicao;
}

// --- Situação (tabela e contadores do admin) ---

async function situacao(edicaoId) {
  await buscarEdicao(edicaoId);
  const inscricoes = await prisma.inscricaoEdicao.findMany({
    where: { edicaoId, usuario: FILTRO_CONTA_VALIDA },
    select: {
      id: true,
      usuarioId: true,
      emailCrachaSolicitadoEm: true,
      emailCrachaEnviadoEm: true,
      emailCrachaErro: true,
      usuario: { select: { id: true, nome: true, email: true } },
    },
    orderBy: { usuario: { nome: "asc" } },
  });

  const linhas = inscricoes.map((inscricao) => ({
    id: inscricao.id,
    usuarioId: inscricao.usuarioId,
    nome: inscricao.usuario.nome,
    email: inscricao.usuario.email,
    solicitadoEm: inscricao.emailCrachaSolicitadoEm,
    enviadoEm: inscricao.emailCrachaEnviadoEm,
    erro: inscricao.emailCrachaErro,
  }));

  const enviados = linhas.filter((linha) => linha.enviadoEm).length;
  const comErro = linhas.filter((linha) => !linha.enviadoEm && linha.erro).length;
  const pendentes = linhas.filter((linha) => linha.solicitadoEm && !linha.enviadoEm).length;

  return {
    contadores: {
      inscritos: linhas.length,
      enviados,
      comErro,
      pendentes,
      naoSolicitados: linhas.filter((linha) => !linha.solicitadoEm && !linha.enviadoEm).length,
    },
    enviando: enviosEmAndamento.has(edicaoId),
    linhas,
  };
}

// --- Solicitação ---

// `usuarioIds` vazio/ausente = todos os inscritos da edição. Sem `reenviar`,
// quem já recebeu fica de fora.
async function solicitar(edicaoId, { usuarioIds, reenviar = false } = {}) {
  await buscarEdicao(edicaoId);
  if (enviosEmAndamento.has(edicaoId)) {
    throw new ErroHttp(409, "Já há um envio de crachás em andamento nesta edição.");
  }

  const where = {
    edicaoId,
    usuario: FILTRO_CONTA_VALIDA,
    ...(usuarioIds?.length ? { usuarioId: { in: usuarioIds } } : {}),
    ...(reenviar ? {} : { emailCrachaEnviadoEm: null }),
  };

  const { count } = await prisma.inscricaoEdicao.updateMany({
    where,
    data: {
      emailCrachaSolicitadoEm: new Date(),
      ...(reenviar ? { emailCrachaEnviadoEm: null, emailCrachaErro: null } : {}),
    },
  });

  if (count === 0) {
    throw new ErroHttp(
      409,
      usuarioIds?.length
        ? "Essas pessoas já receberam o crachá por e-mail. Marque \"reenviar\" para mandar de novo."
        : "Todos os inscritos já receberam o crachá por e-mail."
    );
  }

  iniciarEmSegundoPlano(edicaoId);
  return { total: count };
}

async function retomar(edicaoId) {
  await buscarEdicao(edicaoId);
  if (enviosEmAndamento.has(edicaoId)) throw new ErroHttp(409, "Este envio já está em andamento.");
  const pendentes = await prisma.inscricaoEdicao.count({
    where: { edicaoId, emailCrachaSolicitadoEm: { not: null }, emailCrachaEnviadoEm: null, usuario: FILTRO_CONTA_VALIDA },
  });
  if (pendentes === 0) throw new ErroHttp(409, "Não há envio pendente nesta edição.");
  iniciarEmSegundoPlano(edicaoId);
  return { pendentes };
}

function iniciarEmSegundoPlano(edicaoId) {
  enviarPendentes(edicaoId).catch((erro) => {
    console.error(`[envio-cracha] Falha no envio da edição ${edicaoId}:`, erro);
  });
}

// --- Worker ---

async function enviarPendentes(edicaoId) {
  if (enviosEmAndamento.has(edicaoId)) return;
  enviosEmAndamento.add(edicaoId);

  try {
    const edicao = await prisma.edicao.findUnique({ where: { id: edicaoId } });
    if (!edicao) return;

    const pendentes = await prisma.inscricaoEdicao.findMany({
      where: {
        edicaoId,
        emailCrachaSolicitadoEm: { not: null },
        emailCrachaEnviadoEm: null,
        usuario: FILTRO_CONTA_VALIDA,
      },
      select: { id: true, usuarioId: true, usuario: { select: CAMPOS_USUARIO } },
      orderBy: { usuario: { nome: "asc" } },
    });
    if (pendentes.length === 0) return;

    // Modelo lido uma vez por rodada: editar o texto no meio do envio não
    // muda o que já saiu nem o que falta desta rodada.
    const modelo = await emailCrachaService.buscarModelo(edicaoId);

    const usuarioIds = pendentes.map((inscricao) => inscricao.usuarioId);
    const [agendas, tokens] = await Promise.all([
      agendaParticipanteService.montarAgendasEmLote(usuarioIds, edicao),
      credenciamentoService.garantirTokensCracha(usuarioIds),
    ]);

    for (const inscricao of pendentes) {
      try {
        const token = tokens.get(inscricao.usuarioId);
        if (!token) throw new Error("Não foi possível gerar o crachá desta conta.");

        const { usuario } = inscricao;
        const valores = emailCrachaService.valoresPara(usuario, {
          edicao,
          documento: credenciamentoService.documentoMascarado(usuario),
        });
        const { assunto, html } = emailCrachaService.renderizar(modelo, valores, {
          agenda: agendas.get(inscricao.usuarioId) || { inscricoesAtividade: [], apresentacoes: [] },
        });

        await emailService.enviarEmail({
          para: usuario.email,
          assunto,
          html,
          anexos: [
            {
              nome: "cracha.png",
              conteudo: await qrPngBuffer(token),
              tipo: "image/png",
              cid: emailCrachaService.CID_QR,
            },
          ],
        });

        await prisma.inscricaoEdicao.update({
          where: { id: inscricao.id },
          data: { emailCrachaEnviadoEm: new Date(), emailCrachaErro: null },
        });
      } catch (erro) {
        console.error(`[envio-cracha] E-mail para ${inscricao.usuario.email} falhou:`, erro.message);
        await prisma.inscricaoEdicao.update({
          where: { id: inscricao.id },
          data: { emailCrachaErro: String(erro.message).slice(0, 500) },
        });
        // 429 do Resend (limite de taxa ou cota): para a rodada e deixa o
        // resto pendente para "Retomar".
        if (/\(429\)/.test(erro.message)) break;
      }
      await esperar(INTERVALO_ENVIO_MS);
    }
  } finally {
    enviosEmAndamento.delete(edicaoId);
  }
}

// --- Envio de teste (prévia real para quem está configurando) ---

async function enviarTeste(edicaoId, usuario) {
  const edicao = await buscarEdicao(edicaoId);
  const [modelo, token, agendaReal] = await Promise.all([
    emailCrachaService.buscarModelo(edicaoId),
    credenciamentoService.garantirTokenCracha(usuario.id),
    agendaParticipanteService.montarAgendaDeUm(usuario.id, edicao),
  ]);

  const temAgenda = agendaReal.inscricoesAtividade.length > 0 || agendaReal.apresentacoes.length > 0;
  const valores = emailCrachaService.valoresPara(usuario, {
    edicao,
    documento: credenciamentoService.documentoMascarado(usuario),
  });
  const { assunto, html } = emailCrachaService.renderizar(modelo, valores, {
    agenda: temAgenda ? agendaReal : emailCrachaService.agendaDeExemplo(),
  });

  await emailService.enviarEmail({
    para: usuario.email,
    assunto: `[Teste] ${assunto}`,
    html,
    anexos: [
      { nome: "cracha.png", conteudo: await qrPngBuffer(token), tipo: "image/png", cid: emailCrachaService.CID_QR },
    ],
  });

  return { agendaDeExemplo: !temAgenda };
}

module.exports = { situacao, solicitar, retomar, enviarPendentes, enviarTeste };

const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const { distanciaEmMetros } = require("../utils/distanciaGeografica");
const { hojeIngenuo } = require("../utils/horarioBrasilia");

// Lista de presença dos monitores: cada monitor SELECIONADO registra até 2
// entradas por dia, só dentro do raio do local definido pela coordenação
// (Edicao.latitude/longitude/raioPresencaMonitoria*). A distância é sempre
// calculada aqui — o cliente só manda as coordenadas lidas. A coordenação
// confere por monitor e dia (ConferenciaPresencaMonitoria); com a presença
// configurada, só dias validados contam para o certificado de monitor.

const MAX_ENTRADAS_POR_DIA = 2;
const CAMPOS_EDICAO = {
  id: true,
  dataInicio: true,
  dataFim: true,
  resultadoMonitoriaDivulgadoEm: true,
  latitudePresencaMonitoria: true,
  longitudePresencaMonitoria: true,
  raioPresencaMonitoriaM: true,
};

function presencaConfigurada(edicao) {
  return (
    edicao.latitudePresencaMonitoria != null &&
    edicao.longitudePresencaMonitoria != null &&
    edicao.raioPresencaMonitoriaM != null
  );
}

async function buscarEdicao(edicaoId, db = prisma) {
  const edicao = await db.edicao.findUnique({ where: { id: edicaoId }, select: CAMPOS_EDICAO });
  if (!edicao) throw new ErroHttp(404, "Edição não encontrada.");
  return edicao;
}

function diaIso(data) {
  return new Date(data).toISOString().slice(0, 10);
}

function formatarDia(dia) {
  const [ano, mes, d] = dia.split("-");
  return `${d}/${mes}/${ano}`;
}

// Dias do evento (Brasília), de dataInicio a dataFim.
function janelaDoEvento(edicao, hoje = hojeIngenuo()) {
  if (!edicao.dataInicio) return { aberta: false, mensagem: "As datas do evento ainda não foram definidas." };
  const inicio = diaIso(edicao.dataInicio);
  const fim = diaIso(edicao.dataFim || edicao.dataInicio);
  if (hoje < inicio) return { aberta: false, mensagem: `O registro de presença abre no primeiro dia do evento (${formatarDia(inicio)}).` };
  if (hoje > fim) return { aberta: false, mensagem: `O registro de presença encerrou no último dia do evento (${formatarDia(fim)}).` };
  return { aberta: true, mensagem: null };
}

// Entradas e conferência já gravadas num dia para uma inscrição.
function projetarEntrada(p) {
  return {
    id: p.id,
    registradoEm: p.registradoEm,
    distanciaM: p.distanciaM,
    origem: p.origem,
  };
}

async function buscarMonitorSelecionado(usuarioId, edicaoId, edicao) {
  const inscricao = await prisma.inscricaoMonitoria.findUnique({
    where: { usuarioId_edicaoId: { usuarioId, edicaoId } },
    select: { id: true, status: true },
  });
  if (!inscricao || inscricao.status !== "SELECIONADO" || !edicao.resultadoMonitoriaDivulgadoEm) {
    throw new ErroHttp(403, "O registro de presença é exclusivo de monitores selecionados.");
  }
  return inscricao;
}

// Estado para a tela do monitor: janela, registros de hoje e quantos faltam.
async function minhaPresenca(usuarioId, edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const inscricao = await buscarMonitorSelecionado(usuarioId, edicaoId, edicao);
  const configurada = presencaConfigurada(edicao);
  const hoje = hojeIngenuo();
  const janela = janelaDoEvento(edicao, hoje);

  const registros = await prisma.presencaMonitoria.findMany({
    where: { inscricaoMonitoriaId: inscricao.id },
    orderBy: { registradoEm: "asc" },
  });
  const deHoje = registros.filter((r) => r.dia === hoje);
  const dias = {};
  for (const r of registros) (dias[r.dia] ||= []).push(projetarEntrada(r));

  return {
    configurada,
    raioM: configurada ? edicao.raioPresencaMonitoriaM : null,
    aberta: configurada && janela.aberta,
    mensagem: !configurada ? "A coordenação ainda não definiu o local de presença." : janela.mensagem,
    hoje,
    maximoPorDia: MAX_ENTRADAS_POR_DIA,
    restantes: Math.max(0, MAX_ENTRADAS_POR_DIA - deHoje.length),
    registrosHoje: deHoje.map(projetarEntrada),
    dias: Object.entries(dias).map(([dia, entradas]) => ({ dia, entradas })),
  };
}

function coordenada(valor, min, max) {
  const n = Number(valor);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

async function registrar(usuarioId, edicaoId, corpo) {
  const edicao = await buscarEdicao(edicaoId);
  const inscricao = await buscarMonitorSelecionado(usuarioId, edicaoId, edicao);
  if (!presencaConfigurada(edicao)) throw new ErroHttp(409, "A coordenação ainda não definiu o local de presença.");
  const janela = janelaDoEvento(edicao);
  if (!janela.aberta) throw new ErroHttp(409, janela.mensagem);

  const latitude = coordenada(corpo?.latitude, -90, 90);
  const longitude = coordenada(corpo?.longitude, -180, 180);
  if (latitude == null || longitude == null) throw new ErroHttp(400, "Não foi possível ler a sua localização. Tente de novo.");
  const precisaoM = corpo?.precisaoM != null && Number.isFinite(Number(corpo.precisaoM)) ? Math.max(0, Number(corpo.precisaoM)) : null;

  const raio = edicao.raioPresencaMonitoriaM;
  const distanciaM = distanciaEmMetros(latitude, longitude, edicao.latitudePresencaMonitoria, edicao.longitudePresencaMonitoria);
  // Leitura muito imprecisa não prova nada: pede nova leitura em vez de aceitar ou recusar.
  if (precisaoM != null && precisaoM > Math.max(raio, 100)) {
    throw new ErroHttp(409, `A precisão do GPS está baixa (${Math.round(precisaoM)} m). Vá para um local aberto e tente de novo.`);
  }
  if (distanciaM > raio) {
    throw new ErroHttp(409, `Você está a cerca de ${Math.round(distanciaM)} m do local do evento (raio permitido: ${raio} m).`);
  }

  const dia = hojeIngenuo();
  const criada = await prisma.$transaction(async (tx) => {
    // Trava a inscrição para dois cliques simultâneos não passarem do limite.
    await tx.$queryRaw`SELECT id FROM inscricoes_monitoria WHERE id = ${inscricao.id} FOR UPDATE`;
    const conferido = await tx.conferenciaPresencaMonitoria.findUnique({
      where: { inscricaoMonitoriaId_dia: { inscricaoMonitoriaId: inscricao.id, dia } },
      select: { id: true },
    });
    if (conferido) throw new ErroHttp(409, "A presença de hoje já foi conferida pela coordenação.");
    const total = await tx.presencaMonitoria.count({ where: { inscricaoMonitoriaId: inscricao.id, dia } });
    if (total >= MAX_ENTRADAS_POR_DIA) {
      throw new ErroHttp(409, `Você já registrou as ${MAX_ENTRADAS_POR_DIA} entradas de hoje.`);
    }
    return tx.presencaMonitoria.create({
      data: { inscricaoMonitoriaId: inscricao.id, edicaoId, dia, latitude, longitude, precisaoM, distanciaM, origem: "GEOLOCALIZACAO" },
    });
  });
  return { entrada: projetarEntrada(criada), estado: await minhaPresenca(usuarioId, edicaoId) };
}

// ---------------------------------------------------------------------------
// Coordenação
// ---------------------------------------------------------------------------

// Uma linha por monitor × dia com entrada ou conferência.
async function listar(edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [presencas, conferencias, selecionados] = await Promise.all([
    prisma.presencaMonitoria.findMany({ where: { edicaoId }, orderBy: { registradoEm: "asc" } }),
    prisma.conferenciaPresencaMonitoria.findMany({ where: { edicaoId } }),
    prisma.inscricaoMonitoria.findMany({
      where: { edicaoId, status: "SELECIONADO" },
      select: { id: true, usuario: { select: { nome: true, email: true } } },
    }),
  ]);
  const monitores = new Map(selecionados.map((i) => [i.id, i.usuario]));
  const linhas = new Map();
  const linha = (inscricaoId, dia) => {
    const chave = `${inscricaoId}|${dia}`;
    if (!linhas.has(chave)) {
      const usuario = monitores.get(inscricaoId);
      linhas.set(chave, {
        chave,
        inscricaoId,
        dia,
        nome: usuario?.nome || "—",
        email: usuario?.email || "",
        entradas: [],
        validado: null,
        observacao: null,
      });
    }
    return linhas.get(chave);
  };
  for (const p of presencas) linha(p.inscricaoMonitoriaId, p.dia).entradas.push(projetarEntrada(p));
  for (const c of conferencias) {
    const l = linha(c.inscricaoMonitoriaId, c.dia);
    l.validado = c.validado;
    l.observacao = c.observacao;
  }
  const ordenadas = [...linhas.values()]
    .filter((l) => monitores.has(l.inscricaoId))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR") || a.dia.localeCompare(b.dia));

  // Resumo por monitor (inclui quem não registrou nada).
  const diasValidados = new Map();
  for (const c of conferencias) if (c.validado) diasValidados.set(c.inscricaoMonitoriaId, (diasValidados.get(c.inscricaoMonitoriaId) || 0) + 1);
  const resumo = selecionados
    .map((i) => ({
      inscricaoId: i.id,
      nome: i.usuario.nome,
      email: i.usuario.email,
      diasComEntrada: new Set(presencas.filter((p) => p.inscricaoMonitoriaId === i.id).map((p) => p.dia)).size,
      diasValidados: diasValidados.get(i.id) || 0,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  return {
    configurada: presencaConfigurada(edicao),
    latitude: edicao.latitudePresencaMonitoria,
    longitude: edicao.longitudePresencaMonitoria,
    raioM: edicao.raioPresencaMonitoriaM,
    linhas: ordenadas,
    resumo,
  };
}

async function inscricaoSelecionadaDaEdicao(edicaoId, inscricaoId, db = prisma) {
  const inscricao = await db.inscricaoMonitoria.findFirst({ where: { id: inscricaoId, edicaoId, status: "SELECIONADO" }, select: { id: true } });
  if (!inscricao) throw new ErroHttp(404, "Monitor(a) selecionado(a) não encontrado(a).");
  return inscricao;
}

async function conferir(edicaoId, itens, validado, observacao, autorId) {
  await prisma.$transaction(async (tx) => {
    for (const { inscricaoId, dia } of itens) {
      await inscricaoSelecionadaDaEdicao(edicaoId, inscricaoId, tx);
      await tx.conferenciaPresencaMonitoria.upsert({
        where: { inscricaoMonitoriaId_dia: { inscricaoMonitoriaId: inscricaoId, dia } },
        create: { inscricaoMonitoriaId: inscricaoId, edicaoId, dia, validado, observacao: observacao ?? null, conferidoPorId: autorId },
        update: { validado, ...(observacao !== undefined ? { observacao } : {}), conferidoPorId: autorId, conferidoEm: new Date() },
      });
    }
  });
}

// Registro lançado pela equipe (GPS falhou, celular sem bateria etc.).
// `hora` "HH:mm" é de Brasília; o instante real soma o fuso (UTC−3).
async function registrarManual(edicaoId, { inscricaoId, dia, hora }, autorId) {
  await inscricaoSelecionadaDaEdicao(edicaoId, inscricaoId);
  const registradoEm = new Date(`${dia}T${hora || "12:00"}:00.000Z`);
  registradoEm.setUTCHours(registradoEm.getUTCHours() + 3);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM inscricoes_monitoria WHERE id = ${inscricaoId} FOR UPDATE`;
    const total = await tx.presencaMonitoria.count({ where: { inscricaoMonitoriaId: inscricaoId, dia } });
    if (total >= MAX_ENTRADAS_POR_DIA) throw new ErroHttp(409, `Este dia já tem ${MAX_ENTRADAS_POR_DIA} entradas.`);
    await tx.presencaMonitoria.create({
      data: { inscricaoMonitoriaId: inscricaoId, edicaoId, dia, registradoEm, origem: "EQUIPE", registradaPorId: autorId },
    });
  });
}

async function remover(edicaoId, id) {
  const existente = await prisma.presencaMonitoria.findFirst({ where: { id, edicaoId }, select: { id: true } });
  if (!existente) throw new ErroHttp(404, "Registro não encontrado.");
  await prisma.presencaMonitoria.delete({ where: { id } });
}

// Dias validados por inscrição, para os marcadores do certificado.
function formatarDiasValidados(dias) {
  return [...dias].sort().map(formatarDia).join(", ");
}

module.exports = {
  presencaConfigurada,
  minhaPresenca,
  registrar,
  listar,
  conferir,
  registrarManual,
  remover,
  formatarDiasValidados,
  // exportados para teste
  janelaDoEvento,
};

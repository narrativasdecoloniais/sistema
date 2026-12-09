const prisma = require("../config/prisma");
const ErroHttp = require("../utils/erroHttp");
const { distanciaEmMetros } = require("../utils/distanciaGeografica");
const { hojeIngenuo } = require("../utils/horarioBrasilia");

// Lista de presença dos monitores: cada monitor SELECIONADO registra até 2
// entradas por dia, só dentro do raio do local definido pela coordenação
// (Edicao.latitude/longitude/raioPresencaMonitoria*). A distância é sempre
// calculada aqui — o cliente só manda as coordenadas lidas. A coordenação
// confere por monitor e dia (ConferenciaPresencaMonitoria) e decide, por
// monitor, se a presença foi cumprida (InscricaoMonitoria.presencaCumprida),
// o que decide o certificado de monitor quando a presença está configurada.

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

// Dias do evento (dataInicio a dataFim), "AAAA-MM-DD".
function diasDoEvento(edicao) {
  if (!edicao.dataInicio) return [];
  const dias = [];
  const atual = new Date(`${diaIso(edicao.dataInicio)}T00:00:00.000Z`);
  const fim = new Date(`${diaIso(edicao.dataFim || edicao.dataInicio)}T00:00:00.000Z`);
  while (atual <= fim && dias.length < 60) {
    dias.push(atual.toISOString().slice(0, 10));
    atual.setUTCDate(atual.getUTCDate() + 1);
  }
  return dias;
}

// Um cartão por monitor SELECIONADO, com cada dia do evento (mais algum dia
// fora dele que tenha entrada lançada) e a decisão da coordenação.
async function listar(edicaoId) {
  const edicao = await buscarEdicao(edicaoId);
  const [presencas, conferencias, selecionados] = await Promise.all([
    prisma.presencaMonitoria.findMany({ where: { edicaoId }, orderBy: { registradoEm: "asc" } }),
    prisma.conferenciaPresencaMonitoria.findMany({ where: { edicaoId } }),
    prisma.inscricaoMonitoria.findMany({
      where: { edicaoId, status: "SELECIONADO" },
      select: {
        id: true,
        presencaCumprida: true,
        presencaDecididaEm: true,
        usuario: { select: { nome: true, email: true } },
      },
    }),
  ]);
  const ids = new Set(selecionados.map((i) => i.id));
  const dias = new Set(diasDoEvento(edicao));
  for (const p of presencas) if (ids.has(p.inscricaoMonitoriaId)) dias.add(p.dia);
  for (const c of conferencias) if (ids.has(c.inscricaoMonitoriaId)) dias.add(c.dia);
  const listaDias = [...dias].sort();

  const porMonitor = new Map(
    selecionados.map((i) => [
      i.id,
      {
        inscricaoId: i.id,
        nome: i.usuario.nome,
        email: i.usuario.email,
        presencaCumprida: i.presencaCumprida,
        presencaDecididaEm: i.presencaDecididaEm,
        dias: Object.fromEntries(listaDias.map((dia) => [dia, { entradas: [], validado: null, observacao: null }])),
      },
    ])
  );
  for (const p of presencas) porMonitor.get(p.inscricaoMonitoriaId)?.dias[p.dia].entradas.push(projetarEntrada(p));
  for (const c of conferencias) {
    const dia = porMonitor.get(c.inscricaoMonitoriaId)?.dias[c.dia];
    if (dia) Object.assign(dia, { validado: c.validado, observacao: c.observacao });
  }

  return {
    configurada: presencaConfigurada(edicao),
    latitude: edicao.latitudePresencaMonitoria,
    longitude: edicao.longitudePresencaMonitoria,
    raioM: edicao.raioPresencaMonitoriaM,
    maximoPorDia: MAX_ENTRADAS_POR_DIA,
    dias: listaDias,
    monitores: [...porMonitor.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  };
}

// Decisão da coordenação sobre a presença de cada monitor (true = cumpriu,
// false = não cumpriu, null = volta para "a decidir"). Com `validarDias`,
// todos os dias do evento ficam validados junto — o "Confirmar presença
// completa", que vale mesmo para o dia sem check-in.
async function decidir(edicaoId, inscricaoIds, cumprida, validarDias, autorId) {
  const edicao = await buscarEdicao(edicaoId);
  const dias = validarDias ? diasDoEvento(edicao) : [];
  if (validarDias && dias.length === 0) throw new ErroHttp(409, "Defina as datas do evento para validar os dias.");
  await prisma.$transaction(async (tx) => {
    const encontrados = await tx.inscricaoMonitoria.count({ where: { id: { in: inscricaoIds }, edicaoId, status: "SELECIONADO" } });
    if (encontrados !== inscricaoIds.length) throw new ErroHttp(404, "Monitor(a) selecionado(a) não encontrado(a).");
    await tx.inscricaoMonitoria.updateMany({
      where: { id: { in: inscricaoIds } },
      data: {
        presencaCumprida: cumprida,
        presencaDecididaEm: cumprida == null ? null : new Date(),
        presencaDecididaPorId: cumprida == null ? null : autorId,
      },
    });
    for (const inscricaoId of inscricaoIds) {
      for (const dia of dias) {
        await tx.conferenciaPresencaMonitoria.upsert({
          where: { inscricaoMonitoriaId_dia: { inscricaoMonitoriaId: inscricaoId, dia } },
          create: { inscricaoMonitoriaId: inscricaoId, edicaoId, dia, validado: true, conferidoPorId: autorId },
          update: { validado: true, conferidoPorId: autorId, conferidoEm: new Date() },
        });
      }
    }
  }, { timeout: 30000 });
}

async function inscricaoSelecionadaDaEdicao(edicaoId, inscricaoId, db = prisma) {
  const inscricao = await db.inscricaoMonitoria.findFirst({ where: { id: inscricaoId, edicaoId, status: "SELECIONADO" }, select: { id: true } });
  if (!inscricao) throw new ErroHttp(404, "Monitor(a) selecionado(a) não encontrado(a).");
  return inscricao;
}

// validado null apaga a conferência (o dia volta para "a conferir").
async function conferir(edicaoId, itens, validado, observacao, autorId) {
  await prisma.$transaction(async (tx) => {
    for (const { inscricaoId, dia } of itens) {
      await inscricaoSelecionadaDaEdicao(edicaoId, inscricaoId, tx);
      if (validado == null) {
        await tx.conferenciaPresencaMonitoria.deleteMany({ where: { inscricaoMonitoriaId: inscricaoId, dia } });
        continue;
      }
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
  decidir,
  diasDoEvento,
  registrarManual,
  remover,
  formatarDiasValidados,
  // exportados para teste
  janelaDoEvento,
};

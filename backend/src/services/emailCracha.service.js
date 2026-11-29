const prisma = require("../config/prisma");
const env = require("../config/env");
const ErroHttp = require("../utils/erroHttp");
const escaparHtml = require("../utils/escaparHtml");
const sanitizarCorpoContribuicao = require("../utils/sanitizarCorpoContribuicao");
const { periodoEvento } = require("../utils/formatacaoAnais");
const emailService = require("./email.service");

// E-mail do crachá virtual (envioCracha.service.js): texto editável pela
// organização, um por edição. Marcadores espelhados em
// frontend/lib/emailCracha.js — mudou um, muda o outro. No corpo os valores
// entram com escape de HTML; no assunto (texto puro), crus.
//
// O QR code, a agenda e o aviso de rotação do crachá entram SEMPRE depois do
// texto, fora do modelo: sanitizarCorpoContribuicao não permite <img> nem
// <table>, então eles não sobreviveriam dentro do corpo editável — e assim o
// gestor também não consegue quebrar o bloco estruturado.
const MARCADORES = [
  "nome",
  "primeiroNome",
  "email",
  "documento",
  "edicao",
  "periodoEvento",
  "linkCracha",
  "linkInscricao",
  "linkSite",
];

const PADRAO_MARCADOR = /\{\{\s*(\w+)\s*\}\}/g;

const CID_QR = "qr-cracha";

const MODELO_PADRAO = {
  assunto: "Seu crachá do {{edicao}}",
  corpo:
    "<p>Olá, {{nome}}.</p>" +
    "<p>Este é o seu crachá do <strong>{{edicao}}</strong> — {{periodoEvento}}. " +
    "Guarde este e-mail: na entrada do evento e na porta das atividades com inscrição, basta mostrar o QR code abaixo para a equipe.</p>" +
    "<p>Não precisa de internet para isso — o QR code já está dentro deste e-mail. " +
    "Se preferir, imprima esta mensagem.</p>" +
    "<p>A sua agenda sempre atualizada fica na sua área do participante: " +
    '<a href="{{linkInscricao}}">{{linkInscricao}}</a></p>',
};

function marcadoresDesconhecidos(texto) {
  const encontrados = [...String(texto).matchAll(PADRAO_MARCADOR)].map((resultado) => resultado[1]);
  return [...new Set(encontrados.filter((chave) => !MARCADORES.includes(chave)))];
}

function substituir(texto, valores, { html }) {
  return String(texto).replace(PADRAO_MARCADOR, (original, chave) => {
    if (!MARCADORES.includes(chave)) return original;
    const valor = String(valores[chave] ?? "");
    return html ? escaparHtml(valor) : valor;
  });
}

// O que ficou vazio depois da troca (ex.: parágrafo só com {{documento}} numa
// conta sem documento) some do e-mail.
function limparVazios(html) {
  return html.replace(/<p>(\s|<br\s*\/?>)*<\/p>/g, "");
}

function valoresPara(pessoa, { edicao, documento }) {
  const nome = String(pessoa.nome || "").trim();
  return {
    nome,
    primeiroNome: nome.split(/\s+/)[0] || "",
    email: pessoa.email || "",
    documento: documento || "",
    edicao: edicao.nome,
    periodoEvento: periodoEvento(edicao) || "",
    linkCracha: `${env.frontendUrl}/participante/credenciamento`,
    linkInscricao: `${env.frontendUrl}/participante/inscricoes/${edicao.id}`,
    linkSite: env.frontendUrl,
  };
}

async function buscarModelo(edicaoId) {
  const salvo = await prisma.modeloEmailCracha.findUnique({ where: { edicaoId } });
  return salvo
    ? { assunto: salvo.assunto, corpo: salvo.corpo, personalizado: true, updatedAt: salvo.updatedAt }
    : { ...MODELO_PADRAO, personalizado: false, updatedAt: null };
}

async function salvarModelo(edicaoId, { assunto, corpo }) {
  const desconhecidos = [...new Set([...marcadoresDesconhecidos(assunto), ...marcadoresDesconhecidos(corpo)])];
  if (desconhecidos.length > 0) {
    throw new ErroHttp(400, `Marcador desconhecido: ${desconhecidos.map((chave) => `{{${chave}}}`).join(", ")}.`);
  }

  let corpoSanitizado;
  try {
    corpoSanitizado = sanitizarCorpoContribuicao(corpo);
  } catch (erro) {
    throw new ErroHttp(400, erro.message);
  }
  if (!corpoSanitizado.replace(/<[^>]*>/g, "").trim()) throw new ErroHttp(400, "Informe o texto do e-mail.");

  const modelo = await prisma.modeloEmailCracha.upsert({
    where: { edicaoId },
    create: { edicaoId, assunto, corpo: corpoSanitizado },
    update: { assunto, corpo: corpoSanitizado },
  });
  return { assunto: modelo.assunto, corpo: modelo.corpo, personalizado: true, updatedAt: modelo.updatedAt };
}

async function restaurarPadrao(edicaoId) {
  await prisma.modeloEmailCracha.deleteMany({ where: { edicaoId } });
  return buscarModelo(edicaoId);
}

// Cartão do crachá: QR inline mais nome e documento mascarado, que é o que a
// equipe confere na leitura. A foto fica fora de propósito — está em bucket
// privado, com URL assinada que expira, e pesaria muito mais que o QR.
function blocoCrachaHtml({ nome, documento }) {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin: 8px auto 20px; border-collapse: collapse;">
      <tr>
        <td bgcolor="#ffffff" align="center" style="background: #ffffff; padding: 16px 16px 10px;">
          <img src="cid:${CID_QR}" width="220" height="220" alt="QR code do seu crachá" style="display: block; width: 220px; height: 220px; border: 0; background: #ffffff;" />
          <p style="margin: 10px 0 0; font-family: Archivo, Arial, Helvetica, sans-serif; font-size: 15px; font-weight: 700; color: #201914;">${escaparHtml(nome)}</p>
          ${documento ? `<p style="margin: 2px 0 0; font-family: Archivo, Arial, Helvetica, sans-serif; font-size: 13px; color: #201914;">${escaparHtml(documento)}</p>` : ""}
        </td>
      </tr>
    </table>
  `;
}

// `agenda` é { inscricoesAtividade, apresentacoes } de
// agendaParticipante.service.js.
function renderizar(modelo, valores, { agenda }) {
  const corpoHtml = sanitizarCorpoContribuicao(limparVazios(substituir(modelo.corpo, valores, { html: true })), {
    limite: Infinity,
  });

  const agendaHtml = emailService.blocoAgendaHtml({
    ...agenda,
    vazio:
      "Você ainda não escolheu atividades específicas. Dá para escolher na sua área do participante, enquanto houver vagas.",
  });

  return {
    assunto: substituir(modelo.assunto, valores, { html: false }).replace(/\s{2,}/g, " ").trim(),
    html: emailService.layoutEmailPublico({
      eyebrow: "Crachá do evento",
      titulo: escaparHtml(valores.edicao),
      corpoHtml: `${corpoHtml}${blocoCrachaHtml({ nome: valores.nome, documento: valores.documento })}<p ${
        'style="margin: 24px 0 8px; font-size: 13px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;"'
      }>Sua agenda no evento</p>${agendaHtml}${emailService.botaoEmail(
        valores.linkCracha,
        "Abrir meu crachá"
      )}${emailService.avisoFinalEmail(
        "Se você gerar um novo crachá na área do participante, o QR code deste e-mail deixa de valer."
      )}`,
    }),
  };
}

// Agenda de exemplo para o envio de teste quando quem testa não tem nada
// marcado na edição — o gestor precisa ver como o bloco fica.
function agendaDeExemplo() {
  return {
    inscricoesAtividade: [
      {
        id: "exemplo-1",
        status: "CONFIRMADA",
        atividade: {
          nome: "Atividade de exemplo (manhã)",
          local: "Auditório de exemplo",
          inicioAtividade: "2026-12-03T09:00:00.000Z",
          fimAtividade: "2026-12-03T12:00:00.000Z",
          destaque: null,
          destaqueLocais: [],
        },
      },
      {
        id: "exemplo-2",
        status: "LISTA_ESPERA",
        atividade: {
          nome: "Atividade de exemplo (tarde)",
          local: "Sala de exemplo",
          inicioAtividade: "2026-12-04T14:00:00.000Z",
          fimAtividade: "2026-12-04T17:00:00.000Z",
          destaque: null,
          destaqueLocais: [],
        },
      },
    ],
    apresentacoes: [],
  };
}

module.exports = {
  MARCADORES,
  MODELO_PADRAO,
  CID_QR,
  buscarModelo,
  salvarModelo,
  restaurarPadrao,
  renderizar,
  valoresPara,
  agendaDeExemplo,
};

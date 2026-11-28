const env = require("../config/env");
const escaparHtml = require("../utils/escaparHtml");
const { layoutEmailPublico, botaoEmail, formatarPeriodoAtividade } = require("./email.service");

const PARAGRAFO = 'style="margin: 0 0 14px; font-size: 15px; line-height: 1.6;"';

// Texto fixo avisando que a pessoa saiu da lista de espera de uma atividade.
// Vale para todas as promoções: vaga liberada por cancelamento, aumento de
// vagas pela organização, transferência de inscritos e confirmação manual.
// Todo valor interpolado passa por escaparHtml.
function renderizar({ nome, edicaoId, atividade }) {
  const linhas = [
    `<strong>${escaparHtml(atividade.nome)}</strong>`,
    formatarPeriodoAtividade(atividade.inicioAtividade, atividade.fimAtividade),
    atividade.local ? escaparHtml(atividade.local) : null,
  ]
    .filter(Boolean)
    .join("<br />");

  const corpoHtml = `
    <p ${PARAGRAFO}>Olá, ${escaparHtml(nome)}.</p>
    <p ${PARAGRAFO}>Abriu vaga na atividade em que você estava na lista de espera, e a sua inscrição
      agora está <strong>confirmada</strong>. Você não precisa fazer nada.</p>
    <p ${PARAGRAFO}>${linhas}</p>
    <p ${PARAGRAFO}>Se não puder participar, cancele a inscrição na área do participante para que a
      vaga fique livre para outra pessoa:</p>
    ${botaoEmail(`${env.frontendUrl}/participante/inscricoes/${edicaoId}`, "Ver minha inscrição")}
  `;

  return {
    assunto: `Sua inscrição foi confirmada — ${atividade.nome}`,
    html: layoutEmailPublico({
      eyebrow: "Inscrição",
      titulo: "Você saiu da lista de espera",
      corpoHtml,
    }),
  };
}

module.exports = { renderizar };

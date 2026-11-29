const env = require("../config/env");
const escaparHtml = require("../utils/escaparHtml");
const {
  enviarEmail,
  layoutEmailPublico,
  botaoEmail,
  destaqueEmail,
  formatarPeriodoAtividade,
} = require("./email.service");

const PARAGRAFO = 'style="margin: 0 0 14px; font-size: 15px; line-height: 1.6;"';
const INTERVALO_EMAIL_MS = 600;

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

// Texto fixo avisando que a organização encerrou a espera da pessoa numa
// atividade: a inscrição em lista de espera foi apagada e o convite é escolher
// outra atividade com vaga. A inscrição geral na edição continua valendo — é o
// ponto que o e-mail precisa deixar claro. `observacao` é texto puro digitado
// pela organização naquele envio. Todo valor interpolado passa por escaparHtml.
function renderizar({ nome, edicaoId, atividade, observacao }) {
  const linhas = [
    `<strong>${escaparHtml(atividade.nome)}</strong>`,
    formatarPeriodoAtividade(atividade.inicioAtividade, atividade.fimAtividade),
    atividade.local ? escaparHtml(atividade.local) : null,
  ]
    .filter(Boolean)
    .join("<br />");

  const observacaoHtml = observacao
    ? destaqueEmail(escaparHtml(observacao).replace(/\n/g, "<br />"))
    : "";

  const corpoHtml = `
    <p ${PARAGRAFO}>Olá, ${escaparHtml(nome)}.</p>
    <p ${PARAGRAFO}>Você estava na lista de espera da atividade abaixo, mas não abriu vaga — e a
      organização encerrou a espera dela.</p>
    <p ${PARAGRAFO}>${linhas}</p>
    <p ${PARAGRAFO}>A <strong>sua inscrição no evento continua válida</strong>: saiu apenas esta
      atividade. As outras atividades em que você já está inscrito(a) também seguem como estão.</p>
    ${observacaoHtml}
    <p ${PARAGRAFO}>Para garantir a sua participação, escolha outra atividade com vagas na sua área
      do participante:</p>
    ${botaoEmail(`${env.frontendUrl}/participante/inscricoes/${edicaoId}`, "Escolher outra atividade")}
  `;

  return {
    assunto: `Lista de espera encerrada — ${atividade.nome}`,
    html: layoutEmailPublico({
      eyebrow: "Inscrição",
      titulo: "A espera nesta atividade foi encerrada",
      corpoHtml,
    }),
  };
}

// Avisa, em segundo plano e sequencialmente (~600 ms entre envios, por causa do
// limite do Resend), quem foi dispensado da lista de espera. Diferente de
// promocaoListaEspera.avisar, recebe um instantâneo dos dados em vez de ids: as
// inscrições já foram apagadas e não há como recarregá-las. Falha de e-mail
// nunca desfaz a exclusão: fica no log. Chamar sempre DEPOIS do commit.
function avisar(itens) {
  if (!itens || itens.length === 0) return;

  (async () => {
    for (const item of itens) {
      try {
        const { assunto, html } = renderizar(item);
        await enviarEmail({ para: item.email, assunto, html });
      } catch (erro) {
        console.error(`Falha ao avisar ${item.email} da dispensa da lista de espera:`, erro);
      }
      await esperar(INTERVALO_EMAIL_MS);
    }
  })();
}

module.exports = { renderizar, avisar };

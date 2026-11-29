// Marcadores do e-mail do crachá — espelho de
// backend/src/services/emailCracha.service.js (mudou um, muda o outro).
// Aqui só alimenta a pré-visualização e a validação inline; o envio de
// verdade troca no backend.
//
// O QR code, a agenda e o aviso de rotação do crachá NÃO são marcadores:
// entram sempre depois do texto, fora do modelo.
export const MARCADORES_EMAIL_CRACHA = [
  { chave: "nome", descricao: "nome completo do participante" },
  { chave: "primeiroNome", descricao: "primeiro nome" },
  { chave: "email", descricao: "e-mail do destinatário" },
  { chave: "documento", descricao: "CPF ou documento mascarado" },
  { chave: "edicao", descricao: "nome da edição" },
  { chave: "periodoEvento", descricao: "período do evento (ex. 3 a 5 de dezembro de 2026)" },
  { chave: "linkCracha", descricao: "link do crachá na área do participante" },
  { chave: "linkInscricao", descricao: "link da inscrição nesta edição" },
  { chave: "linkSite", descricao: "link do site do evento" },
];

const CHAVES = MARCADORES_EMAIL_CRACHA.map((marcador) => marcador.chave);
const PADRAO_MARCADOR = /\{\{\s*(\w+)\s*\}\}/g;

export function marcadoresDesconhecidos(texto) {
  const encontrados = [...String(texto || "").matchAll(PADRAO_MARCADOR)].map((resultado) => resultado[1]);
  return [...new Set(encontrados.filter((chave) => !CHAVES.includes(chave)))];
}

// Mesmos dados do "Enviar teste para mim".
export function valoresExemploCracha(edicaoNome) {
  const site = typeof window !== "undefined" ? window.location.origin : "";
  return {
    nome: "Maria da Silva",
    primeiroNome: "Maria",
    email: "maria@exemplo.com",
    documento: "CPF ***.456.789-**",
    edicao: edicaoNome || "Edição de exemplo",
    periodoEvento: "3 a 5 de dezembro de 2026",
    linkCracha: `${site}/participante/credenciamento`,
    linkInscricao: `${site}/participante/inscricoes`,
    linkSite: site,
  };
}

function escapar(texto) {
  return String(texto).replace(
    /[&<>"']/g,
    (caractere) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[caractere]
  );
}

export function preencherEmailCracha(texto, valores, { html }) {
  const preenchido = String(texto || "").replace(PADRAO_MARCADOR, (original, chave) => {
    if (!CHAVES.includes(chave)) return original;
    const valor = String(valores[chave] ?? "");
    return html ? escapar(valor) : valor;
  });
  return html
    ? preenchido.replace(/<p>(\s|<br\s*\/?>)*<\/p>/g, "")
    : preenchido.replace(/\s{2,}/g, " ").trim();
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

// Dedup: se várias requisições tomam 401 ao mesmo tempo (múltiplas abas ou
// chamadas em paralelo), só uma dispara o refresh — as demais reaproveitam a
// mesma promise em vez de rotacionar o refresh token várias vezes em corrida.
let renovacaoEmAndamento = null;

function renovarSessao() {
  if (!renovacaoEmAndamento) {
    renovacaoEmAndamento = fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    })
      .then((resposta) => resposta.ok)
      .catch(() => false)
      .finally(() => {
        renovacaoEmAndamento = null;
      });
  }
  return renovacaoEmAndamento;
}

// `body` vai como JSON; um File/Blob vai cru, com o próprio tipo (ex. o PDF
// de um volume dos Anais, grande demais pra um data URI no JSON).
function corpoDaRequisicao(body) {
  if (!body) return {};
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    return { headers: { "Content-Type": body.type || "application/octet-stream" }, body };
  }
  return { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function requisitar(caminho, { method = "GET", body } = {}, jaTentouRenovar = false) {
  const corpo = corpoDaRequisicao(body);
  const resposta = await fetch(`${API_URL}${caminho}`, {
    method,
    credentials: "include",
    headers: corpo.headers,
    body: corpo.body,
    cache: "no-store",
  });

  // O access token dura só 15min; um 401 fora de /auth/* costuma significar
  // que ele expirou no meio da sessão, não que o usuário nunca esteve
  // logado. Tenta renovar via refresh token (válido por dias) e reenvia a
  // requisição original uma única vez antes de desistir.
  if (resposta.status === 401 && !jaTentouRenovar && !caminho.startsWith("/auth/")) {
    const renovou = await renovarSessao();
    if (renovou) {
      return requisitar(caminho, { method, body }, true);
    }
  }

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    const erro = new Error(dados?.mensagem || "Ocorreu um erro. Tente novamente.");
    // Quem precisa distinguir o tipo de falha (ex. 409 de conflito no
    // autosave do editor de submissões) lê o status daqui.
    erro.status = resposta.status;
    throw erro;
  }

  return dados;
}

// Resposta binária (ex. PDF de certificado): mesma sessão/renovação de
// requisitar, mas devolve o Blob; erro continua vindo em JSON { mensagem }.
async function requisitarBlob(caminho, { method = "GET", body } = {}, jaTentouRenovar = false) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  if (resposta.status === 401 && !jaTentouRenovar && !caminho.startsWith("/auth/")) {
    const renovou = await renovarSessao();
    if (renovou) return requisitarBlob(caminho, { method, body }, true);
  }

  if (!resposta.ok) {
    const dados = await resposta.json().catch(() => null);
    const erro = new Error(dados?.mensagem || "Ocorreu um erro. Tente novamente.");
    erro.status = resposta.status;
    throw erro;
  }

  return resposta.blob();
}

// Dispara o download de um Blob no navegador.
export function salvarBlob(blob, nomeArquivo) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const apiClient = {
  blob: (caminho, opcoes) => requisitarBlob(caminho, opcoes),
  get: (caminho) => requisitar(caminho),
  post: (caminho, body) => requisitar(caminho, { method: "POST", body }),
  put: (caminho, body) => requisitar(caminho, { method: "PUT", body }),
  patch: (caminho, body) => requisitar(caminho, { method: "PATCH", body }),
  delete: (caminho) => requisitar(caminho, { method: "DELETE" }),
};

const rateLimit = require("express-rate-limit");
const { producao } = require("../config/env");

function criarLimitador(maxProducao, opcoes = {}) {
  return rateLimit({
    ...opcoes,
    windowMs: 15 * 60 * 1000,
    max: producao ? maxProducao : 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { mensagem: "Muitas tentativas. Aguarde alguns minutos e tente novamente." },
  });
}

// Ações que guardam token ou disparam e-mail pra um endereço arbitrário
// (cadastro, recuperação de senha, magic links) — alvo real de força
// bruta ou spam, ficam num limite baixo por IP — não tão baixo que trave um
// evento inteiro atrás do mesmo Wi-Fi.
const limitadorSensivel = criarLimitador(60);

// Login: só as tentativas que falham contam, senão quem acerta a senha gasta o
// limite de todo mundo que está na mesma rede/IP.
const limitadorLogin = criarLimitador(100, { skipSuccessfulRequests: true });

// Demais passos dos mesmos fluxos (consultas, continuação de sessão já
// identificada, finalização) — não são alvo de força bruta, mas um fluxo
// legítimo (CPF → identidade/cadastro → estado → finalizar, às vezes com
// retries) já soma várias chamadas; limite bem mais folgado pra não travar
// uso normal, principalmente com várias pessoas na mesma rede/IP.
const limitadorPadrao = criarLimitador(300);

// Por usuário logado, não por IP: no evento, centenas de pessoas leem o QR
// code pela mesma rede (mesmo IP), e um limite por IP travaria todo mundo.
// Usar só depois de `autenticar` (precisa de req.usuario).
const limitadorPorUsuario = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: producao ? 60 : 1000,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `usuario:${req.usuario?.id}`,
  message: { mensagem: "Muitas tentativas. Aguarde alguns minutos e tente novamente." },
});

module.exports = { limitadorLogin, limitadorSensivel, limitadorPadrao, limitadorPorUsuario };

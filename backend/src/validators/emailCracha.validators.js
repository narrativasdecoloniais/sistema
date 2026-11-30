const { z } = require("zod");

// Espelhado em modeloEmailCrachaSchema (frontend/lib/validacao.js).
const modeloEmailCrachaSchema = z.object({
  assunto: z.string().trim().min(3, "Informe o assunto").max(200, "Máximo de 200 caracteres"),
  corpo: z.string().trim().min(1, "Informe o texto do e-mail"),
});

// Sem usuarioIds (ausente ou null) = todos os inscritos da edição.
const envioCrachaSchema = z.object({
  usuarioIds: z
    .array(z.string().uuid("Participante inválido"))
    .max(10000, "Selecione no máximo 10000 participantes por vez")
    .transform((ids) => [...new Set(ids)])
    .nullish(),
  reenviar: z.boolean().default(false),
});

module.exports = { modeloEmailCrachaSchema, envioCrachaSchema };

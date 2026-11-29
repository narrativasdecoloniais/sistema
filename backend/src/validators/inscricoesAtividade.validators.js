const { z } = require("zod");

const STATUS = ["CONFIRMADA", "LISTA_ESPERA"];

const criarInscricaoAtividadeSchema = z.object({
  usuarioId: z.string().uuid("Selecione um usuário válido"),
  atividadeId: z.string().uuid("Selecione uma atividade válida"),
  status: z.enum(STATUS, { errorMap: () => ({ message: "Status inválido" }) }).default("CONFIRMADA"),
});

const atualizarInscricaoAtividadeSchema = z.object({
  status: z.enum(STATUS, { errorMap: () => ({ message: "Status inválido" }) }),
});

const excluirInscricoesAtividadeEmLoteSchema = z.object({
  ids: z
    .array(z.string().uuid("Inscrição inválida"))
    .min(1, "Selecione ao menos uma inscrição")
    .max(2000, "Selecione no máximo 2000 inscrições por vez")
    .transform((ids) => [...new Set(ids)]),
});

const confirmarInscricoesAtividadeEmLoteSchema = excluirInscricoesAtividadeEmLoteSchema.extend({
  // Obrigatório só quando as selecionadas passam das vagas livres (o serviço
  // valida); o painel calcula antes para perguntar.
  ignorarLimite: z.boolean().optional(),
  avisarPorEmail: z.boolean().default(true),
});

// Dispensa da lista de espera: os ids do lote, mais a observação opcional que a
// organização digita para aquele envio (texto puro — vai escapada no e-mail).
const dispensarInscricoesListaEsperaSchema = excluirInscricoesAtividadeEmLoteSchema.extend({
  avisarPorEmail: z.boolean().default(true),
  observacao: z
    .string()
    .trim()
    .max(500, "A observação deve ter no máximo 500 caracteres")
    .optional(),
});

module.exports = {
  criarInscricaoAtividadeSchema,
  atualizarInscricaoAtividadeSchema,
  excluirInscricoesAtividadeEmLoteSchema,
  confirmarInscricoesAtividadeEmLoteSchema,
  dispensarInscricoesListaEsperaSchema,
};

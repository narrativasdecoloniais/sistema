const { z } = require("zod");
const { LocalAvisoAtividade } = require("@prisma/client");

const atividadePessoaSchema = z.object({
  id: z.string().uuid().optional(),
  nome: z.string().trim().min(2, "Informe o nome da pessoa"),
  imagem: z
    .string()
    .refine((valor) => valor.startsWith("data:image/"), "Imagem inválida")
    .nullable()
    .optional(),
  descricao: z.string().trim().max(2000, "A descrição deve ter no máximo 2000 caracteres").optional(),
  breveDescricao: z.string().trim().max(200, "A breve descrição deve ter no máximo 200 caracteres").optional(),
  tipoParticipacaoId: z
    .string()
    .uuid("Selecione um tipo de participação válido")
    .nullable()
    .optional(),
  // Só para o certificado de atuação; nunca sai na API pública. null/"" limpa.
  email: z
    .union([z.literal(""), z.string().trim().toLowerCase().email("Informe um e-mail válido")])
    .nullable()
    .optional(),
});

const atividadeSchema = z
  .object({
    tipoAtividadeId: z.string().uuid("Selecione um tipo de atividade válido"),
    nome: z.string().trim().min(3, "Informe o nome da atividade"),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, "Use apenas letras minúsculas, números e hífen"),
    // HTML do rich text, sanitizado no service (sanitizarDescricaoAtividade).
    // null/"" limpa.
    descricao: z.string().trim().nullable().optional(),
    cargaHoraria: z.coerce
      .number({ invalid_type_error: "Informe uma carga horária válida" })
      .int("Informe uma carga horária válida")
      .positive("Informe uma carga horária válida")
      .optional(),
    local: z.string().trim().optional(),
    // Nulo/vazio = sem destaque (null explícito pra conseguir limpar ao editar).
    destaque: z.string().trim().max(120, "O aviso deve ter no máximo 120 caracteres").nullable().optional(),
    destaqueLocais: z.array(z.enum(Object.values(LocalAvisoAtividade))).optional(),
    pessoas: z.array(atividadePessoaSchema).optional(),
    exigeInscricao: z.boolean().optional().default(true),
    semLimiteVagas: z.boolean().optional().default(false),
    vagas: z.coerce
      .number({ invalid_type_error: "Informe uma quantidade de vagas válida" })
      .int("Informe uma quantidade de vagas válida")
      .positive("Informe uma quantidade de vagas válida")
      .nullable()
      .optional(),
    inicioAtividade: z.coerce.date({
      errorMap: () => ({ message: "Informe uma data de início da atividade válida" }),
    }),
    fimAtividade: z.coerce.date({
      errorMap: () => ({ message: "Informe uma data de término da atividade válida" }),
    }),
    atividadeContinua: z.boolean().optional().default(false),
    paraConvidados: z.boolean().optional().default(false),
    paraCriancasConvidadas: z.boolean().optional().default(false),
    // Nulo/ausente = sem ordem definida (ordem anterior à coluna).
    ordem: z
      .number({ invalid_type_error: "Informe um número inteiro" })
      .int("Informe um número inteiro")
      .min(1, "A ordem deve ser 1 ou maior")
      .nullable()
      .optional(),
  })
  .refine((dados) => dados.fimAtividade > dados.inicioAtividade, {
    message: "O fim da atividade deve ser posterior ao início",
    path: ["fimAtividade"],
  })
  .refine((dados) => !dados.destaque || !dados.destaqueLocais || dados.destaqueLocais.length > 0, {
    message: "Marque ao menos um lugar para mostrar o aviso",
    path: ["destaqueLocais"],
  })
  .refine((dados) => !dados.exigeInscricao || dados.semLimiteVagas || dados.vagas != null, {
    message: "Informe a quantidade de vagas ou marque sem limite",
    path: ["vagas"],
  });

const atividadeHorarioSchema = z
  .object({
    inicioAtividade: z.coerce.date({
      errorMap: () => ({ message: "Informe uma data de início da atividade válida" }),
    }),
    fimAtividade: z.coerce.date({
      errorMap: () => ({ message: "Informe uma data de término da atividade válida" }),
    }),
  })
  .refine((dados) => dados.fimAtividade > dados.inicioAtividade, {
    message: "O fim da atividade deve ser posterior ao início",
    path: ["fimAtividade"],
  });

const transferirInscritosPreviaSchema = z.object({
  destinoId: z.string().uuid("Selecione a atividade de destino"),
  // Transferência parcial (dividir turma): só estas inscrições saem da
  // origem. Ausente = todos os inscritos da atividade.
  inscricaoIds: z
    .array(z.string().uuid("Inscrição inválida"))
    .min(1, "Selecione ao menos uma inscrição")
    .optional(),
});

const transferirInscritosSchema = transferirInscritosPreviaSchema.extend({
  // Obrigatório só quando os confirmados passam das vagas do destino (o
  // serviço valida); a prévia diz se é o caso.
  ignorarLimite: z.boolean().optional(),
  avisarPorEmail: z.boolean().default(true),
  excluirOrigem: z.boolean().default(false),
  // Só na parcial: chama a lista de espera da origem para as vagas liberadas.
  promoverListaEspera: z.boolean().default(false),
});

const promoverListaEsperaSchema = z.object({
  // Ausente = chama todo mundo que couber nas vagas livres.
  quantidade: z.number().int().positive("Informe uma quantidade válida").optional(),
  avisarPorEmail: z.boolean().default(true),
});

// Aviso aos inscritos depois de mudar horário/local: `anterior` é como a
// atividade estava antes de salvar.
const avisoMudancaSchema = z.object({
  anterior: z.object({
    inicioAtividade: z.coerce.date(),
    fimAtividade: z.coerce.date(),
    local: z.string().max(500).nullish(),
  }),
  observacao: z.string().trim().max(500, "A observação deve ter até 500 caracteres.").optional(),
});

module.exports = {
  avisoMudancaSchema,
  atividadeSchema,
  atividadeHorarioSchema,
  transferirInscritosPreviaSchema,
  transferirInscritosSchema,
  promoverListaEsperaSchema,
};

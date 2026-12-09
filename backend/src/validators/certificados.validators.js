const { z } = require("zod");
const { paginaCertificado, ESPACO_CODIGO_QR_MM } = require("../utils/paginaCertificado");
const { slotValido } = require("../utils/slotCertificado");

// Espelhado em frontend/lib/validacao.js (modeloCertificadoSchema) — mudou um,
// muda o outro.

const TIPOS_CERTIFICADO = [
  "PARTICIPACAO_EVENTO",
  "PRESENCA_ATIVIDADE",
  "APRESENTACAO_TRABALHO",
  "AVALIADOR",
  "MONITOR",
  "ATUACAO_ATIVIDADE",
  "EQUIPE_EVENTO",
  "CARTA_ACEITE",
  "DECLARACAO_MONITORIA",
];

// Saem só pela regra/lista própria, sem inclusão manual por conta.
const TIPOS_SEM_INCLUSAO_MANUAL = [
  "APRESENTACAO_TRABALHO",
  "ATUACAO_ATIVIDADE",
  "EQUIPE_EVENTO",
  "CARTA_ACEITE",
  "DECLARACAO_MONITORIA",
];

// Sobra mínima pra caixa de texto não sumir; margem máxima de cada lado
// deixa ao menos ~30 mm da página.
const SOBRA_MINIMA_MM = 20;

const tipoCertificadoSchema = z.enum(TIPOS_CERTIFICADO, {
  errorMap: () => ({ message: "Tipo de certificado inválido" }),
});

// Tipo ou "EQUIPE_EVENTO:<categoriaId>" (categoria extra da equipe).
const slotCertificadoSchema = z
  .string({ required_error: "Tipo de certificado inválido" })
  .refine((slot) => slotValido(slot, TIPOS_CERTIFICADO), "Tipo de certificado inválido");

const categoriaCertificadoSchema = z.object({
  nome: z.string({ required_error: "Informe o nome" }).trim().min(2, "Informe o nome").max(80, "Nome grande demais"),
});

const numero = (min, max, rotulo) =>
  z
    .number({ invalid_type_error: `Informe ${rotulo}`, required_error: `Informe ${rotulo}` })
    .min(min, `${rotulo[0].toUpperCase()}${rotulo.slice(1)} deve ser no mínimo ${min}`)
    .max(max, `${rotulo[0].toUpperCase()}${rotulo.slice(1)} deve ser no máximo ${max}`);

// imagemFundo: undefined = mantém; null = remove; data URI PNG/JPEG = nova
// imagem; URL = reaproveita o fundo de outro tipo ("Copiar layout").
const imagemFundoSchema = z
  .string()
  .max(25_000_000, "A imagem de fundo é grande demais")
  .refine(
    (valor) => /^data:image\/(png|jpeg);base64,/.test(valor) || /^https:\/\//.test(valor),
    "Envie a imagem de fundo em PNG ou JPG"
  )
  .nullable()
  .optional();

// Margens conferidas contra a página do tipo (A4 paisagem; retrato na carta
// de aceite e na declaração de monitoria).
// soLayout: o layout padrão da edição (sem texto, carga horária nem verso).
function modeloCertificadoSchema(tipo, { soLayout = false } = {}) {
  const pagina = paginaCertificado(tipo);
  const maxVertical = pagina.altura - 30;
  const maxHorizontal = pagina.largura - 37;
  return z
    .object({
      imagemFundo: imagemFundoSchema,
      texto: soLayout
        ? z.string().max(50_000).optional()
        : z.string({ required_error: "Escreva o texto do certificado" }).max(50_000, "O texto está grande demais"),
      // Usa o layout padrão da edição no lugar dos campos de layout do modelo.
      usarLayoutPadrao: z.boolean().optional(),
      margemSuperior: numero(0, maxVertical, "a margem superior"),
      margemInferior: numero(0, maxVertical, "a margem inferior"),
      margemEsquerda: numero(0, maxHorizontal, "a margem esquerda"),
      margemDireita: numero(0, maxHorizontal, "a margem direita"),
      alinhamento: z.enum(["ESQUERDA", "CENTRO", "DIREITA", "JUSTIFICADO"]),
      alinhamentoVertical: z.enum(["TOPO", "CENTRO"]),
      fonte: z.enum(["ARCHIVO", "TIMES", "HELVETICA"]),
      tamanhoFonte: numero(6, 72, "o tamanho da fonte"),
      entrelinha: numero(1, 3, "o espaçamento entre linhas"),
      corTexto: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Escolha uma cor válida"),
      esquerdaQr: numero(0, pagina.largura, "a distância do QR code até a borda esquerda"),
      topoQr: numero(0, pagina.altura, "a distância do QR code até o topo"),
      tamanhoQr: numero(15, 60, "o tamanho do QR code"),
      alinhamentoCodigoQr: z.enum(["ESQUERDA", "CENTRO", "DIREITA"]),
      corQr: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Escolha uma cor válida para o QR code"),
      cargaHoraria: z
        .number({ invalid_type_error: "Carga horária inválida" })
        .int("A carga horária deve ser um número inteiro")
        .min(1, "A carga horária deve ser de pelo menos 1 hora")
        .max(2000, "Carga horária grande demais")
        .nullable()
        .optional(),
      // Verso com as atividades (só participação no evento — o serviço ignora
      // nos demais tipos).
      versoAtividades: z.boolean().optional(),
      tituloVerso: z.string().trim().max(120, "O título do verso pode ter até 120 caracteres").nullable().optional(),
      imagemFundoVerso: imagemFundoSchema,
      margemVersoHorizontal: numero(0, 80, "a margem lateral do verso").optional(),
      margemVersoVertical: numero(0, 60, "a margem superior/inferior do verso").optional(),
      corDestaqueVerso: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Escolha uma cor de destaque válida").optional(),
    })
    .refine((d) => d.margemSuperior + d.margemInferior <= pagina.altura - SOBRA_MINIMA_MM, {
      message: "As margens superior e inferior somadas deixam pouco espaço para o texto",
      path: ["margemInferior"],
    })
    .refine((d) => d.margemEsquerda + d.margemDireita <= pagina.largura - SOBRA_MINIMA_MM, {
      message: "As margens esquerda e direita somadas deixam pouco espaço para o texto",
      path: ["margemDireita"],
    })
    .refine((d) => d.esquerdaQr + d.tamanhoQr <= pagina.largura, {
      message: "O QR code passa da borda direita da página — aproxime-o da esquerda ou diminua o tamanho",
      path: ["esquerdaQr"],
    })
    .refine((d) => d.topoQr + d.tamanhoQr + ESPACO_CODIGO_QR_MM <= pagina.altura, {
      message: "O QR code (com o código embaixo) passa da borda inferior da página — suba-o ou diminua o tamanho",
      path: ["topoQr"],
    });
}

// Layout padrão por orientação: confere as margens e o QR contra a página de
// um tipo de referência dela.
const TIPO_REFERENCIA_LAYOUT = { PAISAGEM: "PARTICIPACAO_EVENTO", RETRATO: "CARTA_ACEITE" };
const orientacaoCertificadoSchema = z.enum(["PAISAGEM", "RETRATO"], {
  errorMap: () => ({ message: "Orientação inválida" }),
});
const layoutCertificadoSchema = (orientacao) =>
  modeloCertificadoSchema(TIPO_REFERENCIA_LAYOUT[orientacao], { soLayout: true });

const liberacaoSchema = z.object({ liberado: z.boolean() });

const criterioPresencaSchema = z.object({
  criterio: z.enum(["PRESENCA_NA_ATIVIDADE", "INSCRITOS_CREDENCIADOS"], {
    errorMap: () => ({ message: "Escolha quem recebe o certificado de presença" }),
  }),
});

const minimoAvaliacoesSchema = z.object({
  minimo: z
    .number({ invalid_type_error: "Informe um número" })
    .int("Informe um número inteiro")
    .min(0, "O mínimo não pode ser negativo")
    .max(1000, "O mínimo pode ser no máximo 1000"),
});

const inclusaoManualSchema = z.object({
  tipo: tipoCertificadoSchema.refine((tipo) => !TIPOS_SEM_INCLUSAO_MANUAL.includes(tipo), {
    message:
      "Este tipo não tem inclusão manual: apresentação, carta de aceite e declaração de monitoria saem pela regra, atuação pelas pessoas das atividades e equipe pela aba Equipe do evento",
  }),
  usuarioId: z.string({ required_error: "Escolha a pessoa" }).uuid("Escolha a pessoa"),
  atividadeId: z.string().uuid("Escolha a atividade").nullable().optional(),
});

const motivoSchema = z.string().trim().max(500, "O motivo pode ter no máximo 500 caracteres").optional();

const revogacaoSchema = z.object({ motivo: motivoSchema });

const revogacaoEmLoteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Selecione ao menos um certificado").max(5000),
  motivo: motivoSchema,
});

// ZIP dos certificados selecionados (o limite por ZIP é conferido no serviço).
const zipSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Selecione ao menos um certificado").max(5000),
});

const emailOpcionalSchema = z
  .union([z.literal(""), z.string().trim().toLowerCase().email("Informe um e-mail válido")])
  .nullable()
  .optional();

// usuarioId (conta escolhida na busca) tem prioridade sobre o e-mail digitado.
const contaOuEmailSchema = {
  email: emailOpcionalSchema,
  usuarioId: z.string().uuid("Conta inválida").nullable().optional(),
};

const membroEquipeSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome").max(200, "Nome grande demais"),
  // Função e carga não são mais pedidas no cadastro: ausentes, ficam como estão.
  funcao: z.string().trim().max(120, "Função grande demais").nullable().optional(),
  cargaHoraria: z
    .number({ invalid_type_error: "Carga horária inválida" })
    .int("A carga horária deve ser um número inteiro")
    .min(1, "A carga horária deve ser de pelo menos 1 hora")
    .max(2000, "Carga horária grande demais")
    .nullable()
    .optional(),
  // Categoria extra da equipe (null = equipe padrão); ausente, não muda.
  categoriaId: z.string().uuid("Categoria inválida").nullable().optional(),
  ...contaOuEmailSchema,
});

const importacaoEquipeSchema = z.object({
  categoriaId: z.string().uuid("Categoria inválida").nullable().optional(),
  usuarioIds: z
    .array(z.string().uuid("Conta inválida"), { invalid_type_error: "Escolha as pessoas" })
    .min(1, "Escolha ao menos uma pessoa")
    .max(2000, "Pessoas demais de uma vez"),
});

const convidadoSchema = z.object(contaOuEmailSchema);

const sugestaoConvidadoSchema = z.object({
  usuarioId: z.string().uuid(),
  aceitar: z.boolean(),
});

// Por tipos (todos os válidos deles) ou pelos certificados selecionados.
const envioEmailSchema = z
  .object({
    tipos: z.array(slotCertificadoSchema).min(1, "Escolha ao menos um tipo").optional(),
    ids: z.array(z.string().uuid()).min(1, "Selecione ao menos um certificado").max(5000).optional(),
    reenviar: z.boolean().optional().default(false),
  })
  .refine((d) => d.tipos || d.ids, { message: "Escolha os tipos ou os certificados", path: ["tipos"] });

// Valores escolhidos na simulação da prévia (marcador → texto); o serviço só
// aceita os marcadores simuláveis do tipo.
const simulacaoPreviaSchema = z.record(z.string().max(60), z.string().max(500)).nullish();
// Quantas atividades de exemplo vão no verso da prévia.
const quantidadeVersoPreviaSchema = z.number().int().min(1).max(40).nullish();

module.exports = {
  TIPOS_CERTIFICADO,
  simulacaoPreviaSchema,
  quantidadeVersoPreviaSchema,
  criterioPresencaSchema,
  minimoAvaliacoesSchema,
  membroEquipeSchema,
  importacaoEquipeSchema,
  convidadoSchema,
  sugestaoConvidadoSchema,
  envioEmailSchema,
  tipoCertificadoSchema,
  slotCertificadoSchema,
  orientacaoCertificadoSchema,
  layoutCertificadoSchema,
  categoriaCertificadoSchema,
  modeloCertificadoSchema,
  liberacaoSchema,
  inclusaoManualSchema,
  revogacaoSchema,
  revogacaoEmLoteSchema,
  zipSchema,
};

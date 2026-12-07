const { z } = require("zod");
const { normalizarIssn, normalizarIsbn } = require("../utils/validarIssnIsbn");
const { LICENCAS } = require("./anais.validators");

// Espelhado em frontend/lib/validacao.js (periodicoAnaisSchema e
// volumeAnaisAnteriorSchema) — campo novo aqui precisa ir pra lá também.

function textoOpcional(maximo) {
  return z.preprocess(
    (valor) => (typeof valor === "string" && valor.trim() === "" ? null : valor),
    z.string().trim().max(maximo, `Use no máximo ${maximo} caracteres`).nullish().transform((valor) => valor ?? null)
  );
}

function anoOpcional() {
  return z.preprocess(
    (valor) => (valor === "" || valor === undefined ? null : valor),
    z.coerce
      .number({ invalid_type_error: "Informe um ano válido" })
      .int("Informe um ano válido")
      .min(1900, "Informe um ano válido")
      .max(2200, "Informe um ano válido")
      .nullable()
  );
}

const issnOpcional = textoOpcional(20).transform((valor, ctx) => {
  if (!valor) return null;
  const normalizado = normalizarIssn(valor);
  if (!normalizado) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "ISSN inválido — confira os 8 dígitos (ex. 1234-5679)" });
    return z.NEVER;
  }
  return normalizado;
});

const isbnOpcional = textoOpcional(30).transform((valor, ctx) => {
  if (!valor) return null;
  const normalizado = normalizarIsbn(valor);
  if (!normalizado) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "ISBN inválido — confira os 10 ou 13 dígitos" });
    return z.NEVER;
  }
  return normalizado;
});

// Limite do texto visível em sanitizarApresentacaoAnais.js.
const apresentacao = z.string().max(300000, "A apresentação está grande demais").nullish();

const periodicoAnaisSchema = z.object({
  titulo: z.string().trim().min(3, "Informe o título do periódico").max(300, "Use no máximo 300 caracteres"),
  subtitulo: textoOpcional(300),
  apresentacao,
  issn: issnOpcional,
  editora: textoOpcional(200),
  localPublicacao: textoOpcional(120),
  periodicidade: textoOpcional(60),
});

const volumeAnaisAnteriorSchema = z.object({
  numeroEdicao: z.coerce
    .number({ invalid_type_error: "Informe o número da edição" })
    .int("Informe o número da edição")
    .min(1, "Informe o número da edição")
    .max(200, "Informe o número da edição"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2, "Informe o endereço")
    .max(80, "Use no máximo 80 caracteres")
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use só letras minúsculas, números e hífens"),
  titulo: z.string().trim().min(3, "Informe o título").max(300, "Use no máximo 300 caracteres"),
  subtitulo: textoOpcional(300),
  anoEvento: anoOpcional(),
  anoPublicacao: anoOpcional(),
  localPublicacao: textoOpcional(120),
  editora: textoOpcional(200),
  organizadores: z
    .array(z.string().trim().min(1, "Preencha o nome").max(200, "Use no máximo 200 caracteres"))
    .max(30, "Cadastre no máximo 30 pessoas")
    .default([]),
  isbn: isbnOpcional,
  licenca: z.enum(LICENCAS, { errorMap: () => ({ message: "Licença inválida" }) }),
  apresentacao,
});

module.exports = { periodicoAnaisSchema, volumeAnaisAnteriorSchema };

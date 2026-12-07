-- CreateTable
CREATE TABLE "periodico_anais" (
    "id" TEXT NOT NULL DEFAULT 'anais',
    "titulo" TEXT NOT NULL,
    "subtitulo" TEXT,
    "apresentacao" TEXT,
    "issn" TEXT,
    "editora" TEXT,
    "localPublicacao" TEXT,
    "periodicidade" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "periodico_anais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "volumes_anais_anteriores" (
    "id" TEXT NOT NULL,
    "numeroEdicao" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "subtitulo" TEXT,
    "anoEvento" INTEGER,
    "anoPublicacao" INTEGER,
    "localPublicacao" TEXT,
    "editora" TEXT,
    "organizadores" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isbn" TEXT,
    "licenca" "LicencaAnais" NOT NULL DEFAULT 'CC_BY',
    "apresentacao" TEXT,
    "pdfUrl" TEXT,
    "pdfTamanho" INTEGER,
    "pdfEnviadoEm" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "volumes_anais_anteriores_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "volumes_anais_anteriores_numeroEdicao_key" ON "volumes_anais_anteriores"("numeroEdicao");

-- CreateIndex
CREATE UNIQUE INDEX "volumes_anais_anteriores_slug_key" ON "volumes_anais_anteriores"("slug");


-- Dados iniciais: o periódico, com a apresentação enviada pela organização
-- (GPDES), e os volumes da III e da IV edições — sem PDF, que é enviado pelo
-- admin (Anais › Periódico); sem PDF o volume não aparece no site.
INSERT INTO "periodico_anais" ("id", "titulo", "apresentacao", "editora", "localPublicacao", "periodicidade", "updatedAt")
VALUES (
  'anais',
  'Anais do Narrativas Interculturais, Decoloniais e Antirracistas em Educação',
  $apresentacao$<p>Os Anais aqui reunidos congregam resumos submetidos aos Conversatórios propostos para as diferentes edições do Narrativas Interculturais, Decoloniais e Antirracistas em Educação.</p><p>Imaginados como espaços de diálogos e trocas de processos de pesquisa em curso ou já finalizados, os Conversatórios têm sido propostos a partir de uma pluralidade de temáticas, reunindo professoras/es do ensino superior e da educação básica, estudantes da graduação e da pós-graduação, educadoras/es populares, mestras e mestres do conhecimento tradicional, artistas, pesquisadoras/es e intelectuais de dentro e de fora da academia, para o intercâmbio de saberes e práticas educativas. As submissões foram avaliadas em função de seu alinhamento com as temáticas propostas e seu quantitativo não foi limitado — razão pela qual cada Conversatório recebeu números variados de participações. Assim, cada seção dos Anais reúne uma apresentação-síntese e os trabalhos efetivamente apresentados no Conversatório correspondente.</p><p>Desta forma, buscamos não só difundir o conhecimento e registrar a riqueza dos diálogos e das trocas ocorridos, mas esperamos contribuir para valorizar e visibilizar positivamente conhecimentos e intelectualidades provenientes das tradições orais africanas, indígenas, de comunidades tradicionais e periféricas, em diálogo com o conhecimento científico, ampliando vozes, falas e narrativas sobre estas temáticas tão relevantes.</p>$apresentacao$,
  'Universidade de Brasília, Faculdade de Educação',
  'Brasília',
  'Anual',
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "volumes_anais_anteriores"
  ("id", "numeroEdicao", "slug", "titulo", "subtitulo", "anoEvento", "anoPublicacao", "localPublicacao", "editora", "organizadores", "licenca", "updatedAt")
SELECT v.*
FROM (VALUES
  (gen_random_uuid()::text, 3, 'iii-narrativas', 'Anais do III Narrativas Interculturais, Decoloniais e Antirracistas em Educação', NULL, 2022, 2023,
   'Brasília', 'Universidade de Brasília, Faculdade de Educação', ARRAY['Ana Tereza Reis da Silva', 'Carolina Soares Mendes'], 'CC_BY_NC_ND'::"LicencaAnais", CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 4, 'iv-narrativas', 'Anais do IV Narrativas Interculturais, Decoloniais e Antirracistas em Educação', 'Por equidade, justiça e bem-viver', 2024, 2025,
   'Brasília', 'Universidade de Brasília, Faculdade de Educação', ARRAY['Ana Tereza Reis da Silva', 'Carolina Soares Mendes'], 'CC_BY_NC_ND'::"LicencaAnais", CURRENT_TIMESTAMP)
) AS v("id", "numeroEdicao", "slug", "titulo", "subtitulo", "anoEvento", "anoPublicacao", "localPublicacao", "editora", "organizadores", "licenca", "updatedAt")
-- Não cria o volume se uma edição do sistema já usa o mesmo endereço.
WHERE NOT EXISTS (SELECT 1 FROM "edicoes" e WHERE e."slug" = v."slug");

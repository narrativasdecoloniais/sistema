-- Quem recebe o certificado de presença em atividade: só a presença
-- registrada na atividade (padrão, regra antiga) ou todo inscrito na
-- atividade (inclusive lista de espera) credenciado no evento.
CREATE TYPE "CriterioCertificadoPresenca" AS ENUM ('PRESENCA_NA_ATIVIDADE', 'INSCRITOS_CREDENCIADOS');

ALTER TABLE "edicoes" ADD COLUMN "certificadoPresencaCriterio" "CriterioCertificadoPresenca" NOT NULL DEFAULT 'PRESENCA_NA_ATIVIDADE';

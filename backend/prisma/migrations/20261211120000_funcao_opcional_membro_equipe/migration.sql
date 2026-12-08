-- A função do membro da equipe do evento deixou de ser pedida no cadastro
-- (aba Equipe do evento de Certificados); as já preenchidas ficam.
ALTER TABLE "membros_equipe" ALTER COLUMN "funcao" DROP NOT NULL;

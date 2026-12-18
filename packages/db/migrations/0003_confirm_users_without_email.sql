-- O site foi ao ar sem envio de e-mail, então ninguém tinha como confirmar a conta.
-- Quem se cadastrou até aqui fica confirmado, para não ser bloqueado quando o e-mail for configurado.
UPDATE "user" SET "email_verified" = true WHERE "email_verified" = false;

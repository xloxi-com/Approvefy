-- Speed up storefront/admin lookups by shop + formType (api.config, api.register).
CREATE INDEX IF NOT EXISTS "FormConfig_shop_formType_idx" ON "FormConfig"("shop", "formType");

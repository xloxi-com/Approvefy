import prisma from "../db.server";
import {
    DEFAULT_COMPANY_B2B_FORM_FIELDS,
    DEFAULT_COMPANY_B2B_FORM_NAME,
    DEFAULT_COMPANY_B2B_FORM_TYPE,
    DEFAULT_CUSTOMER_B2B_FORM_NAME,
    DEFAULT_CUSTOMER_B2B_FORM_TYPE,
} from "./default-form-config";
import { createFormConfigWithRevision } from "./form-config-revision.server";

/**
 * Seed only Shopify B2B Company as the default form.
 * Removes the legacy auto-seeded Customer B2B (wholesale) form when present.
 */
export async function ensureDefaultCustomerB2BForm(shop: string): Promise<{
    created: boolean;
    formId?: string;
    removedLegacyCustomerB2B?: boolean;
}> {
    const key = (shop || "").trim();
    if (!key) return { created: false };

    const legacyDelete = await prisma.formConfig.deleteMany({
        where: {
            shop: key,
            name: DEFAULT_CUSTOMER_B2B_FORM_NAME,
            formType: DEFAULT_CUSTOMER_B2B_FORM_TYPE,
        },
    });
    const removedLegacyCustomerB2B = legacyDelete.count > 0;

    const existingCompanyForm = await prisma.formConfig.findFirst({
        where: { shop: key, formType: DEFAULT_COMPANY_B2B_FORM_TYPE },
        select: { id: true, isDefault: true },
    });

    if (existingCompanyForm) {
        if (!existingCompanyForm.isDefault) {
            const otherDefault = await prisma.formConfig.findFirst({
                where: { shop: key, isDefault: true, id: { not: existingCompanyForm.id } },
                select: { id: true },
            });
            if (!otherDefault) {
                await prisma.formConfig.update({
                    where: { id: existingCompanyForm.id },
                    data: { isDefault: true } as never,
                });
            }
        }
        return {
            created: false,
            formId: existingCompanyForm.id,
            removedLegacyCustomerB2B,
        };
    }

    const hasAnyDefault = await prisma.formConfig.findFirst({
        where: { shop: key, isDefault: true },
        select: { id: true },
    });

    const companyForm = await createFormConfigWithRevision({
        shop: key,
        changeSource: "create",
        changeSummary: "Initial default company form",
        data: {
            name: DEFAULT_COMPANY_B2B_FORM_NAME,
            formType: DEFAULT_COMPANY_B2B_FORM_TYPE,
            fields: DEFAULT_COMPANY_B2B_FORM_FIELDS,
            isDefault: !hasAnyDefault,
            enabled: true,
        },
    });

    if (!companyForm.ok) {
        return { created: false, removedLegacyCustomerB2B };
    }

    return {
        created: true,
        formId: companyForm.formId,
        removedLegacyCustomerB2B,
    };
}

/**
 * Resolve approval email subject/body/branding from saved settings (same source as Settings preview).
 */

import {
  getApprovalPresetById,
  inferApprovalPresetId,
  inferApprovalPresetIdByHeaderTitle,
} from "./approval-email-presets";
import { DEFAULT_APPROVE_BODY, DEFAULT_APPROVE_SUBJECT } from "./email-template-ui";
import type { EmailTemplateRecord } from "../models/email-template.server";

export type ResolvedApprovalEmailContent = {
  subject: string;
  body: string;
  footerText: string;
  logoUrl: string;
  logoSize: string | number | null | undefined;
  headerTitle: string;
  headerTitleSize: string | number | null | undefined;
  headerTitleColor: string;
  headerBgColor: string;
  logoAlign: "left" | "center" | "right";
  buttonText: string;
  buttonUrl: string;
  buttonColor: string;
  buttonTextColor: string;
  buttonAlign: "left" | "center" | "right";
  showPoweredBy: boolean;
};

function readCasString(cas: Record<string, unknown>, key: string): string {
  const v = cas[key];
  return typeof v === "string" ? v.trim() : "";
}

function readCasStringOrPreset(
  cas: Record<string, unknown>,
  key: string,
  presetVal?: string,
): string {
  const fromSettings = readCasString(cas, key);
  if (fromSettings) return fromSettings;
  return presetVal?.trim() ?? "";
}

function readCasAlign(
  cas: Record<string, unknown>,
  key: string,
  presetVal?: "left" | "center" | "right",
): "left" | "center" | "right" {
  const v = cas[key];
  if (v === "center" || v === "right") return v;
  if (presetVal === "center" || presetVal === "right") return presetVal;
  return "left";
}

export function isLegacyDefaultApprovalSubject(value: string): boolean {
  const t = value.trim();
  return !t || t === DEFAULT_APPROVE_SUBJECT;
}

export function isLegacyDefaultApprovalBody(value: string): boolean {
  const t = value.trim();
  if (!t) return true;
  if (t === DEFAULT_APPROVE_BODY.trim()) return true;
  return t.startsWith("Congratulations! Your customer account has been approved");
}

function resolvePresetId(cas: Record<string, unknown>): string {
  const presetId = readCasString(cas, "approvalEmailPresetId");
  if (presetId) return presetId;

  const body = readCasString(cas, "approveEmailBody");
  const subject = readCasString(cas, "approveEmailSubject");
  const inferred = inferApprovalPresetId(body, subject);
  if (inferred) return inferred;

  if (isLegacyDefaultApprovalBody(body)) {
    return inferApprovalPresetIdByHeaderTitle(readCasString(cas, "approveEmailHeaderTitle"));
  }

  return "";
}

function resolveSubjectAndBody(
  cas: Record<string, unknown>,
  template: EmailTemplateRecord | null,
  preset: ReturnType<typeof getApprovalPresetById>,
): { subject: string; body: string } {
  const subjectFromCas = readCasString(cas, "approveEmailSubject");
  const bodyFromCas = readCasString(cas, "approveEmailBody");
  const subjectFromTemplate = template?.subject?.trim() ?? "";
  const bodyFromTemplate =
    template?.bodyHtml?.trim() || template?.bodyText?.trim() || "";

  if (preset) {
    const subject =
      !isLegacyDefaultApprovalSubject(subjectFromCas)
        ? subjectFromCas
        : !isLegacyDefaultApprovalSubject(subjectFromTemplate)
          ? subjectFromTemplate
          : preset.subject;

    const body =
      !isLegacyDefaultApprovalBody(bodyFromCas)
        ? bodyFromCas
        : !isLegacyDefaultApprovalBody(bodyFromTemplate)
          ? bodyFromTemplate
          : preset.bodyHtml;

    return {
      subject: subject || preset.subject || DEFAULT_APPROVE_SUBJECT,
      body: body || preset.bodyHtml || DEFAULT_APPROVE_BODY,
    };
  }

  return {
    subject:
      subjectFromCas ||
      subjectFromTemplate ||
      DEFAULT_APPROVE_SUBJECT,
    body:
      bodyFromCas ||
      bodyFromTemplate ||
      DEFAULT_APPROVE_BODY,
  };
}

export function resolveApprovalEmailContent(
  cas: unknown,
  template: EmailTemplateRecord | null,
): ResolvedApprovalEmailContent {
  const o =
    cas && typeof cas === "object" && !Array.isArray(cas)
      ? (cas as Record<string, unknown>)
      : {};

  const presetId = resolvePresetId(o);
  const preset = presetId ? getApprovalPresetById(presetId) : undefined;
  const { subject, body } = resolveSubjectAndBody(o, template, preset);

  return {
    subject,
    body,
    footerText: readCasStringOrPreset(o, "approveEmailFooterText", preset?.footerText),
    logoUrl: readCasString(o, "approveEmailLogoUrl"),
    logoSize: o.approveEmailLogoSize as string | number | null | undefined,
    headerTitle: readCasStringOrPreset(o, "approveEmailHeaderTitle", preset?.headerTitle),
    headerTitleSize:
      readCasString(o, "approveEmailHeaderTitleSize") ||
      preset?.headerTitleSize ||
      "24",
    headerTitleColor: readCasStringOrPreset(
      o,
      "approveEmailHeaderTitleColor",
      preset?.headerTitleColor,
    ),
    headerBgColor: readCasStringOrPreset(o, "approveEmailHeaderBgColor", preset?.headerBgColor),
    logoAlign: readCasAlign(o, "approveEmailLogoAlign", preset?.logoAlign),
    buttonText: readCasStringOrPreset(o, "approveEmailButtonText", preset?.buttonText),
    buttonUrl: readCasStringOrPreset(o, "approveEmailButtonUrl", preset?.buttonUrl),
    buttonColor: readCasStringOrPreset(o, "approveEmailButtonColor", preset?.buttonColor),
    buttonTextColor: readCasStringOrPreset(
      o,
      "approveEmailButtonTextColor",
      preset?.buttonTextColor,
    ),
    buttonAlign: readCasAlign(o, "approveEmailButtonAlign", preset?.buttonAlign),
    showPoweredBy: o.approveEmailShowPoweredBy !== false,
  };
}

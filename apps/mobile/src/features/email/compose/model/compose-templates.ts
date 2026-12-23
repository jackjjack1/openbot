import {
  EMAIL_TEMPLATE_DEFAULT_COLOR,
  EMAIL_TEMPLATE_DESIGNS,
  type EmailTemplate,
  type EmailTemplateDesign,
  type EmailTemplateLibrary,
  type EmailTemplatePicture,
  type EmailTemplateStyle,
} from "@openbot/contracts/ipc";
import type { MobileTextKey } from "@openbot/i18n/mobile";

export interface ComposeTemplate {
  key: string;
  style: EmailTemplateStyle;
}

export const COMPOSE_DESIGN_NAMES = {
  banner: "mobile.emailCompose.design.banner",
  card: "mobile.emailCompose.design.card",
  letter: "mobile.emailCompose.design.letter",
  editorial: "mobile.emailCompose.design.editorial",
} as const satisfies Record<EmailTemplateDesign, MobileTextKey>;

const DESIGN_KEY_PREFIX = "design:";

export function designKey(design: EmailTemplateDesign): string {
  return `${DESIGN_KEY_PREFIX}${design}`;
}

export function designOfKey(key: string): EmailTemplateDesign | undefined {
  if (!key.startsWith(DESIGN_KEY_PREFIX)) return undefined;
  const value = key.slice(DESIGN_KEY_PREFIX.length);
  return EMAIL_TEMPLATE_DESIGNS.find((design) => design === value);
}

function plainPicture(picture: EmailTemplatePicture | null): EmailTemplatePicture | null {
  return picture && { id: picture.id, width: picture.width, height: picture.height };
}

function templateStyle(template: EmailTemplateStyle): EmailTemplateStyle {
  return {
    design: template.design,
    color: template.color,
    logo: plainPicture(template.logo),
    picture: plainPicture(template.picture),
  };
}

export function designChoice(design: EmailTemplateDesign): ComposeTemplate {
  return {
    key: designKey(design),
    style: { design, color: EMAIL_TEMPLATE_DEFAULT_COLOR, logo: null, picture: null },
  };
}

export function templateChoice(template: EmailTemplate): ComposeTemplate {
  return { key: template.id, style: templateStyle(template) };
}

export function chosenTemplateName(
  library: EmailTemplateLibrary,
  chosen: ComposeTemplate | null,
  designName: (design: EmailTemplateDesign) => string,
): string | null {
  if (!chosen) return null;
  const design = designOfKey(chosen.key);
  if (design) return designName(design);
  return library.templates.find((entry) => entry.id === chosen.key)?.name ?? designName(chosen.style.design);
}

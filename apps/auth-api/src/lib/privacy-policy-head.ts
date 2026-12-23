import { PRIVACY_POLICY_META, PRIVACY_POLICY_ROUTE } from "./privacy-policy";
import { OPENBOT_LEGAL_SOCIAL_IMAGE } from "./site-metadata";
import { englishPageHead } from "./site-page-head";

export function privacyPolicyHead(siteUrl: string) {
  return englishPageHead(siteUrl, {
    path: PRIVACY_POLICY_ROUTE,
    title: PRIVACY_POLICY_META.title,
    description: PRIVACY_POLICY_META.description,
    image: OPENBOT_LEGAL_SOCIAL_IMAGE,
  });
}

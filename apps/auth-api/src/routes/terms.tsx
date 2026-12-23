import { createFileRoute } from "@tanstack/solid-router";
import { TermsPage } from "../components/legal/TermsPage";
import { OPENBOT_LEGAL_SOCIAL_IMAGE } from "../lib/site-metadata";
import { englishPageHead } from "../lib/site-page-head";
import { TERMS_META, TERMS_ROUTE } from "../lib/terms";

export const Route = createFileRoute("/terms")({
  head: ({ match }) =>
    englishPageHead(match.context.siteUrl, {
      path: TERMS_ROUTE,
      title: TERMS_META.title,
      description: TERMS_META.description,
      image: OPENBOT_LEGAL_SOCIAL_IMAGE,
    }),
  component: TermsPage,
});

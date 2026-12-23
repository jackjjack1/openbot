import { createFileRoute } from "@tanstack/solid-router";
import { ClaPage } from "../components/legal/ClaPage";
import { CLA_META, CLA_ROUTE } from "../lib/cla";
import { englishPageHead } from "../lib/site-page-head";
import { CLA_SOCIAL_IMAGE } from "../lib/social-cards";

export const Route = createFileRoute("/cla")({
  head: ({ match }) =>
    englishPageHead(match.context.siteUrl, {
      path: CLA_ROUTE,
      title: CLA_META.title,
      description: CLA_META.description,
      image: CLA_SOCIAL_IMAGE,
    }),
  component: ClaPage,
});

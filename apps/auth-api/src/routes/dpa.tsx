import { createFileRoute } from "@tanstack/solid-router";
import { DpaPage } from "../components/legal/DpaPage";
import { DPA_META, DPA_ROUTE } from "../lib/dpa";
import { OPENBOT_LEGAL_SOCIAL_IMAGE } from "../lib/site-metadata";
import { englishPageHead } from "../lib/site-page-head";

export const Route = createFileRoute("/dpa")({
  head: ({ match }) =>
    englishPageHead(match.context.siteUrl, {
      path: DPA_ROUTE,
      title: DPA_META.title,
      description: DPA_META.description,
      image: OPENBOT_LEGAL_SOCIAL_IMAGE,
    }),
  component: DpaPage,
});

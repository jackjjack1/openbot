import { createFileRoute } from "@tanstack/solid-router";
import { CommercialLicensePage } from "../components/legal/CommercialLicensePage";
import { COMMERCIAL_LICENSE_META, COMMERCIAL_LICENSE_ROUTE } from "../lib/commercial-license";
import type { PageSocialImage } from "../lib/site-metadata";
import { englishPageHead } from "../lib/site-page-head";

const COMMERCIAL_LICENSE_SOCIAL_IMAGE: PageSocialImage = {
  path: "/social/commercial-license.jpg",
  alt: "Send the work. Your team delivers. OpenBot agents in a paper boat",
};

export const Route = createFileRoute("/commercial-license")({
  head: ({ match }) =>
    englishPageHead(match.context.siteUrl, {
      path: COMMERCIAL_LICENSE_ROUTE,
      title: COMMERCIAL_LICENSE_META.title,
      description: COMMERCIAL_LICENSE_META.description,
      image: COMMERCIAL_LICENSE_SOCIAL_IMAGE,
    }),
  component: CommercialLicensePage,
});

import { createFileRoute } from "@tanstack/solid-router";
import { BrandPage } from "../../components/brand/BrandPage";
import { BRAND_PAGE_META, BRAND_ROUTE } from "../../lib/brand-page";
import type { PageSocialImage } from "../../lib/site-metadata";
import { englishPageHead } from "../../lib/site-page-head";

const BRAND_SOCIAL_IMAGE: PageSocialImage = {
  path: "/social/brand.jpg",
  alt: "One idea. More possibilities. OpenBot agents around a glass globe",
};

export const Route = createFileRoute("/brand/")({
  head: ({ match }) =>
    englishPageHead(match.context.siteUrl, {
      path: BRAND_ROUTE,
      title: BRAND_PAGE_META.title,
      description: BRAND_PAGE_META.description,
      image: BRAND_SOCIAL_IMAGE,
    }),
  component: BrandPage,
});

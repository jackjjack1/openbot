import { SITE_OPEN_GRAPH_LOCALES } from "./site-locale";
import { OPENBOT_X_HANDLE, type PageSocialImage, pageSocialImageMeta } from "./site-metadata";
import { type EnglishPagePath, pagePaths, SITE_LOCALES, type SiteLocale, siteHreflang } from "./site-paths";

export interface EnglishPageHead {
  path: string;
  title: string;
  description: string;
  image: PageSocialImage;
}

export interface SitePageHead extends EnglishPageHead {
  page: EnglishPagePath;
  locale: SiteLocale;
}

function pageMeta(siteUrl: string, url: string, locale: SiteLocale, head: EnglishPageHead) {
  const image = pageSocialImageMeta(head.image, siteUrl);
  return [
    { title: head.title },
    { name: "description", content: head.description },
    { property: "og:type", content: "website" },
    { property: "og:site_name", content: "OpenBot" },
    { property: "og:locale", content: SITE_OPEN_GRAPH_LOCALES[locale] },
    { property: "og:url", content: url },
    { property: "og:title", content: head.title },
    { property: "og:description", content: head.description },
    ...image.openGraph,
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:site", content: OPENBOT_X_HANDLE },
    { name: "twitter:title", content: head.title },
    { name: "twitter:description", content: head.description },
    ...image.twitter,
  ];
}

export function englishPageHead(siteUrl: string, head: EnglishPageHead) {
  const url = new URL(head.path, siteUrl).toString();
  return { meta: pageMeta(siteUrl, url, "en", head), links: [{ rel: "canonical", href: url }] };
}

export function sitePageHead(siteUrl: string, head: SitePageHead) {
  const url = new URL(head.path, siteUrl).toString();
  const paths = pagePaths(head.page);
  return {
    meta: pageMeta(siteUrl, url, head.locale, head),
    links: [
      { rel: "canonical", href: url },
      ...SITE_LOCALES.map((locale) => ({
        rel: "alternate",
        hreflang: siteHreflang(locale),
        href: new URL(paths[locale], siteUrl).toString(),
      })),
      { rel: "alternate", hreflang: "x-default", href: new URL(paths.en, siteUrl).toString() },
    ],
  };
}

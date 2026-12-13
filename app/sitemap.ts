import type { MetadataRoute } from "next";
import { SITE_URL } from "./site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/app", "/methodology", "/status", "/ledger", "/changelog"].map((path) => ({ url: SITE_URL + path }));
}

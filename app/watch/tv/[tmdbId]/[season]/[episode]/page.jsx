import { notFound, redirect } from "next/navigation";
import { normalizeTvPlayerRoute } from "../../../../../../src/player-urls.js";

export default async function TvEpisodePage({ params }) {
  const values = await params;
  const route = normalizeTvPlayerRoute(values?.tmdbId, values?.season, values?.episode);
  if (!route) notFound();
  redirect("/new/player/tv/" + route.tmdbId + "/" + route.season + "/" + route.episode);
}

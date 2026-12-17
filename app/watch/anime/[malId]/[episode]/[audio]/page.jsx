import { notFound, redirect } from "next/navigation";
import { normalizeAnimePlayerRoute } from "../../../../../../src/anime-player-route.js";

export default async function AnimeEpisodePage({ params }) {
  const values = await params;
  const route = normalizeAnimePlayerRoute(values?.malId, values?.episode, values?.audio);
  if (!route) notFound();
  redirect("/new/player/anime/" + route.malId + "/" + route.episode + "/" + route.audio);
}

import { notFound, redirect } from "next/navigation";

function parseInteger(value, allowZero = false) {
  const raw = String(value ?? "").trim();
  if (!/^[0-9]{1,12}$/.test(raw)) return null;
  const number = Number(raw);
  return Number.isSafeInteger(number) && (allowZero ? number >= 0 : number > 0) ? number : null;
}

export default async function CartoonEpisodeWatchPage({ params }) {
  const { tmdbId: rawId, seasonNumber: rawSeason, episodeNumber: rawEpisode } = await params;
  const tmdbId = parseInteger(rawId);
  const season = parseInteger(rawSeason, true);
  const episode = parseInteger(rawEpisode);
  if (tmdbId === null || season === null || episode === null) notFound();
  redirect("/new/player/cartoon_tv/" + tmdbId + "/" + season + "/" + episode);
}

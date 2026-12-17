import { notFound, redirect } from "next/navigation";

export default async function CartoonMovieWatchPage({ params }) {
  const { tmdbId: rawId } = await params;
  const tmdbId = String(rawId || "").trim();
  if (!/^[0-9]{1,12}$/.test(tmdbId) || !Number.isSafeInteger(Number(tmdbId)) || Number(tmdbId) < 1) notFound();
  redirect("/new/player/cartoon_movie/" + String(Number(tmdbId)));
}

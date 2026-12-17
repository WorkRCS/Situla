import { notFound, redirect } from "next/navigation";

export default async function WatchPage({ params }) {
  const { imdbId: rawId } = await params;
  const imdbId = String(rawId || "").trim().toLowerCase();
  if (!/^tt[0-9]{5,12}$/.test(imdbId)) notFound();
  redirect("/new/player/movie/" + encodeURIComponent(imdbId));
}

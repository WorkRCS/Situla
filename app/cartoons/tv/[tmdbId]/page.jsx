import { notFound, redirect } from "next/navigation";

export default async function CartoonSeriesPage({ params }) {
  const { tmdbId: rawId } = await params;
  const tmdbId = String(rawId || "").trim();
  if (!/^[0-9]{1,12}$/.test(tmdbId) || !Number.isSafeInteger(Number(tmdbId)) || Number(tmdbId) < 1) notFound();
  redirect("/new/title/cartoon_tv/" + String(Number(tmdbId)));
}

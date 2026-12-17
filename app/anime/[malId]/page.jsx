import { notFound, redirect } from "next/navigation";

export default async function AnimeSeriesPage({ params }) {
  const { malId: rawId } = await params;
  const malId = String(rawId || "").trim();
  if (!/^[0-9]{1,12}$/.test(malId) || !Number.isSafeInteger(Number(malId)) || Number(malId) < 1) notFound();
  redirect("/new/title/anime/" + encodeURIComponent(String(Number(malId))));
}

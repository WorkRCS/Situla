import { redirect } from "next/navigation";

export const metadata = { title: "Search" };

export default async function SearchPage({ searchParams }) {
  const params = await searchParams;
  const query = typeof params?.q === "string" ? params.q.slice(0, 120) : "";
  redirect(query ? "/new/search?q=" + encodeURIComponent(query) : "/new/search");
}

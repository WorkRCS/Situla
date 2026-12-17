import { redirect } from "next/navigation";

export const metadata = { title: "TV Shows" };

export default function TvCatalogPage() {
  redirect("/new/tv");
}

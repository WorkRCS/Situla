import { redirect } from "next/navigation";

export const metadata = { title: "Situla - Discover" };

export default function HomePage() {
  redirect("/new");
}

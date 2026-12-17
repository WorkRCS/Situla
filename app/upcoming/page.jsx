import { redirect } from "next/navigation";

export const metadata = { title: "Upcoming Releases" };

export default function UpcomingPage() {
  redirect("/new");
}

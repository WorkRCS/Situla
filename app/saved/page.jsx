import { redirect } from "next/navigation";

export const metadata = { title: "Saved" };

export default function SavedPage() {
  redirect("/new/saved");
}

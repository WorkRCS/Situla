import { redirect } from "next/navigation";

export const metadata = { title: "Situla" };

export default function PlansRoute() {
  redirect("/new");
}

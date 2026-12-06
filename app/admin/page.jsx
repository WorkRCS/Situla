import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminDashboard from "../components/admin-dashboard.jsx";
import { connectDatabase } from "../../src/db.js";
import { AuthSession, User } from "../../src/models.js";
import { hashToken, SESSION_COOKIE } from "../../src/auth.js";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Admin dashboard",
  robots: { index: false, follow: false, noarchive: true }
};

async function requireAdminPageAccess() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) redirect("/login");

  await connectDatabase();
  const session = await AuthSession.findOne({
    tokenHash: hashToken(token),
    revokedAt: null
  }).select("userId").lean();
  if (!session) redirect("/login");

  const user = await User.findById(session.userId).select("role status").lean();
  if (user?.status === "suspended") redirect("/suspended");
  if (!user || user.status !== "active") redirect("/login");
  if (user.role !== "admin") redirect("/");
}

export default async function AdminPage() {
  await requireAdminPageAccess();
  return <AdminDashboard />;
}

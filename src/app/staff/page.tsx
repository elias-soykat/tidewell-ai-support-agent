import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { STAFF_COOKIE_NAME, verifySessionToken } from "@/lib/auth";
import { StaffDashboard } from "@/components/staff/staff-dashboard";

export const dynamic = "force-dynamic";

export default async function StaffPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(STAFF_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    redirect("/staff/login");
  }

  return <StaffDashboard staffEmail={session.email} />;
}

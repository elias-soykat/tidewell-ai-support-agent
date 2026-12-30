import { StaffLoginForm } from "@/components/staff/staff-login-form";


export const dynamic = "force-dynamic";


export default function StaffLoginPage() {
  return (
    <StaffLoginForm
      defaultEmail={process.env.STAFF_EMAIL ?? ""}
      defaultPassword={process.env.STAFF_PASSWORD ?? ""}
    />
  );
}

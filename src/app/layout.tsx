import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tidewell Appliance Repair — Support",
  description:
    "Ask about pricing, service areas, warranties, order status, or book a home appliance repair visit in Harlow Bay.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f7f8] font-sans text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}

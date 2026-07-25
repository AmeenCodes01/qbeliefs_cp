import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "QuranicBeliefs CMS",
    template: "%s · QuranicBeliefs CMS",
  },
  description: "Editorial CMS for QuranicBeliefs.com",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

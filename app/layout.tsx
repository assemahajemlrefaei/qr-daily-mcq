import type { Metadata } from "next";
import { Onest } from "next/font/google";

import "@/app/globals.css";

const onest = Onest({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-onest"
});

export const metadata: Metadata = {
  title: "QR Daily MCQ",
  description: "Minimal QR-based daily MCQ platform with anonymous sessions and admin analytics."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={onest.variable}>{children}</body>
    </html>
  );
}

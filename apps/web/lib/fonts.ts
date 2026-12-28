import { Fraunces, Public_Sans } from "next/font/google";

export const sansFont = Public_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  preload: true,
  display: "swap",
});
export const headingFont = Fraunces({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-cal",
  preload: true,
  display: "swap",
  fallback: ["Georgia", "serif"],
});

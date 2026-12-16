import React from 'react';
import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import { Toaster } from 'sonner';
import ThemeProvider from '@/components/ThemeProvider';
import 'leaflet/dist/leaflet.css';
import '../styles/tailwind.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'FoodDash — Multi-Role Food Delivery Platform',
  description: 'FoodDash connects customers, restaurants, riders, and admins through real-time role-specific dashboards for seamless food delivery operations.',
  icons: {
    icon: [{ url: '/favicon.ico', type: 'image/x-icon' }],
    apple: [{ url: '/assets/images/app_logo.png' }],
  },
  // Lets phones "Add to Home Screen" (needed for push notifications on iPhone).
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'FoodDash', statusBarStyle: 'default' },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={plusJakartaSans.variable} suppressHydrationWarning>
      <body className={plusJakartaSans.className}>
        <ThemeProvider>
          {children}
          {/* Phones: lift toasts above the bottom tab bar so they never cover it. */}
          <Toaster position="bottom-right" richColors closeButton mobileOffset={{ bottom: 84 }} />
        </ThemeProvider>

        <script type="module" async src="https://static.rocket.new/rocket-web.js?_cfg=https%3A%2F%2Ffooddash7896back.builtwithrocket.new&_be=https%3A%2F%2Fappanalytics.rocket.new&_v=0.1.20" />
        <script type="module" defer src="https://static.rocket.new/rocket-shot.js?v=0.0.2" />
      </body>
    </html>
  );
}